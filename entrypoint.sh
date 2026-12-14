#!/bin/sh
set -eu

cd /app

export COOKIE_FILE="${COOKIE_FILE:-/app/cookie.txt}"
export DOWNLOADS_DIR="${DOWNLOADS_DIR:-/app/downloads}"
# Older installations keep the database in the downloads volume.
export DATA_DIR="${DATA_DIR:-$DOWNLOADS_DIR}"
umask 077
python -I /app/backend/runtime_storage.py prepare
gosu 10001:10001 python -I /app/backend/runtime_storage.py check

# Gunicorn resets the process umask. Decimal 63 is octal 077.
exec gosu 10001:10001 gunicorn \
  --bind 0.0.0.0:5000 \
  --umask 63 \
  --workers 1 \
  --threads 4 \
  --timeout 300 \
  --access-logfile - \
  --error-logfile - \
  backend.app:app
