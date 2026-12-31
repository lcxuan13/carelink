import { describe, expect, it } from 'vitest';
import { matchAllergies } from '../src/lib/allergy.js';
import { medicationChanges } from '../src/lib/changes.js';
import { doseSlots, firstDose } from '../src/lib/doses.js';

const at = (s: string) => new Date(`${s}:00+08:00`);

describe('用藥規則', () => {
  const course = {
    name: '藥',
    dosage: '1 顆',
    instructions: null,
    revisions: [],
    firstDoseAt: at('2026-05-01T21:00'),
    endDate: null,
    schedules: [{ timeOfDay: '08:00' }, { timeOfDay: '21:00' }],
    logs: [],
  };
  const statuses = (now: string) =>
    doseSlots(course, '2026-05-01', '2026-05-02', at(now)).map((s) => `${s.date.slice(8)} ${s.time} ${s.status}`);

  it('從指定的那一劑開始，過了 60 分鐘才算沒有登記', () => {
    expect(statuses('2026-05-02T07:59')).toEqual(['01 21:00 MISSED', '02 08:00 UPCOMING', '02 21:00 UPCOMING']);
    expect(statuses('2026-05-02T09:00')[1]).toBe('02 08:00 DUE');
    expect(statuses('2026-05-02T09:01')[1]).toBe('02 08:00 MISSED');
  });

  it('修改只影響生效之後的劑次，停用到恢復之間不列入', () => {
    const before = { name: '藥', dosage: '1 顆', instructions: null, times: ['08:00', '21:00'] };
    const change = (action: 'UPDATE' | 'RESUME', from: string, changedAt = from) => ({
      action,
      before,
      effectiveFrom: at(from),
      changedAt: at(changedAt),
    });
    const list = (c: object) =>
      doseSlots(
        { ...course, dosage: '2 顆', schedules: [{ timeOfDay: '09:00' }], ...c },
        '2026-05-01',
        '2026-05-03',
        at('2026-05-04T00:00'),
      ).map((s) => `${s.date.slice(8)} ${s.time} ${s.dosage}`);
    expect(list({ revisions: [change('UPDATE', '2026-05-02T08:30')] })).toEqual([
      '01 21:00 1 顆',
      '02 08:00 1 顆',
      '02 09:00 2 顆',
      '03 09:00 2 顆',
    ]);
    expect(list({ revisions: [change('RESUME', '2026-05-02T00:00', '2026-05-03T08:00')] })).toEqual([
      '01 21:00 1 顆',
      '03 09:00 2 顆',
    ]);
  });

  it('喘息期間沒有登記的，不算沒有登記', () => {
    const respites = [{ startsAt: at('2026-05-02T08:00'), endsAt: at('2026-05-02T21:00') }];
    const result = doseSlots({ ...course, respites }, '2026-05-01', '2026-05-02', at('2026-05-03T00:00'));
    expect(result.map((s) => s.status)).toEqual(['MISSED', 'RESPITE', 'MISSED']);
  });

  it('新增藥品時從選定的那一次、下一次或開始日的第一次開始', () => {
    const now = at('2026-05-01T08:01');
    const times = ['21:00', '08:00'];
    expect(firstDose('2026-05-01', times, null, now)).toEqual(at('2026-05-01T21:00'));
    expect(firstDose('2026-05-01', times, '08:00', now)).toEqual(at('2026-05-01T08:00'));
    expect(firstDose('2026-05-01', ['08:00'], null, now)).toEqual(at('2026-05-02T08:00'));
    expect(firstDose('2026-05-03', times, '21:00', now)).toEqual(at('2026-05-03T08:00'));
  });
});

describe('過敏比對', () => {
  it.each([
    ['盤尼西林', '盤尼西林', ['盤尼西林']],
    ['對盤尼西林過敏', '盤尼西林膠囊', ['對盤尼西林過敏']],
    ['盤尼西林類、海鮮', '盤尼西林', ['盤尼西林類']],
    ['海鮮, Penicillin', 'ＰＥＮＩＣＩＬＬＩＮ G', ['Penicillin']],
    ['無藥物過敏', '無藥物', []],
    ['無', '示範藥品', []],
    [null, '盤尼西林', []],
    ['海鮮', '盤尼西林', []],
  ])('過敏「%s」、藥名「%s」', (allergies, name, expected) => {
    expect(matchAllergies(allergies, name)).toEqual(expected);
  });
});

describe('上次到現在的用藥變化', () => {
  const since = at('2026-05-10T17:00');
  const now = at('2026-05-12T09:00');
  const base = {
    id: 'm',
    name: '藥',
    dosage: '2 顆',
    instructions: null,
    createdAt: at('2026-04-01T00:00'),
    startDate: new Date('2026-04-01'),
    endDate: null as Date | null,
    schedules: [{ timeOfDay: '08:00' }],
  };
  const regimen = (dosage: string) => ({ name: '藥', dosage, instructions: null, times: ['08:00'] });
  const revision = (dosage: string, changedAt: string, from = changedAt, action: 'UPDATE' | 'RESUME' = 'UPDATE') => ({
    action,
    before: regimen(dosage),
    changedAt: at(changedAt),
    effectiveFrom: at(from),
  });
  const kinds = (m: object) =>
    medicationChanges([{ ...base, revisions: [], ...m }], since, now).map((c) => [c.kind, c.before?.dosage ?? null]);

  it('以上次看到的內容和現在比較，改回原樣就不列出', () => {
    expect(kinds({ revisions: [revision('1 顆', '2026-05-09T10:00')] })).toEqual([]);
    expect(kinds({ revisions: [revision('1 顆', '2026-05-11T10:00'), revision('3 顆', '2026-05-11T12:00')] })).toEqual([
      ['CHANGED', '1 顆'],
    ]);
    expect(kinds({ revisions: [revision('2 顆', '2026-05-11T10:00'), revision('3 顆', '2026-05-11T12:00')] })).toEqual(
      [],
    );
  });

  it('先前排定、之後才生效的修改也列出；還沒生效的附上日期', () => {
    expect(kinds({ revisions: [revision('1 顆', '2026-05-10T10:00', '2026-05-11T00:00')] })).toEqual([
      ['CHANGED', '1 顆'],
    ]);
    const [pending] = medicationChanges(
      [{ ...base, revisions: [revision('1 顆', '2026-05-12T08:00', '2026-05-13T00:00')] }],
      since,
      now,
    );
    expect(pending!.from).toEqual(at('2026-05-13T00:00'));
  });

  it('區分新增、停用與恢復，期間內新增又停用的不列出', () => {
    const added = { createdAt: at('2026-05-11T09:00') };
    expect(kinds(added)).toEqual([['ADDED', null]]);
    expect(kinds({ endDate: new Date('2026-05-11') })).toEqual([['STOPPED', null]]);
    expect(kinds({ endDate: new Date('2026-05-08') })).toEqual([]);
    expect(kinds({ ...added, endDate: new Date('2026-05-11') })).toEqual([]);
    const resumed = [revision('2 顆', '2026-05-11T10:00', '2026-05-05T00:00', 'RESUME')];
    expect(kinds({ revisions: resumed })).toEqual([['RESUMED', null]]);
    expect(kinds({ revisions: resumed, endDate: new Date('2026-05-11') })).toEqual([]);
  });
});
