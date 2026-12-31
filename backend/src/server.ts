import { app } from './app.js';
import { prisma } from './lib/prisma.js';
import { isDemoSite, scheduleDemoCleanup } from './services/demo.js';
import { scheduleResourceSync } from './services/resourceSync.js';

const port = Number(process.env.PORT ?? 4000);
await prisma.$connect(); // 資料庫連不上就直接結束，不要等到第一個請求才發現
const server = app.listen(port, (err) => {
  if (err) throw err;
  console.log(`CareLink API：http://localhost:${port}`);
});
const timers = [scheduleResourceSync(isDemoSite() ? 5 * 60_000 : 0), ...(isDemoSite() ? [scheduleDemoCleanup()] : [])];

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    timers.forEach(clearInterval);
    server.close(() => prisma.$disconnect().then(() => process.exit(0)));
  });
}
