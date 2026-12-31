// 建立虛構的示範家庭。重複執行會先刪除舊的示範資料，不影響其他帳號。
import bcrypt from 'bcryptjs';
import { prisma } from '../src/lib/prisma.js';
import { createDemoFamily, deleteFamilies, demoNames } from '../src/services/demo.js';

const DEMO_PASSWORD = 'carelink-demo';
const emails = ['demo@carelink.test', 'family@carelink.test', 'caregiver@carelink.test'];

await deleteFamilies({ members: { some: { role: 'PRIMARY', user: { email: emails[0] } } } });
const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 12);
const [primaryUser, memberUser, caregiverUser] = await Promise.all(
  [
    [demoNames.primary, emails[0]!],
    [demoNames.member, emails[1]!],
    [demoNames.caregiver, emails[2]!],
  ].map(([displayName, email]) =>
    prisma.user.upsert({
      where: { email: email! },
      create: { email: email!, displayName: displayName!, passwordHash },
      update: { displayName: displayName!, passwordHash },
    }),
  ),
);

await createDemoFamily(prisma, {
  primary: primaryUser!.id,
  member: memberUser!.id,
  caregiver: caregiverUser!.id,
});

console.log(`示範帳號已建立：${emails.join('、')}（密碼見 prisma/seed.ts）`);
await prisma.$disconnect();
