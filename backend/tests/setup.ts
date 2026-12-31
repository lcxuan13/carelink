import { execSync } from 'node:child_process';

/** 測試前把 carelink_test 更新到最新的資料表結構。連線網址由 vitest.config.ts 設定 */
export default function setup() {
  execSync('npx prisma migrate deploy', { stdio: 'pipe' });
}
