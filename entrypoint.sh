#!/bin/sh
set -eu

cd /app

cookie_file="${COOKIE_FILE:-/app/cookie.txt}"
downloads_dir="${DOWNLOADS_DIR:-/app/downloads}"

if [ -f "$cookie_file" ]; then
  if ! chown root:10001 "$cookie_file" || ! chmod 0440 "$cookie_file"; then
    echo "无法初始化 Cookie 权限，请确认 Cookie bind mount 使用 :rw" >&2
    exit 1
  fi
else
  echo "Cookie 文件不存在或不是普通文件，登录音质接口将不可用: $cookie_file" >&2
fi

# Older compose deployments have only the downloads volume mounted.
export DATA_DIR="${DATA_DIR:-$downloads_dir}"
mkdir -p "$DATA_DIR" "$downloads_dir"
chown 10001:10001 "$DATA_DIR"
if [ "$DATA_DIR" != "$downloads_dir" ]; then chmod 0700 "$DATA_DIR"; fi
if ! chown -R 10001:10001 "$downloads_dir"; then
  echo "无法初始化下载目录权限，请确认 downloads bind mount 可写" >&2
  exit 1
fi

exec gosu 10001:10001 gunicorn \
  --bind 0.0.0.0:5000 \
  --workers 1 \
  --threads 4 \
  --timeout 300 \
  --access-logfile - \
  --error-logfile - \
  backend.app:app
