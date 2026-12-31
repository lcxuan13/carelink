// 手動同步政府開放資料：npm run db:resources
import { prisma } from '../src/lib/prisma.js';
import { retireUnused, syncResources } from '../src/services/resourceSync.js';

await retireUnused();
const results = await syncResources();
for (const r of results) console.log(r.key, 'error' in r ? `失敗：${r.error}` : `${r.count} 筆`);
await prisma.$disconnect();
if (results.some((r) => 'error' in r)) process.exitCode = 1;
