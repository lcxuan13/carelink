import { z } from 'zod';

const realDate = (s: string) => {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
};

export const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式不正確')
  .refine(realDate, '日期不存在');
export const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, '時間格式不正確');
export const timestamp = z.iso.datetime({ offset: true, error: '時間格式不正確' }).transform((s) => new Date(s));
/** 已經發生的事，容許裝置時鐘快一分鐘 */
export const pastTimestamp = timestamp.refine((d) => d.getTime() <= Date.now() + 60_000, '不能填寫未來的時間');
export const id = z.uuid('ID 格式不正確');

export const text = (max: number) =>
  z.string({ error: '這是必填欄位' }).trim().min(1, '這是必填欄位').max(max, `最多 ${max} 個字`);

// 空字串視為「清空欄位」
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `最多 ${max} 個字`)
    .transform((s) => s || null)
    .nullish();

/** 家屬按「已處理」時可以寫下怎麼處理 */
export const handledBody = z.object({ note: optionalText(200) });
