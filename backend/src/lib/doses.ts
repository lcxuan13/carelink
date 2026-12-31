import { isDuring, type Period } from './overlap.js';
import { dateOnly, DAY_MS, taipeiTime, toTaipei } from './time.js';

// 用藥判斷的唯一一份規則。「今天」、服藥紀錄、回診摘要與交接單都由這裡產生，不要在別處另外計算。

export const DOSE_RESULTS = ['TAKEN', 'REFUSED', 'HELD', 'NOT_TAKEN'] as const;
export type DoseResult = (typeof DOSE_RESULTS)[number];
/** RESPITE 喘息期間由機構照顧，不算待辦也不算沒有登記；UPCOMING 還沒到時間；DUE 時間到了；MISSED 過了緩衝時間仍沒有登記，不代表沒有服藥 */
export type DoseStatus = DoseResult | 'RESPITE' | 'UPCOMING' | 'DUE' | 'MISSED';

// 操作上的設計，不是醫療標準
export const EARLY_MINUTES = 60; // 比排定時間早這麼多以上，登記前要再確認
export const LATE_MINUTES = 60; // 過了這麼久還沒登記，才顯示已過時間
const MINUTE = 60_000;

/** 藥品可以修改的內容 */
export interface Regimen {
  name: string;
  dosage: string;
  instructions: string | null;
  times: string[];
}
interface Revision {
  action: 'UPDATE' | 'RESUME';
  before: unknown;
  effectiveFrom: Date;
  changedAt: Date;
}
interface Course extends Omit<Regimen, 'times'> {
  /** 從這一劑開始提醒與記錄 */
  firstDoseAt: Date;
  /** 最後服用日；使用中為 null */
  endDate?: Date | null;
  schedules: { timeOfDay: string }[];
  /** 依生效時間、修改時間由舊到新 */
  revisions: Revision[];
  /** 這位長輩的喘息期間 */
  respites?: Period[];
}
interface Log {
  scheduledFor: Date;
  takenAt?: Date | null;
  recordedAt: Date;
  result: DoseResult;
}

export const isEarly = (scheduledFor: Date, at: Date) => scheduledFor.getTime() - at.getTime() > EARLY_MINUTES * MINUTE;

/** 某個時間適用的內容。修改只影響生效之後，之前的劑次仍用修改前的內容 */
export function regimenAt(c: Course, at: Date): Regimen {
  const next = c.revisions.find((r) => r.effectiveFrom > at);
  if (next) return next.before as Regimen;
  return {
    name: c.name,
    dosage: c.dosage,
    instructions: c.instructions,
    times: c.schedules.map((s) => s.timeOfDay).sort(),
  };
}

/** 停用之後、恢復之前沒有安排用藥 */
const isPaused = (c: Course, at: Date) =>
  c.revisions.some((r) => r.action === 'RESUME' && r.effectiveFrom <= at && at < r.changedAt);

/** 這個時間是否有安排用藥 */
export function isScheduled(course: Course, scheduledFor: Date) {
  const { date, time } = toTaipei(scheduledFor);
  return (
    scheduledFor >= course.firstDoseAt &&
    (!course.endDate || dateOnly(date) <= course.endDate) &&
    !isPaused(course, scheduledFor) &&
    regimenAt(course, scheduledFor).times.includes(time)
  );
}

function statusOf(scheduledFor: Date, log: Log | undefined, inRespite: boolean, now: Date): DoseStatus {
  if (log) return log.result;
  if (inRespite) return 'RESPITE';
  if (scheduledFor > now) return 'UPCOMING';
  return now.getTime() - scheduledFor.getTime() > LATE_MINUTES * MINUTE ? 'MISSED' : 'DUE';
}

/** 期間內的每一劑。已登記的一定列出，即使之後停用了藥品 */
export function doseSlots<L extends Log>(course: Course & { logs: L[] }, from: string, to: string, now = new Date()) {
  const logs = new Map(course.logs.map((l) => [l.scheduledFor.getTime(), l]));
  const slots = new Set(logs.keys());
  const allTimes = new Set([
    ...course.schedules.map((s) => s.timeOfDay),
    ...course.revisions.flatMap((r) => (r.before as Regimen).times),
  ]);
  for (let day = dateOnly(from); day <= dateOnly(to); day = new Date(day.getTime() + DAY_MS)) {
    for (const timeOfDay of allTimes) {
      const at = taipeiTime(day.toISOString().slice(0, 10), timeOfDay);
      if (isScheduled(course, at)) slots.add(at.getTime());
    }
  }
  return [...slots]
    .sort((a, b) => a - b)
    .map((slot) => {
      const scheduledFor = new Date(slot);
      const log = logs.get(slot);
      const { date, time } = toTaipei(scheduledFor);
      const inRespite = isDuring(scheduledFor, course.respites ?? []);
      // 提早登記後才修改劑量時，以登記當時的內容為準
      const givenAt = log ? Math.min(slot, (log.takenAt ?? log.recordedAt).getTime()) : slot;
      const { times: _times, ...regimen } = regimenAt(course, new Date(givenAt));
      return {
        ...regimen,
        scheduledFor,
        date,
        time,
        status: statusOf(scheduledFor, log, inRespite, now),
        inRespite,
        isStopped: !!course.endDate && dateOnly(date) > course.endDate,
        log,
      };
    });
}

/**
 * 新增藥品時，決定從哪一劑開始。開始日在未來就從那天第一次開始；
 * 否則從今天選定的那一次開始，沒有選就從下一次開始。
 */
export function firstDose(startDate: string, times: string[], firstTime: string | null | undefined, now = new Date()) {
  const today = toTaipei(now).date;
  const sorted = [...times].sort();
  if (startDate > today) return taipeiTime(startDate, sorted[0]!);
  if (firstTime) return taipeiTime(today, firstTime);
  const next = sorted.map((t) => taipeiTime(today, t)).find((at) => at > now);
  return next ?? new Date(taipeiTime(today, sorted[0]!).getTime() + DAY_MS);
}
