<#
  Daily backup of the live DALILACOM database to this laptop.

  - The connection address is never in the project: save-address.ps1 keeps it encrypted for this Windows user only.
  - Neon's free plan allows 5 GB of traffic a month and STOPS the database after that, and a dump counts. So the heavy file
    tables (product photos and the like) are copied daily only while they are small; once they grow, they are copied weekly.
    The uploaded app files (AppRelease) are never copied: they are rebuilt/uploaded again from Documents\DALILACOM-releases.
  - Every copy is restored into a throw-away database on this laptop and its row counts are compared, then that database is deleted.
  - Nothing is ever written to the live database.
#>
param(
  [string]$AddressFile = "$env:USERPROFILE\.dalilacom\live-db.dat",
  [string]$OutDir = "$env:USERPROFILE\Documents\DALILACOM-backup",
  [int]$DailyFileBudgetMB = 25,   # size of the file tables that still goes into every daily copy (about twice that in traffic)
  [int]$KeepDaily = 14,
  [int]$KeepFull = 8,
  [int]$Tries = 3,
  [switch]$ForceFull,
  [switch]$ForceLight,
  [switch]$Quiet                  # no notification and no note on the desktop
)
$ErrorActionPreference = "Stop"
$Image = "postgres:18"            # its pg_dump reads every server up to version 18
$NeverCopied = @("AppRelease")
# tables whose rows are only files and that no other table points at, so a copy without their rows still restores cleanly
$FileTables = @("ProductPhoto", "MarketplacePhoto", "UserAvatar", "LandmarkClaimFile", "AccountingInvoiceDraft", "AdCreative")

$log = Join-Path $OutDir "backup-log.txt"
$work = Join-Path $OutDir "work"
$checkName = "dalilacom-restore-check-$PID"
$partial = $null
# Windows notifications are switched off on the owner's laptop, so a failure also leaves a note on the desktop; the next good copy removes it
$note = Join-Path ([Environment]::GetFolderPath("Desktop")) "النسخة الاحتياطية لدليلكم لم تنجح.txt"

function Write-Log([string]$text) {
  $line = "{0:yyyy-MM-dd HH:mm:ss}  {1}" -f (Get-Date), $text
  Add-Content -Path $log -Value $line -Encoding UTF8
  Write-Host $line
}

function Show-Notice([string]$title, [string]$text) {
  if ($Quiet) { return }
  try {
    [void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
    $xml = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
    $nodes = $xml.GetElementsByTagName("text")
    [void]$nodes.Item(0).AppendChild($xml.CreateTextNode($title))
    [void]$nodes.Item(1).AppendChild($xml.CreateTextNode($text))
    $appId = "{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe"
    [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId).Show([Windows.UI.Notifications.ToastNotification]::new($xml))
  } catch { Write-Log "notification failed: $($_.Exception.Message)" }
}

# Runs docker, returns its output lines, and throws with docker's own message when it fails.
function Invoke-Docker([string[]]$DockerArgs, [string]$What) {
  $errFile = Join-Path $work "stderr.txt"
  $before = $ErrorActionPreference; $ErrorActionPreference = "Continue"
  try { $out = & docker @DockerArgs 2>$errFile; $code = $LASTEXITCODE } finally { $ErrorActionPreference = $before }
  if ($code -ne 0) {
    # Windows PowerShell adds its own lines around a program's error text: keep only the program's words
    $err = (Get-Content $errFile -ErrorAction SilentlyContinue | Where-Object { $_ -notmatch '^\s*(\+|At [A-Z]:|$)' } | Select-Object -First 5) -replace '^docker\.exe : ', '' -join " | "
    throw "$What failed (exit $code): $err"
  }
  return $out
}

function Test-Docker {
  $before = $ErrorActionPreference; $ErrorActionPreference = "Continue"
  try { & docker info *> $null; return ($LASTEXITCODE -eq 0) } finally { $ErrorActionPreference = $before }
}

function Read-Counts($lines) {
  $h = @{}
  foreach ($l in $lines) { $p = "$l".Split("|"); if ($p.Count -eq 2) { $h[$p[0]] = [long]$p[1] } }
  return $h
}

try {
  New-Item -ItemType Directory -Force $OutDir, $work | Out-Null
  if (-not (Test-Path $AddressFile)) { throw "The database address is not saved yet. Run save-address.ps1 first." }

  # ---- Docker (its Postgres tools do the work)
  if (-not (Test-Docker)) {
    Write-Log "starting Docker Desktop"
    Start-Process "C:\Program Files\Docker\Docker\Docker Desktop.exe" -WindowStyle Hidden
    $until = (Get-Date).AddMinutes(6)
    while (-not (Test-Docker)) { if ((Get-Date) -gt $until) { throw "Docker Desktop did not start within 6 minutes" }; Start-Sleep 5 }
  }

  # ---- address: handed to the tools through the environment, so it never shows in a command line or in the log
  $secure = Get-Content $AddressFile -Raw | ForEach-Object { ConvertTo-SecureString $_.Trim() }
  $uri = [Uri]([Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)))
  $user, $pass = $uri.UserInfo.Split(":", 2)
  $env:PGHOST = $uri.Host -replace "-pooler\.", "."      # pg_dump needs Neon's direct address
  $env:PGPORT = if ($uri.Port -gt 0) { "$($uri.Port)" } else { "5432" }
  $env:PGUSER = [Uri]::UnescapeDataString($user)
  $env:PGPASSWORD = [Uri]::UnescapeDataString($pass)
  $env:PGDATABASE = $uri.AbsolutePath.Trim("/")
  $env:PGSSLMODE = if ($uri.Query -match "sslmode=([a-z-]+)") { $Matches[1] } else { "prefer" }
  $env:PGCONNECT_TIMEOUT = "30"
  $env:PGOPTIONS = "-c default_transaction_read_only=on"   # a second lock: this connection cannot change anything
  $pgEnv = "PGHOST", "PGPORT", "PGUSER", "PGPASSWORD", "PGDATABASE", "PGSSLMODE", "PGCONNECT_TIMEOUT", "PGOPTIONS" | ForEach-Object { "-e"; $_ }
  $base = @("run", "--rm") + $pgEnv + @("-v", "${work}:/work", $Image)

  $countSql = "select table_name || '|' || (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', table_schema, table_name), false, true, '')))[1]::text from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1;"
  [IO.File]::WriteAllText("$work\counts.sql", $countSql)
  $names = ($FileTables | ForEach-Object { "'$_'" }) -join ","
  [IO.File]::WriteAllText("$work\sizes.sql", "select coalesce(sum(pg_table_size(c.oid)), 0) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname in ($names);")

  # ---- full or light?
  $psql = @("psql", "-XAt", "-v", "ON_ERROR_STOP=1", "-f")
  $fileBytes = $null
  for ($try = 1; $null -eq $fileBytes; $try++) {
    # right after the laptop wakes up the internet may not be there yet: three tries, two minutes apart
    try { $fileBytes = [long](Invoke-Docker ($base + $psql + "/work/sizes.sql") "Reading the sizes" | Select-Object -Last 1) }
    catch { if ($try -ge $Tries) { throw }; Write-Log "try $try did not connect, trying again"; Start-Sleep 120 }
  }
  $fileMB = [math]::Round($fileBytes / 1MB, 1)
  $lastFull = Get-ChildItem $OutDir -Filter "dalilacom-*-full.dump" | Sort-Object Name | Select-Object -Last 1
  $full = $fileMB -le $DailyFileBudgetMB -or -not $lastFull -or $lastFull.LastWriteTime -lt (Get-Date).AddDays(-7).AddHours(2)
  if ($ForceFull) { $full = $true }
  if ($ForceLight) { $full = $false }
  $skip = if ($full) { $NeverCopied } else { $NeverCopied + $FileTables }
  $kind = if ($full) { "full" } else { "light" }

  # ---- copy
  $before = Read-Counts (Invoke-Docker ($base + $psql + "/work/counts.sql") "Counting the rows")
  if ($before.Count -lt 50) { throw "Only $($before.Count) tables found: this does not look like the DALILACOM database" }
  $name = "dalilacom-{0:yyyy-MM-dd_HHmm}-{1}.dump" -f (Get-Date), $kind
  $partial = Join-Path $work "current.dump"
  $exclude = $skip | ForEach-Object { "--exclude-table-data=public.`"$_`"" }
  # the double quotes around a table name must reach pg_dump, and Windows PowerShell drops them unless escaped
  $exclude = $exclude | ForEach-Object { $_ -replace '"', '\"' }
  [void](Invoke-Docker ($base + @("pg_dump", "-Fc", "-Z", "6", "--no-owner", "--no-acl", "-f", "/work/current.dump") + $exclude) "Copying the database")

  # ---- proof: bring it back in a throw-away database with no network, and compare
  [void](Invoke-Docker @("run", "-d", "--rm", "--name", $checkName, "--network", "none", "-e", "POSTGRES_HOST_AUTH_METHOD=trust", "-v", "${work}:/work:ro", $Image) "Starting the check database")
  $until = (Get-Date).AddMinutes(2)
  while ($true) {
    $eap = $ErrorActionPreference; $ErrorActionPreference = "Continue"
    & docker exec $checkName pg_isready -q -h 127.0.0.1 -U postgres *> $null; $ready = $LASTEXITCODE -eq 0
    $ErrorActionPreference = $eap
    if ($ready) { break }
    if ((Get-Date) -gt $until) { throw "The check database did not start" }
    Start-Sleep 1
  }
  [void](Invoke-Docker @("exec", $checkName, "createdb", "-U", "postgres", "restored") "Creating the check database")
  # a fresh database already has an empty "public" schema: drop it only when the copy really creates its own
  $createsPublic = Invoke-Docker @("exec", $checkName, "sh", "-c", "pg_restore --schema-only -f - /work/current.dump | grep -c '^CREATE SCHEMA public;' || true") "Reading the copy"
  if ([int]($createsPublic | Select-Object -Last 1) -gt 0) { [void](Invoke-Docker @("exec", $checkName, "psql", "-U", "postgres", "-d", "restored", "-c", "drop schema public") "Preparing the check database") }
  [void](Invoke-Docker @("exec", $checkName, "pg_restore", "-U", "postgres", "-d", "restored", "--no-owner", "--no-acl", "--exit-on-error", "/work/current.dump") "Restoring the copy")
  $after = Read-Counts (Invoke-Docker @("exec", $checkName, "psql", "-U", "postgres", "-d", "restored", "-XAt", "-f", "/work/counts.sql") "Counting the restored rows")
  $bad = @(); $rows = 0
  foreach ($t in $before.Keys) {
    if (-not $after.ContainsKey($t)) { $bad += "$t is missing"; continue }
    if ($skip -contains $t) { continue }
    $rows += $after[$t]
    # people use the site while it is copied: a few rows of difference are normal, a hole is not
    $gap = [math]::Abs($before[$t] - $after[$t])
    if ($gap -gt [math]::Max(20, $before[$t] * 0.02)) { $bad += "$t has $($after[$t]) of $($before[$t]) rows" }
  }
  if ($bad.Count) { throw "The copy does not match the database: $($bad -join '; ')" }

  # ---- keep it, and drop old ones
  Move-Item $partial (Join-Path $OutDir $name); $partial = $null
  Get-ChildItem $OutDir -Filter "dalilacom-*-light.dump" | Sort-Object Name -Descending | Select-Object -Skip $KeepDaily | Remove-Item -Confirm:$false
  $fulls = @(Get-ChildItem $OutDir -Filter "dalilacom-*-full.dump" | Sort-Object Name -Descending)
  $keepFulls = if ($fileMB -le $DailyFileBudgetMB) { $KeepDaily } else { $KeepFull }
  # besides the newest ones, the first full copy of each of the last 6 months stays
  $monthly = $fulls | Group-Object { $_.Name.Substring(10, 7) } | Sort-Object Name -Descending | Select-Object -First 6 | ForEach-Object { ($_.Group | Sort-Object Name | Select-Object -First 1).Name }
  $fulls | Select-Object -Skip $keepFulls | Where-Object { $monthly -notcontains $_.Name } | Remove-Item -Confirm:$false
  $mb = [math]::Round((Get-Item (Join-Path $OutDir $name)).Length / 1MB, 2)
  Write-Log "OK $name  $mb MB, $($after.Count) tables, $rows rows, restored and compared (file tables: $fileMB MB)"
  if (-not $Quiet -and (Test-Path -LiteralPath $note)) { Remove-Item -LiteralPath $note -Confirm:$false }
}
catch {
  $msg = $_.Exception.Message
  if (Test-Path $OutDir) { Write-Log "FAILED: $msg" } else { Write-Host "FAILED: $msg" }
  Show-Notice "لم تنجح النسخة الاحتياطية لدليلكم" "افتح كلود واكتب له: النسخة الاحتياطية لم تنجح"
  if (-not $Quiet) {
    $last = Get-ChildItem $OutDir -Filter "dalilacom-*.dump" -ErrorAction SilentlyContinue | Where-Object { $_.Name -match "-(full|light)\.dump$" } | Sort-Object Name | Select-Object -Last 1
    $when = if ($last) { $last.LastWriteTime.ToString("yyyy-MM-dd HH:mm") } else { "لا توجد" }
    Set-Content -LiteralPath $note -Encoding UTF8 -Value "النسخة الاحتياطية لقاعدة بيانات دليلكم لم تنجح اليوم.", "آخر نسخة سليمة: $when", "افتح كلود واكتب له: النسخة الاحتياطية لم تنجح.", "يُحذف هذا الملف تلقائيًا عند نجاح النسخة التالية."
  }
  $failed = $true
}
finally {
  $ErrorActionPreference = "Continue"
  & docker rm -f $checkName *> $null
  if ($partial -and (Test-Path $partial)) { Remove-Item $partial -Force -Confirm:$false }
  "PGHOST", "PGPORT", "PGUSER", "PGPASSWORD", "PGDATABASE", "PGSSLMODE", "PGCONNECT_TIMEOUT", "PGOPTIONS" | ForEach-Object { Remove-Item "env:$_" -ErrorAction SilentlyContinue }
}
if ($failed) { exit 1 }
