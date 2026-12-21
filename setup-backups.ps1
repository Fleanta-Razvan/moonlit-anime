<#
.SYNOPSIS
  Installs a nightly 03:30 SQLite online backup cron job on the Homelab Debian VM
  with 14-day gzipped retention in ~/anime-compass/data/backups/.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\setup-backups.ps1
#>
$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$Config = Get-Content (Join-Path $ScriptDir "homelab.config.json") -Raw | ConvertFrom-Json
$Target = "$($Config.sshUser)@$($Config.host)"
$Port = [int]$Config.sshPort

$InstallScript = @'
set -e
BACKUP_SCRIPT="$HOME/anime-compass/nightly-backup.sh"
mkdir -p "$HOME/anime-compass/data/backups"

cat > "$BACKUP_SCRIPT" << 'EOF'
#!/usr/bin/env bash
set -euo pipefail
DATA_DIR="$HOME/anime-compass/data"
BACKUP_DIR="$DATA_DIR/backups"
mkdir -p "$BACKUP_DIR"
STAMP="$(date +%Y-%m-%d_%H%M%S)"
OUT_RAW="$BACKUP_DIR/moonlit-$STAMP.sqlite"

# Flush WAL cleanly inside running container (if up), then copy & gzip
if docker ps --format '{{.Names}}' | grep -qx 'anime-compass'; then
  docker exec anime-compass node --input-type=module -e "import { DatabaseSync } from 'node:sqlite'; const d = new DatabaseSync('/app/data/anime_compass.sqlite'); d.exec('PRAGMA wal_checkpoint(TRUNCATE);'); d.close();" 2>/dev/null || true
fi

if [ -f "$DATA_DIR/anime_compass.sqlite" ]; then
  cp "$DATA_DIR/anime_compass.sqlite" "$OUT_RAW"
  gzip -f "$OUT_RAW"
  # Retain last 14 days of nightly backups
  find "$BACKUP_DIR" -name 'moonlit-*.sqlite.gz' -mtime +14 -delete
fi
EOF

chmod +x "$BACKUP_SCRIPT"
(crontab -l 2>/dev/null | grep -v 'nightly-backup.sh' || true; echo "30 3 * * * $BACKUP_SCRIPT >> $HOME/anime-compass/data/backups/cron.log 2>&1") | crontab -

# Run once right now to verify
"$BACKUP_SCRIPT"
ls -lh "$HOME/anime-compass/data/backups"/moonlit-*.sqlite.gz | tail -n 3
'@

Write-Host "Installing nightly SQLite backup cron on $Target ..." -ForegroundColor Cyan
$InstallScript | ssh -p $Port $Target "tr -d '\r' | bash -s"
if ($LASTEXITCODE -ne 0) { throw "Failed to install nightly backup cron." }
Write-Host "Nightly 03:30 SQLite backup (14-day retention) is active!" -ForegroundColor Green
