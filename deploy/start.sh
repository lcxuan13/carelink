#!/bin/bash
# 同時執行 MySQL 與網站，任一個停止就結束，讓平台重新啟動
set -euo pipefail
mysqld &
db=$!
trap 'kill -TERM $web 2>/dev/null; wait $web 2>/dev/null; kill -TERM $db; wait $db' TERM INT
until mysqladmin ping --silent 2>/dev/null; do
  kill -0 $db || exit 1
  sleep 0.5
done
node dist/server.js &
web=$!
wait -n $db $web
