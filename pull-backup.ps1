<#
.SYNOPSIS
  Downloads a timestamped backup of your live Homelab SQLite database to your Windows PC.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\pull-backup.ps1
#>
param(
  [string]$HostIp = "",
  [string]$User = "",
  [int]$Port = 0
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$Config = Get-Content (Join-Path $ScriptDir "homelab.config.json") -Raw | ConvertFrom-Json

if (-not $HostIp) { $HostIp = $Config.host }
if (-not $Port)   { $Port = [int]$Config.sshPort }
if (-not $User)   { $User = $Config.sshUser }
if (-not $User)   { $User = Read-Host "Enter your Debian SSH username on $HostIp" }

$RemoteDir = $Config.remoteDir
$BackupDir = Join-Path $ScriptDir "backups"
if (-not (Test-Path $BackupDir)) { New-Item -ItemType Directory -Path $BackupDir -Force | Out-Null }

$Stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$DestFile = Join-Path $BackupDir "anime_compass-homelab-$Stamp.sqlite"

Write-Host "Creating safe snapshot on $User@$HostIp and downloading..." -ForegroundColor Cyan
ssh -p $Port "$User@$HostIp" "cp $RemoteDir/data/anime_compass.sqlite /tmp/anime_compass_snap.sqlite"
if ($LASTEXITCODE -ne 0) { throw "Failed to snapshot remote database." }

scp -P $Port "${User}@${HostIp}:/tmp/anime_compass_snap.sqlite" "$DestFile"
ssh -p $Port "$User@$HostIp" "rm -f /tmp/anime_compass_snap.sqlite"

$SizeKB = [math]::Round((Get-Item $DestFile).Length / 1KB, 1)
Write-Host "Backup saved: $DestFile ($SizeKB KB)" -ForegroundColor Green
