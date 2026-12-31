import type { FamilyMember } from '@prisma/client';
import { healthChanges, medicationChanges, profileChanges } from '../lib/changes.js';
import { prisma } from '../lib/prisma.js';
import { DAY_MS, dayRange, todayInTaipei } from '../lib/time.js';
import { courseInclude } from './doses.js';
import { healthInclude, toHealth } from './health.js';

/** 從什麼時候算起：自己上次記錄、上次喘息結束、最近 7 天，或使用者指定的日期 */
export type Basis = 'LAST_RECORD' | 'RESPITE' | 'RECENT' | 'DATE';

/** 這位成員在今天之前，最後一次替這位長輩記錄的時間。沒有記錄過時為 null */
async function lastRecordAt(member: FamilyMember, elderId: string) {
  const before = { lt: dayRange(todayInTaipei()).gte };
  const [log, dose, health] = await Promise.all([
    prisma.careLog.aggregate({
      where: { elderId, createdById: member.id, createdAt: before },
      _max: { createdAt: true },
    }),
    prisma.medicationLog.aggregate({
      where: { medication: { elderId }, recordedById: member.id, recordedAt: before },
      _max: { recordedAt: true },
    }),
    prisma.healthRecord.aggregate({
      where: { elderId, createdById: member.id, createdAt: before },
      _max: { createdAt: true },
    }),
  ]);
  const times = [log._max.createdAt, dose._max.recordedAt, health._max.createdAt].flatMap((t) => t?.getTime() ?? []);
  return times.length ? new Date(Math.max(...times)) : null;
}

async function changesSince(elderId: string, since: Date, basis: Basis, isCaregiver: boolean) {
  const [elder, medications, health] = await Promise.all([
    prisma.elder.findUniqueOrThrow({
      where: { id: elderId },
      include: {
        revisions: { where: { medicationId: null, healthRecordId: null }, orderBy: { changedAt: 'asc' } },
      },
    }),
    prisma.medication.findMany({
      where: { elderId },
      include: courseInclude,
      orderBy: [{ createdAt: 'asc' }, { name: 'asc' }],
    }),
    prisma.healthRecord.findMany({
      where: { elderId },
      include: healthInclude,
      orderBy: [{ measuredAt: 'desc' }, { createdAt: 'desc' }],
      take: 1000,
    }),
  ]);
  return {
    since,
    basis,
    medications: medicationChanges(medications, since),
    health: healthChanges(health.map(toHealth), since),
    // 病史不提供給居服員
    profile: profileChanges(elder, elder.revisions, since).filter(
      (c) => !isCaregiver || c.field !== 'chronicConditions',
    ),
  };
}

/** 到班重點用：從居服員自己上次記錄算起。第一次照顧這位長輩時為 null */
export async function changesForCaregiver(member: FamilyMember, elderId: string) {
  const since = await lastRecordAt(member, elderId);
  return since && changesSince(elderId, since, 'LAST_RECORD', true);
}

/** 交接單用：沒有指定日期時，從上次喘息結束算起；沒有喘息過就看最近 7 天 */
export async function changesForHandover(elderId: string, date?: string) {
  if (date) return changesSince(elderId, dayRange(date).gte, 'DATE', false);
  const last = await prisma.appointment.findFirst({
    where: { elderId, type: 'RESPITE', endsAt: { lte: new Date() } },
    orderBy: { endsAt: 'desc' },
  });
  if (last?.endsAt) return changesSince(elderId, last.endsAt, 'RESPITE', false);
  const from = new Date(dayRange(todayInTaipei()).gte.getTime() - 6 * DAY_MS);
  return changesSince(elderId, from, 'RECENT', false);
}
