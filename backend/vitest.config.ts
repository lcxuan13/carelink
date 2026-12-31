import { existsSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

if (existsSync('.env')) process.loadEnvFile('.env');

// 測試會清空資料表，所以固定使用另一個資料庫，避免誤刪開發資料
const url = new URL(process.env.DATABASE_URL ?? 'mysql://carelink@localhost:3306/carelink');
url.pathname = '/carelink_test';
process.env.DATABASE_URL = url.toString();

export default defineConfig({
  test: {
    globalSetup: './tests/setup.ts',
    env: { NODE_ENV: 'test', DATABASE_URL: url.toString() },
    fileParallelism: false,
  },
});
