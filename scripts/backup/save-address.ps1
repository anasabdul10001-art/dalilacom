<#
  Saves the live database address for backup-db.ps1. Copy the address first (it starts with postgresql://), then run this.
  It is read from the clipboard, encrypted so only this Windows user on this laptop can read it, and the clipboard is emptied.
  The address itself is never printed.
#>
param([string]$AddressFile = "$env:USERPROFILE\.dalilacom\live-db.dat")
$ErrorActionPreference = "Stop"
$text = "$(Get-Clipboard -Raw)".Trim().Trim('"', "'")
if ($text -match "(postgres(ql)?://[^\s'`"]+)") { $text = $Matches[1] }
if ($text -notmatch "^postgres(ql)?://[^:/@\s]+:[^@\s*]+@[^/\s]+/[^\s]+$") {
  Write-Host "لم أجد عنوان قاعدة البيانات في الحافظة. انسخه كاملًا مع كلمة السر ظاهرة، ثم أعد تشغيل الأمر." -ForegroundColor Yellow
  exit 1
}
New-Item -ItemType Directory -Force (Split-Path $AddressFile) | Out-Null
ConvertTo-SecureString $text -AsPlainText -Force | ConvertFrom-SecureString | Set-Content $AddressFile -Encoding ASCII
Set-Clipboard -Value " "
$text = $null
Write-Host "تم حفظ العنوان مشفّرًا على هذا اللابتوب. ارجع إلى كلود واكتب: تم" -ForegroundColor Green
