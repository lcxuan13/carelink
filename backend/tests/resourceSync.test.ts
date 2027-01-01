import { readFileSync } from 'node:fs';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type OpenDataset, openDatasets } from '../src/data/resourceSources.js';
import { prisma } from '../src/lib/prisma.js';
import { decodeCsv, parseAddress, parseDataset, syncResources } from '../src/services/resourceSync.js';

const dataset: OpenDataset = {
  key: 'test-source',
  title: '測試名單',
  provider: '測試機關',
  pageUrl: 'https://example.test',
  category: 'RESPITE',
  city: '臺北市',
  url: 'https://example.test/list.csv',
};

describe('資料轉換', () => {
  it('能讀 UTF-8 與 Big5', () => {
    expect(decodeCsv(new TextEncoder().encode('長照'))).toBe('長照');
    expect(decodeCsv(Uint8Array.from([0xaa, 0xf8, 0xb7, 0xd3]))).toBe('長照');
  });

  it.each([
    ['桃園市八德區廣福路276號', '桃園市', '八德區', '桃園市八德區廣福路276號'],
    ['台北市士林區前港里', '臺北市', '士林區', '臺北市士林區前港里'],
    ['嘉義市玉康路160號', '嘉義市', '', '嘉義市玉康路160號'],
    ['嘉義市嘉義市長竹里雅竹路1號', '嘉義市', '', '嘉義市長竹里雅竹路1號'],
    ['330 桃園市桃園區中山路1號', '桃園市', '桃園區', '桃園市桃園區中山路1號'],
  ])('解析地址 %s', (input, city, district, address) => {
    expect(parseAddress(input, '臺北市')).toEqual({ city, district, address });
  });

  it.each([
    ['360苗栗市高苗里大同路1號', '苗栗縣', '苗栗市', '苗栗縣苗栗市高苗里大同路1號'],
    ['二水鄉員集路三段647號', '彰化縣', '二水鄉', '彰化縣二水鄉員集路三段647號'],
  ])('地址省略縣市時不把鄉鎮市當成縣市 %s', (input, city, district, address) => {
    expect(parseAddress(input, city)).toEqual({ city, district, address });
  });

  it('一份名冊含多種服務時依欄位分類，並由代碼補上行政區', () => {
    const tainan = openDatasets.find((d) => d.key === 'tainan-registry')!;
    const csv = [
      '服務項目,單位名稱,縣市,行政區,地址,連絡電話',
      '日間照顧服務,甲,67000,67000370,民權路三段370號,06-1',
      '居家服務,甲,67000,67000370,民權路三段370號,06-1',
      '專業服務,乙,67000,67000320,某路1號,06-2',
    ].join('\n');
    expect(parseDataset(tainan, csv).map((r) => [r.name, r.category, r.district, r.address])).toEqual([
      ['甲', 'DAY_CARE', '中西區', '臺南市中西區民權路三段370號'],
      ['甲', 'HOME_CARE', '中西區', '臺南市中西區民權路三段370號'],
    ]);
  });

  it('官方名冊沒有地址時仍保留機構，且不匯入負責人', () => {
    const taichung = openDatasets.find((d) => d.key === 'taichung-day-care')!;
    const [r] = parseDataset(taichung, '機構名稱,機構負責人\n某社區長照機構,王小姐\n');
    expect(r).toMatchObject({ name: '某社區長照機構', city: '臺中市', address: '臺中市', phone: null });
    expect(JSON.stringify(r)).not.toContain('王小姐');
  });

  it('臺北市名冊中的新北市機構歸在新北市，且不匯入聯絡人', () => {
    const csv =
      '行政區域代碼,機構名稱,服務區別,機構（服務）地址,市話,分機,聯絡窗口\n65000100,某護理之家,全區,淡水區中正東路1號,(02)1234,12,林小姐\n';
    const [r] = parseDataset(dataset, csv);
    expect(r).toMatchObject({ city: '新北市', district: '淡水區', phone: '(02)1234 分機 12' });
    expect(JSON.stringify(r)).not.toContain('林小姐');
  });

  it('容忍多個 BOM、混用換行與結尾缺少引號', () => {
    const csv = '\uFEFF\uFEFF單位名稱,地址,電話\n"甲","臺中市北區a路","04-1"\r\n"乙","臺中市西區b路","04-2';
    expect(parseDataset(dataset, csv).map((r) => [r.name, r.phone])).toEqual([
      ['甲', '04-1'],
      ['乙', '04-2'],
    ]);
  });

  it('處理欄位內換行、重複資料與已終止服務', () => {
    const csv =
      '服務單位,地址,電話,服務情形\n甲,桃園市中壢區a路,"03-1\n03-2",服務中\n甲,桃園市中壢區a路,03-1,服務中\n乙,桃園市中壢區b路,03-3,終止服務\n';
    const result = parseDataset(dataset, csv);
    expect(result.map((r) => [r.name, r.phone])).toEqual([['甲', '03-1 03-2']]);
  });

  it('把編碼不同的異體字轉成一般漢字，同一區不會變成兩個選項', () => {
    const csv =
      '機構名稱,地址\n' +
      '甲⻑照機構（⼤同）,臺北市\u2f24同區承德路1號\n乙長照機構,臺北市大同區承德路2號\n丙機構,新北市汐\u2f4c區1號\n';
    const list = parseDataset(dataset, csv);
    expect(list.map((r) => r.district)).toEqual(['大同區', '大同區', '汐止區']);
    expect(list[0]).toMatchObject({ name: '甲長照機構（大同）', address: '臺北市大同區承德路1號' });
  });
});

describe('內附的喘息名單', () => {
  const respite = openDatasets.find((d) => d.file)!;
  const csv = () => readFileSync(new URL(`../data/${respite.file}`, import.meta.url), 'utf8');

  it('涵蓋 22 縣市，都有名稱、行政區、照顧方式與特約期限', () => {
    const list = parseDataset(respite, csv().slice(csv().indexOf('\n') + 1));
    expect(new Set(list.map((r) => r.city)).size).toBe(22);
    expect(list.length).toBeGreaterThan(4000);
    for (const r of list) {
      expect(r.district, r.address).toMatch(/[區鄉鎮市]$/);
      expect(r.serviceItem, r.name).toMatch(/^(住宿|到家|社區|其他).*，特約到 \d{4}-\d\d-\d\d$/);
    }
  });

  it('不含負責人與電子郵件', () => {
    expect(csv().split('\n')[1]).toBe('名稱,地址,鄉鎮市區,聯絡電話,類別,特約期限');
    expect(csv()).not.toContain('@');
  });
});

describe('同步到資料庫', () => {
  const csv = (names: string[]) => `名稱,地址,聯絡電話\n${names.map((n) => `${n},嘉義市東區${n}路,05-1`).join('\n')}`;
  const respond = (body: string, status = 200) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body, { status })),
    );
  const active = () => prisma.careResource.count({ where: { sourceKey: dataset.key, isActive: true } });

  beforeEach(() => prisma.resourceSource.deleteMany({ where: { key: dataset.key } }));
  afterEach(() => vi.unstubAllGlobals());
  afterAll(() => prisma.$disconnect());

  it('重複同步不會產生重複資料，移除的機構會下架', async () => {
    respond(csv(['a', 'b', 'c']));
    await syncResources([dataset]);
    await syncResources([dataset]);
    expect(await active()).toBe(3);
    respond(csv(['a', 'b']));
    await syncResources([dataset]);
    expect(await active()).toBe(2);
    expect(await prisma.careResource.count({ where: { sourceKey: dataset.key } })).toBe(3);
  });

  it('來源故障或筆數驟減時保留舊資料並記錄錯誤', async () => {
    respond(csv(['a', 'b', 'c', 'd']));
    await syncResources([dataset]);
    for (const [body, status] of [
      ['', 500],
      ['<html>維護中</html>', 200],
      [csv(['a']), 200],
    ] as const) {
      respond(body, status);
      const [result] = await syncResources([dataset]);
      expect(result).toHaveProperty('error');
      expect(await active()).toBe(4);
    }
    const source = await prisma.resourceSource.findUniqueOrThrow({ where: { key: dataset.key } });
    expect(source.lastError).toContain('筆數異常');
  });
});
