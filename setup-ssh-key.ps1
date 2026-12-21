<#
.SYNOPSIS
  One-time passwordless SSH key setup from your Windows PC to your Debian Homelab VM (192.168.1.50).
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\setup-ssh-key.ps1
#>
param(
  [string]$HostIp = "",
  [string]$User = "",
  [int]$Port = 0
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ConfigPath = Join-Path $ScriptDir "homelab.config.json"
$Config = Get-Content $ConfigPath -Raw | ConvertFrom-Json

if (-not $HostIp) { $HostIp = $Config.host }
if (-not $Port)   { $Port = [int]$Config.sshPort }
if (-not $User)   { $User = $Config.sshUser }

if (-not $User) {
  $User = Read-Host "Enter your Debian SSH username on $HostIp (e.g. root, debian, radu)"
  if (-not $User) { throw "SSH username is required." }
  $Config.sshUser = $User
  $Config | ConvertTo-Json -Depth 4 | Set-Content $ConfigPath -Encoding UTF8
  Write-Host "Saved sshUser='$User' to homelab.config.json" -ForegroundColor DarkGray
}

$SshDir = Join-Path $env:USERPROFILE ".ssh"
$KeyPath = Join-Path $SshDir "id_ed25519"
$PubPath = "$KeyPath.pub"

if (-not (Test-Path $SshDir)) {
  New-Item -ItemType Directory -Path $SshDir -Force | Out-Null
}

if (-not (Test-Path $PubPath)) {
  Write-Host "`n[1/3] Generating new Ed25519 SSH key at $KeyPath..." -ForegroundColor Cyan
  ssh-keygen -t ed25519 -f $KeyPath -N '""' -C "anime-compass-windows"
} else {
  Write-Host "`n[1/3] Using existing SSH public key: $PubPath" -ForegroundColor Cyan
}

$PubKey = (Get-Content $PubPath -Raw).Trim()

Write-Host "`n[2/3] Installing public key on $User@$HostIp (enter your Debian password ONCE)..." -ForegroundColor Cyan
$RemoteCmd = "mkdir -p ~/.ssh && chmod 700 ~/.ssh && touch ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys && grep -qxF '$PubKey' ~/.ssh/authorized_keys || echo '$PubKey' >> ~/.ssh/authorized_keys"
ssh -p $Port "$User@$HostIp" $RemoteCmd
if ($LASTEXITCODE -ne 0) { throw "Failed to install SSH key on $User@$HostIp." }

Write-Host "`n[3/3] Testing passwordless SSH login..." -ForegroundColor Cyan
$TestOut = ssh -p $Port -o BatchMode=yes -o ConnectTimeout=5 "$User@$HostIp" "echo SSH_KEY_OK"
if ($TestOut -match "SSH_KEY_OK") {
  Write-Host "`nSUCCESS! Passwordless SSH to $User@$HostIp is ready." -ForegroundColor Green
  Write-Host "Next step: run  powershell -ExecutionPolicy Bypass -File .\deploy.ps1" -ForegroundColor White
} else {
  throw "Passwordless login test failed. Check ~/.ssh/authorized_keys permissions on Debian."
}
