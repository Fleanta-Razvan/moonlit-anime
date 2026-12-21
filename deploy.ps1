<#
.SYNOPSIS
  One-command deploy & update script: Windows PC -> Linux/Debian Homelab VM.
  - First deploy: uploads app + your current local SQLite DB (if Homelab has no DB yet).
  - Future updates: NEVER overwrites live Homelab DB; creates a timestamped backup first,
    rebuilds Docker cleanly, and verifies /api/health.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\deploy.ps1
#>
param(
  [string]$HostIp = "",
  [string]$User = "",
  [int]$Port = 0,
  [switch]$SkipTests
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

$RemoteDir = $Config.remoteDir
$AppPort = [int]$Config.appPort
$CookieSecure = if ($Config.cookieSecure) { "true" } else { "false" }
$Tz = if ($Config.timezone) { $Config.timezone } else { "Europe/Bucharest" }
$Target = "$User@$HostIp"

$Pkg = Get-Content (Join-Path $ScriptDir "server\package.json") -Raw | ConvertFrom-Json
$Version = $Pkg.version
$BuildTime = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")

Write-Host "`n====================================================" -ForegroundColor Cyan
Write-Host "  Moonlit Anime v$Version -> Homelab (${HostIp}:${AppPort})" -ForegroundColor Cyan
Write-Host "====================================================`n" -ForegroundColor Cyan

if (-not $SkipTests) {
  Write-Host "[0/5] Running pre-deploy smoke test..." -ForegroundColor Yellow
  node (Join-Path $ScriptDir "server\scripts\smoke-test.mjs")
  if ($LASTEXITCODE -ne 0) { throw "Pre-deploy smoke test failed! Aborting deploy." }
}

# 1. Check required local tools
foreach ($tool in @("ssh", "scp", "tar")) {
  if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
    throw "Required Windows tool '$tool' not found in PATH."
  }
}

# 2. Pack clean source archive (excludes node_modules, client/dist, data/*.sqlite)
$BundlePath = Join-Path $env:TEMP "anime-compass-deploy.tar.gz"
if (Test-Path $BundlePath) { Remove-Item $BundlePath -Force }

Write-Host "[1/5] Packing clean source bundle..." -ForegroundColor Yellow
Push-Location $ScriptDir
try {
  tar -czf $BundlePath `
    Dockerfile `
    docker-compose.yml `
    .dockerignore `
    .env.example `
    server/package.json `
    server/src `
    client/package.json `
    client/package-lock.json `
    client/index.html `
    client/vite.config.ts `
    client/tsconfig.json `
    client/tailwind.config.js `
    client/postcss.config.js `
    client/public `
    client/src
  if ($LASTEXITCODE -ne 0) { throw "tar failed to create deploy bundle." }
} finally {
  Pop-Location
}
$SizeKB = [math]::Round((Get-Item $BundlePath).Length / 1KB, 1)
Write-Host "      Bundle ready: $SizeKB KB" -ForegroundColor DarkGray

# 3. Verify Docker on remote Debian VM & prepare directories + pre-update backup
Write-Host "[2/5] Checking Docker & preparing $RemoteDir on $HostIp..." -ForegroundColor Yellow
$PrepScript = @"
set -e
TARGET_DIR=`$HOME/anime-compass
if ! command -v docker >/dev/null 2>&1; then
  echo "ERROR: Docker is not installed on this VM. Install it with: curl -fsSL https://get.docker.com | sh"
  exit 1
fi
mkdir -p "`$TARGET_DIR/data/backups"
if [ ! -f "`$TARGET_DIR/.env" ]; then
  printf 'PORT=%s\nCOOKIE_SECURE=%s\nREGISTRATION_OPEN=true\nTZ=%s\n' '$AppPort' '$CookieSecure' '$Tz' > "`$TARGET_DIR/.env"
  echo "Created initial .env (COOKIE_SECURE=$CookieSecure, PORT=$AppPort)"
fi
if [ -f "`$TARGET_DIR/data/anime_compass.sqlite" ]; then
  TS=`$(date +%Y%m%d-%H%M%S)
  cp "`$TARGET_DIR/data/anime_compass.sqlite" "`$TARGET_DIR/data/backups/anime_compass-`$TS.sqlite"
  ls -1t "`$TARGET_DIR/data/backups"/anime_compass-*.sqlite 2>/dev/null | tail -n +11 | xargs -r rm -f
  echo "REMOTE_DB_EXISTS=1"
else
  echo "REMOTE_DB_EXISTS=0"
fi
"@
$PrepOut = $PrepScript | ssh -p $Port $Target "tr -d '\r' | bash -s"
if ($LASTEXITCODE -ne 0) {
  Write-Host $PrepOut -ForegroundColor Red
  throw "Remote preparation failed."
}
$RemoteHasDb = (($PrepOut -join "`n") -match "REMOTE_DB_EXISTS=1")
if ($RemoteHasDb) {
  Write-Host "      Live Homelab DB detected -> automatic backup saved in data/backups/ (will NOT overwrite)" -ForegroundColor Green
} else {
  Write-Host "      No Homelab DB yet (first-time deploy)" -ForegroundColor DarkGray
}

# 4. Upload bundle (+ initial SQLite DB ONLY if Homelab has no DB yet)
Write-Host "[3/5] Uploading bundle to $Target..." -ForegroundColor Yellow
scp -P $Port $BundlePath "${Target}:${RemoteDir}/deploy.tar.gz"
if ($LASTEXITCODE -ne 0) { throw "scp upload failed." }
Remove-Item $BundlePath -Force -ErrorAction SilentlyContinue

$LocalDb = Join-Path $ScriptDir "data\anime_compass.sqlite"
if ((-not $RemoteHasDb) -and (Test-Path $LocalDb)) {
  Write-Host "      Seeding Homelab with your current SQLite DB (first deploy only)..." -ForegroundColor Cyan
  if (Get-Command node -ErrorAction SilentlyContinue) {
    try {
      node --input-type=module -e "import { DatabaseSync } from 'node:sqlite'; const d = new DatabaseSync(process.argv[1]); d.exec('PRAGMA wal_checkpoint(TRUNCATE);'); d.close();" "$LocalDb" 2>$null
    } catch {}
  }
  scp -P $Port "$LocalDb" "${Target}:${RemoteDir}/data/anime_compass.sqlite"
  if ($LASTEXITCODE -ne 0) { throw "Failed to upload initial SQLite database." }
}

# 5. Extract & rebuild Docker container on Debian VM
Write-Host "[4/5] Rebuilding & restarting Docker container on $HostIp..." -ForegroundColor Yellow
$BuildScript = @"
set -e
cd "`$HOME/anime-compass"
tar -xzf deploy.tar.gz
rm -f deploy.tar.gz
chmod -R a+rwX "`$HOME/anime-compass/data" 2>/dev/null || true
if docker image inspect anime-compass:latest >/dev/null 2>&1; then
  docker tag anime-compass:latest anime-compass:prev
fi
BUILD_TIME="$BuildTime" docker compose up -d --build --remove-orphans
docker image prune -f >/dev/null 2>&1 || true
"@
$BuildScript | ssh -p $Port $Target "tr -d '\r' | bash -s"
if ($LASTEXITCODE -ne 0) { throw "Remote Docker build failed." }

# 6. Verify live health endpoint
Write-Host "[5/5] Verifying live health at http://${HostIp}:${AppPort}/api/health ..." -ForegroundColor Yellow
$Healthy = $false
$HealthResp = $null
for ($i = 1; $i -le 15; $i++) {
  try {
    $HealthResp = Invoke-RestMethod -Uri "http://${HostIp}:${AppPort}/api/health" -TimeoutSec 3
    if ($HealthResp.status -eq "ok") {
      $Healthy = $true
      break
    }
  } catch {
    Start-Sleep -Seconds 2
  }
}

if ($Healthy) {
  Write-Host "`n====================================================" -ForegroundColor Green
  Write-Host "  DEPLOYED SUCCESSFULLY!" -ForegroundColor Green
  Write-Host "  URL:     http://${HostIp}:${AppPort}" -ForegroundColor White
  Write-Host "  Version: v$($HealthResp.version) (built $($HealthResp.buildTime))" -ForegroundColor White
  Write-Host "  Data:    $($HealthResp.users) user(s), $($HealthResp.anime) anime" -ForegroundColor White
  Write-Host "====================================================`n" -ForegroundColor Green
} else {
  Write-Host "`nContainer started, but /api/health didn't respond within 30s." -ForegroundColor Yellow
  Write-Host "Inspect logs with: ssh -p $Port $Target 'cd $RemoteDir && docker compose logs --tail=40'" -ForegroundColor White
}
