<#
  Installs the daily copy: puts the scripts in a fixed folder (Windows treats the project folder as "from the internet" and refuses
  to run scripts from it) and registers the Windows task. Run it again after changing backup-db.ps1. Needs no administrator rights.
#>
param([string]$At = "14:00")
$ErrorActionPreference = "Stop"
$home1 = "$env:USERPROFILE\.dalilacom"
New-Item -ItemType Directory -Force $home1 | Out-Null
if ($PSScriptRoot -ne $home1) { Copy-Item "$PSScriptRoot\*.ps1" $home1 -Force }
$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy RemoteSigned -File `"$home1\backup-db.ps1`""
$trigger = New-ScheduledTaskTrigger -Daily -At $At
# a laptop that was off or asleep at that hour makes the copy as soon as it is back
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 1) -MultipleInstances IgnoreNew
$who = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName "DALILACOM daily backup" -Description "Copies the live DALILACOM database to Documents\DALILACOM-backup and checks that the copy restores." -Action $action -Trigger $trigger -Settings $settings -Principal $who -Force | Out-Null
