#!/bin/bash
# 建置映像檔時執行：先建好資料表並下載長照機構名單，網站啟動時就不必再等
set -euo pipefail
rm -rf /var/lib/mysql/*
mysqld --initialize-insecure
mysqld &
until mysqladmin ping --silent 2>/dev/null; do
  kill -0 $! || exit 1 # 啟動失敗就停止建置，不要一直等
  sleep 1
done
mysql -uroot <<'SQL'
CREATE DATABASE carelink CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'carelink'@'127.0.0.1' IDENTIFIED BY 'local-only';
GRANT ALL PRIVILEGES ON carelink.* TO 'carelink'@'127.0.0.1';
SQL
npx prisma migrate deploy
# 政府網站可能暫時連不上，失敗時不中斷；網站啟動後會再試
node --input-type=module -e "
  const { syncResources } = await import('/app/backend/dist/services/resourceSync.js');
  const results = await syncResources();
  for (const r of results) console.log(r.key, r.count ?? r.error);
  process.exit(0);
" || echo '長照資源下載失敗，略過'
mysqladmin -uroot shutdown
wait
