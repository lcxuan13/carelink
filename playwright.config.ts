import { defineConfig } from '@playwright/test';

const PORT = 4200;

// 以展示版模式啟動已建置的網站。每個測試按一次「體驗」，得到一份自己的虛構資料，互不影響
export default defineConfig({
  testDir: './e2e',
  workers: 2,
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: 'zh-TW',
    timezoneId: 'Asia/Taipei',
    actionTimeout: 10_000,
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'npm start --prefix backend',
    env: { PORT: String(PORT), DEMO_MODE: '1' },
    url: `http://localhost:${PORT}/api/auth/config`,
  },
});
