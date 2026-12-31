import type { MemberRole, Prisma } from '@prisma/client';
import { memberName } from '../lib/access.js';
import { doseSlots, type DoseResult, type Regimen, regimenAt } from '../lib/doses.js';
import { overlapping } from '../lib/overlap.js';
import { prisma } from '../lib/prisma.js';

const oldestFirst = [{ effectiveFrom: 'asc' as const }, { changedAt: 'asc' as const }];

/** 排程與修改紀錄，用來判斷某個時間適用的內容 */
export const courseInclude = {
  schedules: true,
  revisions: { orderBy: oldestFirst, include: { changedBy: memberName } },
};

export const doseInclude = (range: { gte: Date; lt: Date }) => ({
  ...courseInclude,
  logs: { where: { scheduledFor: range }, include: { recordedBy: memberName } },
});

interface Revision {
  id: string;
  action: 'UPDATE' | 'RESUME';
  before: unknown;
  effectiveFrom: Date;
  changedAt: Date;
  changedBy: { user: { displayName: string } };
}
interface Medication {
  id: string;
  elderId: string;
  name: string;
  dosage: string;
  instructions: string | null;
  firstDoseAt: Date;
  endDate: Date | null;
  schedules: { timeOfDay: string }[];
  revisions: Revision[];
  logs: {
    scheduledFor: Date;
    result: DoseResult;
    reason: string | null;
    takenAt: Date | null;
    recordedAt: Date;
    recordedBy: { id: string; role: MemberRole; user: { displayName: string } };
  }[];
}

/** 期間內的喘息，依長輩分組 */
export async function respitesIn(elder: Prisma.ElderWhereInput, range: { gte: Date; lt: Date }) {
  const rows = await prisma.appointment.findMany({
    where: { elder, type: 'RESPITE', ...overlapping(range) },
    select: { elderId: true, startsAt: true, endsAt: true },
  });
  return rows.map((r) => ({ ...r, endsAt: r.endsAt! })); // 喘息一定有結束時間，由資料庫檢查
}
type Respites = Awaited<ReturnType<typeof respitesIn>>;

/** 修改紀錄，最近的在前 */
export const toRevisions = (revisions: Revision[]) =>
  [...revisions]
    .sort((a, b) => b.changedAt.getTime() - a.changedAt.getTime())
    .map((r) => ({
      id: r.id,
      action: r.action,
      before: r.before,
      changedAt: r.changedAt,
      changedByName: r.changedBy.user.displayName,
    }));

/** 藥品現在適用的內容。修改若還沒生效，另外放在 upcoming */
export function toMedication(m: Omit<Medication, 'logs' | 'elderId'> & { startDate: Date }, now = new Date()) {
  const regimen = regimenAt(m, now);
  const pending = m.revisions.find((r) => r.effectiveFrom > now);
  const upcoming: (Regimen & { from: Date }) | null = pending
    ? { ...regimenAt(m, m.revisions.at(-1)!.effectiveFrom), from: pending.effectiveFrom }
    : null;
  return { id: m.id, startDate: m.startDate, endDate: m.endDate, ...regimen, upcoming };
}

/** 某個藥品在期間內的每一劑，整理成 API 回應 */
export const toDoses = (m: Medication, respites: Respites, from: string, to: string) =>
  doseSlots({ ...m, respites: respites.filter((r) => r.elderId === m.elderId) }, from, to).map(({ log, ...slot }) => ({
    medicationId: m.id,
    ...slot,
    record: log
      ? {
          reason: log.reason,
          takenAt: log.takenAt,
          recordedAt: log.recordedAt,
          by: { id: log.recordedBy.id, role: log.recordedBy.role, name: log.recordedBy.user.displayName },
        }
      : null,
  }));
