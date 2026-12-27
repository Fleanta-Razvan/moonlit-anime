#!/bin/sh
set -e

DATA_ROOT="${DATA_DIR:-/app/data}"
mkdir -p "$DATA_ROOT/avatars" "$DATA_ROOT/models" "$DATA_ROOT/backups"

# When started as root (standard Docker bind-mount case), fix permissions on persistent volume
# then drop privileges to the unprivileged `node` user immediately.
if [ "$(id -u)" = "0" ]; then
  chown -R node:node "$DATA_ROOT" 2>/dev/null || true
  exec gosu node "$@"
fi

exec "$@"
