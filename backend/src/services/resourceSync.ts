import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { parse } from 'csv-parse/sync';
import { type OpenDataset, openDatasets } from '../data/resourceSources.js';
import { prisma } from '../lib/prisma.js';
import { DAY_MS } from '../lib/time.js';

type Row = Record<string, string>;

/** 各縣市的檔案編碼不同：先嚴格嘗試 UTF-8，失敗才當作 Big5 */
export function decodeCsv(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('big5').decode(bytes);
  }
}

// NFKC 不會轉換這幾個部首字
const RADICALS: Record<string, string> = { '\u2ea0': '民', '\u2ec4': '西', '\u2ed1': '長' };

/**
 * 有些名冊混用看起來一樣、編碼不同的字（例如「⼤同區」的第一個字是部首 U+2F24），
 * 不轉成一般漢字的話，同一區會分成兩個選項，搜尋也找不到。只轉這類字，不動全形標點。
 */
export const unifyHan = (s: string) =>
  s.replace(/[\u2e80-\u2fdf\uf900-\ufaff]/g, (c) => RADICALS[c] ?? c.normalize('NFKC'));

const clean = (s: string | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
const pick = (row: Row, ...columns: string[]) => clean(columns.map((c) => row[c]).find((v) => clean(v)));

// 臺北市的名冊含外縣市機構，地址省略縣市，要用行政區域代碼判斷
const CITY_BY_CODE: Record<string, string> = { '63': '臺北市', '65': '新北市', '68': '桃園市' };

// 臺南市的名冊只給行政區代碼（67000010 起，每區加 10），地址不含區名
const TAINAN_DISTRICTS = (
  '新營 鹽水 白河 柳營 後壁 東山 麻豆 下營 六甲 官田 大內 佳里 學甲 西港 七股 將軍 北門 新化 善化 新市 ' +
  '安定 山上 玉井 楠西 南化 左鎮 仁德 歸仁 關廟 龍崎 永康 東 南 北 安南 安平 中西'
).split(' ');

// 必須列出縣市，否則「苗栗市」「彰化市」會被誤認為縣市
const CITY =
  /^((?:臺北|新北|桃園|臺中|臺南|高雄|基隆|新竹|嘉義)市|(?:新竹|苗栗|彰化|南投|雲林|嘉義|屏東|宜蘭|花蓮|臺東|澎湖|金門|連江)縣)/;

export function parseAddress(address: string, fallbackCity: string) {
  const text = address
    .replace(/^\(?\d{3,6}\)?\s*/, '')
    .replace(/^台/, '臺')
    .replace(/^(\S{2}[縣市])\1/, '$1'); // 原始資料偶爾重複寫縣市
  const city = CITY.exec(text)?.[1];
  const rest = city ? text.slice(city.length) : text;
  const district = /^(\S{1,2}[區鄉鎮市]|阿里山鄉|三地門鄉|太麻里鄉|那瑪夏區)/.exec(rest)?.[1] ?? '';
  return { city: city ?? fallbackCity, district, address: (city ?? fallbackCity) + rest };
}

const NAME_COLUMNS = [
  ...['機構名稱', '辦理單位', '服務單位', '單位名稱', '名稱', 'hosp_name', '申請特約單位名稱'],
  ...['特約服務提供單位', '服務提供單位', '服務單位名稱', 'organizer', 'text'],
];
const ADDRESS_COLUMNS = ['機構（服務）地址', '地址', 'hosp_addr', '單位地址', 'address', 'informaddress'];

/** 轉成統一格式。聯絡人姓名、負責人與 Email 屬於個人資料，刻意不匯入。 */
export function parseDataset(dataset: OpenDataset, csv: string) {
  // 臺中市的檔案有多個 BOM、混用換行，且結尾少一個引號
  let text = unifyHan(csv).replace(/^\uFEFF+/, '').replace(/\r\n?/g, '\n');
  if ((text.split('"').length - 1) % 2) text += '"';
  const rows: Row[] = parse(text, {
    columns: (header: string[]) => header.map(clean),
    bom: true,
    skip_empty_lines: true,
    relax_column_count: true,
    relax_quotes: true,
  });
  const result = new Map<string, ReturnType<typeof toResource>>();
  function toResource(row: Row, name: string, rawAddress: string, category: OpenDataset['category']) {
    const code = pick(row, '行政區域代碼').slice(0, 2);
    const until = pick(row, '特約期限');
    const tainan = /^67000(\d{2})0$/.exec(pick(row, '行政區'))?.[1];
    const district = tainan ? `${TAINAN_DISTRICTS[Number(tainan) - 1]}區` : pick(row, '鄉鎮市區');
    const location = parseAddress(
      tainan && !rawAddress.includes(district) ? dataset.city + district + rawAddress : rawAddress,
      CITY_BY_CODE[code] ?? dataset.city,
    );
    const identity = [dataset.key, name, location.address, ...(dataset.categoryBy ? [category] : [])];
    const phone = pick(row, '市話', '連絡電話', '聯絡電話', '電話', 'tel', '單位連絡市話', 'informtel');
    const extension = pick(row, '分機', '市話分機', 'extension');
    return {
      sourceKey: dataset.key,
      externalKey: createHash('sha256').update(identity.join('|')).digest('hex'),
      name: name.slice(0, 150),
      category,
      city: location.city.slice(0, 10),
      district: (location.district || district).slice(0, 10),
      address: location.address.slice(0, 250),
      phone: (extension ? `${phone} 分機 ${extension}` : phone).slice(0, 100) || null,
      serviceArea: pick(row, '服務區別', '服務區域', 'service_area').slice(0, 500) || null,
      serviceItem:
        [pick(row, '服務項目', 'service_item', '類別', '類型'), until && `特約到 ${until}`]
          .filter(Boolean)
          .join('，')
          .slice(0, 200) || null,
      isActive: true,
    };
  }
  for (const row of rows) {
    const name = pick(row, ...NAME_COLUMNS);
    const address = pick(row, ...ADDRESS_COLUMNS) || (dataset.withoutAddress ? dataset.city : '');
    const by = dataset.categoryBy;
    const category = by ? by.rules.find(([rule]) => rule.test(row[by.column] ?? ''))?.[1] : dataset.category;
    if (!name || !address || !category || /停業|歇業|終止/.test(pick(row, '服務情形'))) continue;
    const resource = toResource(row, name, address, category);
    if (dataset.ownCityOnly && resource.city !== dataset.city) continue;
    if (!result.has(resource.externalKey)) result.set(resource.externalKey, resource);
  }
  return [...result.values()];
}

/** 專案內附的名單，第一行是名單日期 */
async function readBundled(file: string) {
  const text = await readFile(new URL(`../../data/${file}`, import.meta.url), 'utf8');
  const [first = ''] = text.split('\n', 1);
  return { asOf: new Date(`${first.slice(2)}T00:00:00+08:00`), csv: text.slice(first.length + 1) };
}

async function download(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return { asOf: new Date(), csv: decodeCsv(new Uint8Array(await response.arrayBuffer())) };
}

async function syncDataset(dataset: OpenDataset) {
  const { key, title, provider, pageUrl } = dataset;
  const info = { title, provider, pageUrl };
  await prisma.resourceSource.upsert({ where: { key }, create: { key, ...info }, update: info });
  try {
    const { asOf, csv } = await (dataset.file ? readBundled(dataset.file) : download(dataset.url));
    const resources = parseDataset(dataset, csv);

    // 來源偶爾會回傳錯誤頁或不完整的檔案。筆數驟減時保留舊資料，不要把機構全部下架
    const current = await prisma.careResource.count({ where: { sourceKey: key, isActive: true } });
    if (resources.length === 0 || resources.length < current / 2) {
      throw new Error(`筆數異常：目前 ${current} 筆，新資料 ${resources.length} 筆`);
    }

    const existing = await prisma.careResource.findMany({ where: { sourceKey: key }, select: { externalKey: true } });
    const known = new Set(existing.map((r) => r.externalKey));
    const incoming = resources.map((r) => r.externalKey);
    await prisma.$transaction([
      prisma.careResource.createMany({ data: resources.filter((r) => !known.has(r.externalKey)) }),
      ...resources
        .filter((r) => known.has(r.externalKey))
        .map((r) => prisma.careResource.update({ where: { externalKey: r.externalKey }, data: r })),
      prisma.careResource.updateMany({
        where: { sourceKey: key, externalKey: { notIn: incoming } },
        data: { isActive: false },
      }),
      prisma.resourceSource.update({ where: { key }, data: { lastSyncedAt: asOf, lastError: null } }),
    ]);
    return { key, count: resources.length };
  } catch (err) {
    const lastError = (err instanceof Error ? err.message : String(err)).slice(0, 300);
    await prisma.resourceSource.update({ where: { key }, data: { lastError } });
    return { key, error: lastError };
  }
}

/** 不再使用的來源：機構下架，但保留收藏與已排定的喘息 */
export const retireUnused = () =>
  prisma.careResource.updateMany({
    where: { isActive: true, sourceKey: { notIn: openDatasets.map((d) => d.key) } },
    data: { isActive: false },
  });

/** 依序同步，避免同時對政府網站送出大量請求。單一來源失敗不影響其他來源。 */
export async function syncResources(datasets = openDatasets) {
  const results = [];
  for (const dataset of datasets) results.push(await syncDataset(dataset));
  return results;
}

/** 只同步超過一天沒有更新的來源，因此重新啟動伺服器不會重複下載 */
async function syncStale() {
  const sources = await prisma.resourceSource.findMany({ select: { key: true, lastSyncedAt: true } });
  const syncedAt = new Map(sources.map((s) => [s.key, s.lastSyncedAt?.getTime() ?? 0]));
  const isFresh = await Promise.all(
    openDatasets.map(async ({ key, file }) => {
      const last = syncedAt.get(key) ?? 0;
      return file ? last === (await readBundled(file)).asOf.getTime() : last > Date.now() - DAY_MS;
    }),
  );
  const stale = openDatasets.filter((_d, i) => !isFresh[i]);
  if (stale.length === 0) return;
  await retireUnused();
  const results = await syncResources(stale);
  const failed = results.filter((r) => 'error' in r);
  console.log(`長照資源同步：成功 ${results.length - failed.length}，失敗 ${failed.length}`);
}

/** delay：展示版的名單已在建置時下載，晚一點再更新，不和第一位訪客搶資源 */
export function scheduleResourceSync(delay = 0) {
  const run = () => syncStale().catch((err) => console.error('長照資源同步失敗', err?.name));
  setTimeout(run, delay).unref();
  return setInterval(run, 60 * 60 * 1000);
}
