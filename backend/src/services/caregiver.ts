import type { FamilyMember, Prisma } from '@prisma/client';
import { elderName, memberName, visibleElder } from '../lib/access.js';
import { prisma } from '../lib/prisma.js';
import { DAY_MS, dateOnly, todayInTaipei } from '../lib/time.js';
import { changesForCaregiver } from './changes.js';
import { courseInclude, toMedication } from './doses.js';
import { healthInclude, toHealth } from './health.js';

/** 居服員看得到的長輩資料，只有照顧時必要的內容，不含病史、生日與居住縣市 */
export const careElder = {
  id: true,
  name: true,
  allergies: true,
  notes: true,
  emergencyContactName: true,
  emergencyContactPhone: true,
} satisfies Prisma.ElderSelect;

/** 居服員的長輩頁：目前用藥，以及每個項目最近一次的數值 */
export async function careElderDetail(elderId: string) {
  const [elder, medications, latest] = await Promise.all([
    prisma.elder.findUniqueOrThrow({ where: { id: elderId }, select: careElder }),
    prisma.medication.findMany({
      where: { elderId, OR: [{ endDate: null }, { endDate: { gte: dateOnly(todayInTaipei()) } }] },
      include: courseInclude,
      orderBy: [{ createdAt: 'asc' }, { name: 'asc' }],
    }),
    prisma.healthRecord.findMany({
      where: { elderId },
      distinct: ['type'],
      include: healthInclude,
      orderBy: [{ measuredAt: 'desc' }, { createdAt: 'desc' }],
    }),
  ]);
  return {
    ...elder,
    medications: medications.map((m) => toMedication(m)),
    health: latest.map(toHealth),
  };
}

const BRIEF_LOGS = 5;

/** 居服員上次離開後，別人寫的日誌，以及家屬處理過的異常。還沒處理的異常另外顯示在最上方 */
async function logsSince(member: FamilyMember, elderId: string, since: Date, handoverId?: string) {
  const logs = await prisma.careLog.findMany({
    where: {
      elderId,
      OR: [
        {
          type: { not: 'INCIDENT' },
          createdById: { not: member.id },
          createdAt: { gte: since },
          id: { not: handoverId },
        },
        { type: 'INCIDENT', handledAt: { gte: since } },
      ],
    },
    include: { elder: elderName, createdBy: memberName },
    orderBy: { occurredAt: 'desc' },
    take: BRIEF_LOGS + 1,
  });
  return { items: logs.slice(0, BRIEF_LOGS), hasMore: logs.length > BRIEF_LOGS };
}

/** 到班重點：每位長輩的過敏、注意事項、緊急聯絡，最近一則交接，以及上次到現在的日誌與變化 */
export async function shiftBriefs(member: FamilyMember) {
  const elders = await prisma.elder.findMany({
    where: visibleElder(member),
    select: {
      ...careElder,
      careLogs: {
        where: { type: 'HANDOVER' },
        orderBy: { occurredAt: 'desc' },
        take: 1,
        select: { id: true, content: true, occurredAt: true, createdBy: memberName },
      },
    },
    orderBy: { createdAt: 'asc' },
  });
  return Promise.all(
    elders.map(async ({ careLogs, ...e }) => {
      const handover = careLogs[0] ?? null;
      const changes = await changesForCaregiver(member, e.id);
      // 第一次照顧這位長輩時，看最近 7 天
      const since = changes?.since ?? new Date(Date.now() - 7 * DAY_MS);
      return { ...e, handover, changes, logs: await logsSince(member, e.id, since, handover?.id) };
    }),
  );
}
