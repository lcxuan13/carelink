import type { Regimen } from './doses.js';
import { DAY_MS, taipeiTime, todayInTaipei, toTaipei } from './time.js';

/** 會影響照顧方式、需要保留修改紀錄的長輩資料。依重要程度排列 */
export const PROFILE_FIELDS = [
  'allergies',
  'notes',
  'chronicConditions',
  'emergencyContactName',
  'emergencyContactPhone',
] as const;
export type ProfileField = (typeof PROFILE_FIELDS)[number];
export type Profile = Record<ProfileField, string | null>;

export const profileOf = (e: Profile) => Object.fromEntries(PROFILE_FIELDS.map((k) => [k, e[k]])) as Profile;

interface Revision {
  action: 'UPDATE' | 'RESUME';
  before: unknown;
  effectiveFrom: Date;
  changedAt: Date;
}
interface Course extends Omit<Regimen, 'times'> {
  id: string;
  createdAt: Date;
  startDate: Date;
  endDate: Date | null;
  schedules: { timeOfDay: string }[];
  revisions: Revision[];
}

const isoDate = (at: Date) => at.toISOString().slice(0, 10);
const sameRegimen = (a: Regimen, b: Regimen) =>
  a.name === b.name &&
  a.dosage === b.dosage &&
  (a.instructions ?? '') === (b.instructions ?? '') &&
  a.times.join() === b.times.join();

/** 比較 since 當時和現在的內容。改了又改回來，或新增後又停用的，對接手的人沒有差別，所以不列出 */
function medicationChange(m: Course, since: Date, now: Date) {
  const after: Regimen = {
    name: m.name,
    dosage: m.dosage,
    instructions: m.instructions,
    times: m.schedules.map((s) => s.timeOfDay).sort(),
  };
  const change = (kind: 'ADDED' | 'CHANGED' | 'STOPPED' | 'RESUMED', before: Regimen | null, from: Date | null) => ({
    medicationId: m.id,
    kind,
    before,
    after,
    /** 還沒生效時，才有開始的日期 */
    from: from && from > now ? from : null,
  });
  // since 之後才改的，或之前就排定、到 since 之後才生效的
  const later = m.revisions.filter((r) => r.changedAt > since || r.effectiveFrom > since);
  const resumed = later.find((r) => r.action === 'RESUME');
  const wasStopped = resumed !== undefined && resumed.effectiveFrom <= since;
  const isStopped = m.endDate !== null && isoDate(m.endDate) < todayInTaipei();

  if (m.createdAt > since) {
    return isStopped ? null : change('ADDED', null, taipeiTime(isoDate(m.startDate), '00:00'));
  }
  if (isStopped) {
    // 停用只記到日期：最後服用日的隔天就是按下停用的那天
    const stoppedOn = isoDate(new Date(m.endDate!.getTime() + DAY_MS));
    return !wasStopped && stoppedOn >= toTaipei(since).date ? change('STOPPED', null, null) : null;
  }
  if (wasStopped) return change('RESUMED', null, null);
  const before = later.find((r) => r.action === 'UPDATE')?.before as Regimen | undefined;
  if (!before || sameRegimen(before, after)) return null;
  return change('CHANGED', { ...before, times: [...before.times].sort() }, later.at(-1)!.effectiveFrom);
}

/** 用藥的變化。revisions 依生效時間由舊到新 */
export const medicationChanges = (medications: Course[], since: Date, now = new Date()) =>
  medications.flatMap((m) => medicationChange(m, since, now) ?? []);

/** 長輩資料的變化。revisions 由舊到新，第一筆就是 since 當時的內容 */
export function profileChanges(current: Profile, revisions: Pick<Revision, 'before' | 'changedAt'>[], since: Date) {
  const before = revisions.find((r) => r.changedAt > since)?.before as Profile | undefined;
  if (!before) return [];
  return PROFILE_FIELDS.filter((k) => (before[k] ?? null) !== (current[k] ?? null)).map((field) => ({
    field,
    before: before[field] ?? null,
    after: current[field] ?? null,
  }));
}

/** 每個項目最近一次的數值，和 since 之前的最後一次。records 由新到舊 */
export function healthChanges<T extends { type: string; measuredAt: Date }>(records: T[], since: Date) {
  return [...new Set(records.map((r) => r.type))].flatMap((type) => {
    const [after, ...older] = records.filter((r) => r.type === type) as [T, ...T[]];
    if (after.measuredAt <= since) return [];
    return { after, before: older.find((r) => r.measuredAt <= since) ?? null };
  });
}
