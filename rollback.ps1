<#
.SYNOPSIS
  Instantly rolls back the live Homelab container to the previous Docker image
  (anime-compass:prev) without touching ~/anime-compass/data/.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\rollback.ps1
#>
$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$Config = Get-Content (Join-Path $ScriptDir "homelab.config.json") -Raw | ConvertFrom-Json
$Target = "$($Config.sshUser)@$($Config.host)"
$Port = [int]$Config.sshPort

$RollbackScript = @'
set -e
if ! docker image inspect anime-compass:prev >/dev/null 2>&1; then
  echo "ERROR: No anime-compass:prev image available to roll back to."
  exit 1
fi
docker tag anime-compass:prev anime-compass:latest
cd "$HOME/anime-compass"
docker compose up -d --no-build
'@

Write-Host "Rolling back Homelab container to anime-compass:prev..." -ForegroundColor Yellow
$RollbackScript | ssh -p $Port $Target "tr -d '\r' | bash -s"
if ($LASTEXITCODE -ne 0) { throw "Rollback failed." }
Start-Sleep -Seconds 3
$Health = Invoke-RestMethod -Uri "http://$($Config.host):$($Config.appPort)/api/health" -TimeoutSec 5
Write-Host "Rolled back! Live version: v$($Health.version) ($($Health.users) user(s), $($Health.anime) anime)" -ForegroundColor Green
