import { describe, expect, it } from 'vitest';
import { monthPlans } from '../src/data/demoCalendar.js';

const respite = { from: 5, to: 7 };
const dateOf = (today: string, offset: number) =>
  new Date(Date.parse(today) + offset * 86_400_000).toISOString().slice(0, 10);

describe('示範行事曆', () => {
  it.each([
    ['2026-12-31', '2026-12-01', '2027-01-31'],
    ['2027-01-31', '2027-01-01', '2027-02-28'],
    ['2028-02-01', '2028-02-01', '2028-03-31'],
    ['2027-06-15', '2027-06-01', '2027-07-31'],
  ])('%s 打開時，當月與下個月每天都有安排', (today, first, last) => {
    const plans = monthPlans(today, respite);
    const dates = new Set(plans.map((p) => dateOf(today, p.offset)));
    const all = (Date.parse(last) - Date.parse(first)) / 86_400_000 + 1;
    // 今天的安排寫在 demo.ts
    dates.add(today);
    expect(dates.size).toBe(all);
    expect([...dates].sort()[0]).toBe(first);
    expect([...dates].sort().at(-1)).toBe(last);
    expect(plans.some((p) => p.offset === 0)).toBe(false);
  });

  // 一整年的每一天打開都要成立
  it('喘息期間沒有其他安排，同一位長輩不會同時有兩件事', () => {
    for (let i = 0; i < 366; i++) {
      const today = dateOf('2027-01-01', i);
      const plans = monthPlans(today, respite);
      expect(plans.filter((p) => p.elder === 'grandpa' && p.offset >= 5 && p.offset <= 7)).toEqual([]);
      const slots = plans.map((p) => `${p.elder} ${p.offset} ${p.time}`);
      expect(new Set(slots).size, today).toBe(slots.length);
    }
  });
});
