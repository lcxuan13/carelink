// 不論使用者的裝置時區，全站都以台北時間顯示與輸入
const timeZone = 'Asia/Taipei';

const parts = new Intl.DateTimeFormat('en-CA', {
  timeZone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function split(value: string | Date) {
  const p = Object.fromEntries(parts.formatToParts(new Date(value)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

export const toDate = (value: string | Date) => split(value).date;
export const toTime = (value: string | Date) => split(value).time;
export const today = () => toDate(new Date());
export const toTimestamp = (date: string, time: string) => `${date}T${time}:00+08:00`;

/** "2026-01-05" → "1月5日（一）" */
export function dayLabel(date: string) {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return `${m}月${d}日（${'日一二三四五六'[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}）`;
}

export const momentLabel = (value: string) => `${dayLabel(toDate(value))} ${toTime(value)}`;

/** 行程橫跨哪些日期。喘息可能跨好幾天，其他行程只有一天 */
export const isOnDay = (a: { startsAt: string; endsAt?: string | null }, date: string) =>
  toDate(a.startsAt) <= date && date <= toDate(a.endsAt ?? a.startsAt);

/** 在某一天顯示的時刻；前一天就開始的喘息從 00:00 算起 */
export const timeOnDay = (a: { startsAt: string }, date: string) =>
  toDate(a.startsAt) < date ? '00:00' : toTime(a.startsAt);

export function addDays(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 整個月的日期，以及 1 號前需要空幾格 */
export function monthDays(month: string) {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    blanks: new Date(Date.UTC(y, m - 1, 1)).getUTCDay(),
    days: Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`),
  };
}

export function shiftMonth(month: string, delta: number) {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7);
}

export function age(birthDate: string) {
  const birth = birthDate.slice(0, 10);
  const now = today();
  return Number(now.slice(0, 4)) - Number(birth.slice(0, 4)) - (now.slice(5) < birth.slice(5) ? 1 : 0);
}
