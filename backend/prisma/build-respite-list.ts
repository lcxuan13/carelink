// 把衛福部的長照特約單位名單整理成 data/respite-providers.csv，只留喘息服務。
// npm run db:respite-list                下載官方檔案（部分網路環境會被官方網站擋下）
// npm run db:respite-list -- 檔案 日期    使用已下載的 abc.csv，日期是下載日，例如 2026-06-29
import { readFile, writeFile } from 'node:fs/promises';
import { parse } from 'csv-parse/sync';
import { parseAddress } from '../src/services/resourceSync.js';
import { todayInTaipei } from '../src/lib/time.js';

const SOURCE = 'https://ltcpap.mohw.gov.tw/publish/abc.csv';
const CITIES: Record<string, string> = {
  ...{
    '63000': '臺北市',
    '64000': '高雄市',
    '65000': '新北市',
    '66000': '臺中市',
    '67000': '臺南市',
    '68000': '桃園市',
  },
  ...{
    '10002': '宜蘭縣',
    '10004': '新竹縣',
    '10005': '苗栗縣',
    '10007': '彰化縣',
    '10008': '南投縣',
    '10009': '雲林縣',
  },
  ...{
    '10010': '嘉義縣',
    '10013': '屏東縣',
    '10014': '臺東縣',
    '10015': '花蓮縣',
    '10016': '澎湖縣',
    '10017': '基隆市',
  },
  ...{ '10018': '新竹市', '10020': '嘉義市', '09020': '金門縣', '09007': '連江縣' },
};
const AREA_CODES: Record<string, string> = {
  ...{ 臺北市: '02', 新北市: '02', 基隆市: '02', 桃園市: '03', 新竹市: '03', 新竹縣: '03', 宜蘭縣: '03', 花蓮縣: '03' },
  ...{
    苗栗縣: '037',
    臺中市: '04',
    彰化縣: '04',
    南投縣: '049',
    雲林縣: '05',
    嘉義市: '05',
    嘉義縣: '05',
    臺南市: '06',
  },
  ...{ 澎湖縣: '06', 高雄市: '07', 屏東縣: '08', 臺東縣: '089', 金門縣: '082', 連江縣: '0836' },
};
/** 整理成手機可以直接撥打的寫法：補區碼、分機改用 #。看不懂的保留原文 */
const phoneOf = (raw: string, city: string) => {
  const phone = raw
    .normalize('NFKC')
    .replace(/^[^\d(]+/, '')
    .replace(/－/g, '-')
    .replace(/(分機|轉|或)|\(?[\u4e00-\u9fff]+\)?/g, '$1') // 不保留聯絡人姓名
    .trim();
  const isFull = (s: string) => /^0(9\d{8}|[2-8]\d{7,8})$/.test(s.replace(/\D/g, ''));
  const area = AREA_CODES[city]!;
  for (const text of [phone, `${area}-${phone}`, `0${phone}`]) {
    if (isFull(text) && /^[\d()\-\s]+$/.test(text)) return text.replace(/(\d) +(?=\d)/g, '$1-');
    // 主機號碼後面接分機，例如 04-24060333-177
    const [, main, extension] = /^(.*\d)-(\d{2,5}(?:\D.*)?)$/.exec(text) ?? [];
    if (main && isFull(main)) return `${main}#${extension}`;
    const head = /^[\d()\-\s]*\d/.exec(text)?.[0];
    if (head && isFull(head)) return text;
  }
  return phone;
};
const KINDS: Record<string, string> = {
  '1': '到家：居家長照機構',
  '2': '社區：社區長照機構',
  '3': '住宿：住宿長照機構',
  A1: '住宿：老人福利機構',
  A2: '其他：身心障礙機構',
  A3: '住宿：護理之家',
};
/** 綜合式機構用第三階層代碼記錄包含哪幾種，例如 "1;2" 是居家加社區 */
const kindOf = (row: Record<string, string>) => {
  if (row['機構種類'] !== '4') return KINDS[row['機構種類']!] ?? '其他：診所、藥局、社區單位等';
  const parts = [...row['機構種類代碼第三階層']!].flatMap((c) => ({ '1': '到家', '2': '社區', '3': '住宿' })[c] ?? []);
  return `${parts.join('、') || '其他'}：綜合長照機構`;
};

const [file, asOf = todayInTaipei()] = process.argv.slice(2);
let text: string;
if (file) text = await readFile(file, 'utf8');
else {
  const response = await fetch(SOURCE);
  if (!response.ok) throw new Error(`下載失敗：HTTP ${response.status}`);
  text = await response.text();
}
const rows: Record<string, string>[] = parse(text, { columns: true, bom: true, relax_quotes: true });
const until = (row: Record<string, string>) => row['特約迄日']!.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
const active = rows
  .filter((r) => r['特約服務項目'] === '喘息服務' && until(r) >= asOf)
  .sort((a, b) => until(b).localeCompare(until(a))); // 同一單位有多份特約時，留期限最晚的

const located = active.map((row) => ({ row, ...parseAddress(row['地址全址']!.trim(), CITIES[row['縣市']!]!) }));
// 地址沒寫鄉鎮市區時，用同一個代碼的其他單位補上
const districts = new Map(located.filter((x) => x.district).map((x) => [x.row['區'], x.district]));

const seen = new Set<string>();
const cell = (s: string) => (/[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s);
const lines = located.flatMap(({ row, address, city, district }) => {
  const name = row['機構名稱']!.trim();
  const key = `${name}|${address}`;
  if (!name || seen.has(key)) return [];
  seen.add(key);
  return [
    [
      name,
      address,
      district || (districts.get(row['區']) ?? ''),
      phoneOf(row['機構電話']!.trim(), city),
      kindOf(row),
      until(row),
    ],
  ];
});
lines.sort((a, b) => a.join().localeCompare(b.join()));
// 負責人姓名與電子郵件屬於個人資料，不保留
const body = [['名稱', '地址', '鄉鎮市區', '聯絡電話', '類別', '特約期限'], ...lines].map((l) => l.map(cell).join(','));
await writeFile(new URL('../data/respite-providers.csv', import.meta.url), `# ${asOf}\n${body.join('\n')}\n`);
console.log(`${asOf}：${lines.length} 個單位`);
