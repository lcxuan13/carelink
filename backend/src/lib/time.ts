// 資料庫一律存 UTC；「某一天」與用藥時間以台北時間解讀（台灣沒有日光節約時間）
export const DAY_MS = 24 * 60 * 60 * 1000;

export const taipeiTime = (date: string, time: string) => new Date(`${date}T${time}:00+08:00`);

export const dayRange = (from: string, to = from) => ({
  gte: taipeiTime(from, '00:00'),
  lt: new Date(taipeiTime(to, '00:00').getTime() + DAY_MS),
});

// MySQL 的 DATE 欄位
export const dateOnly = (date: string) => new Date(`${date}T00:00:00Z`);

/** 轉成台北當地的日期與時刻 */
export function toTaipei(at: Date) {
  const local = new Date(at.getTime() + 8 * 60 * 60 * 1000).toISOString();
  return { date: local.slice(0, 10), time: local.slice(11, 16) };
}

export const todayInTaipei = () => toTaipei(new Date()).date;
