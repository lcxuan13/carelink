import type { ResourceCategory } from '@prisma/client';

// 縣市名單來自政府資料開放平臺，授權為「政府資料開放授權條款－第 1 版」。
// 欄位名稱各縣市不同，由 services/resourceSync.ts 統一轉換。

export interface OpenDataset {
  key: string;
  title: string;
  provider: string;
  pageUrl: string;
  category: ResourceCategory;
  city: string; // 地址沒有寫縣市時使用
  /** 一份名冊含多種服務時依欄位分類；沒有列出的服務不匯入 */
  categoryBy?: { column: string; rules: [RegExp, ResourceCategory][] };
  /** 只匯入該縣市境內的機構，避免和鄰近縣市的名冊重複 */
  ownCityOnly?: boolean;
  /** 官方名冊沒有提供地址，仍匯入機構名稱 */
  withoutAddress?: boolean;
  url: string;
  /** 改讀專案內附的檔案；檔案第一行是名單日期 */
  file?: string;
}

const page = (id: number) => `https://data.gov.tw/dataset/${id}`;
const taoyuan = (dataset: string, resource: string) =>
  `https://opendata.tycg.gov.tw/api/dataset/${dataset}/resource/${resource}/download`;
const chiayi = (oid: string, rid: string) =>
  `https://data.chiayi.gov.tw/opendata/api/getResource?oid=${oid}&rid=${rid}`;

const taichung = (rid: string) => `https://newdatacenter.taichung.gov.tw/api/v1/no-auth/resource.download?rid=${rid}`;
const kaohsiung = (id: string) => `https://data.kcg.gov.tw/File/DirectDownload/${id}`;

export const openDatasets: OpenDataset[] = [
  {
    // 涵蓋 22 縣市。官方網站會擋下國外主機，線上展示版連不到，所以把整理過的名單放在專案內
    key: 'ltc-respite',
    title: '長照特約服務單位名單（喘息服務）',
    provider: '衛生福利部',
    pageUrl: 'https://ltcpap.mohw.gov.tw/',
    category: 'RESPITE',
    city: '',
    file: 'respite-providers.csv',
    url: 'https://ltcpap.mohw.gov.tw/publish/abc.csv',
  },
  {
    key: 'taipei-registry',
    title: '臺北市銀髮族服務相關機構',
    provider: '臺北市政府社會局',
    pageUrl: page(128777),
    category: 'DAY_CARE',
    // 社區喘息已由臺北市喘息服務資料涵蓋
    categoryBy: {
      column: '機構類型',
      rules: [
        [/日間照顧/, 'DAY_CARE'],
        [/居家服務/, 'HOME_CARE'],
      ],
    },
    city: '臺北市',
    url: 'https://data.taipei/api/dataset/40c16fac-ff03-4da7-91a0-75272f732149/resource/f432adf0-0e92-473f-a81e-5d5e8ef75965/download',
  },
  {
    key: 'taipei-day-care-multi',
    title: '臺北市銀髮族服務－小規模多機能',
    provider: '臺北市政府社會局',
    pageUrl: page(121317),
    category: 'DAY_CARE',
    city: '臺北市',
    url: 'https://data.taipei/api/dataset/2d32278e-7606-4ac2-bdb7-ef3bfd8461be/resource/2ab15ace-a058-4170-8da2-ecfe5707e926/download',
  },
  {
    key: 'newtaipei-day-care',
    title: '新北市日照中心',
    provider: '新北市政府衛生局',
    pageUrl: page(123720),
    category: 'DAY_CARE',
    city: '新北市',
    url: 'https://data.ntpc.gov.tw/api/datasets/3c61017b-f42b-45f3-b0c3-30449dd7d7f7/csv/file',
  },
  {
    key: 'hsinchu-county-day-care',
    title: '新竹縣長照日間照顧服務',
    provider: '新竹縣政府',
    pageUrl: page(130286),
    category: 'DAY_CARE',
    city: '新竹縣',
    url: 'https://ws.hsinchu.gov.tw/001/Upload/1/opendata/8774/992/31ff78fe-93b3-4098-8ca4-fd475c1888a9.csv',
  },
  {
    key: 'hsinchu-city-day-care',
    title: '新竹市社區式服務類長期照顧服務機構',
    provider: '新竹市衛生局',
    pageUrl: page(87946),
    category: 'DAY_CARE',
    ownCityOnly: true,
    city: '新竹市',
    url: 'https://odws.hccg.gov.tw/001/Upload/25/opendataback/9059/317/5b35d838-7f37-433b-8d20-9b746d2a2d05.csv',
  },
  {
    key: 'hsinchu-city-home-care',
    title: '新竹市居家式服務類長期照顧服務機構',
    provider: '新竹市衛生局',
    pageUrl: page(87945),
    category: 'HOME_CARE',
    city: '新竹市',
    url: 'https://odws.hccg.gov.tw/001/Upload/25/opendataback/9059/318/5f1d5ca7-e0c1-49e0-a36f-c3345ea545ca.csv',
  },
  {
    key: 'taichung-day-care',
    title: '臺中市日間照顧中心',
    provider: '臺中市政府衛生局',
    pageUrl: page(94034),
    category: 'DAY_CARE',
    withoutAddress: true,
    city: '臺中市',
    url: taichung('96e94b05-0768-4ba9-9a32-b3c7e7634d39'),
  },
  {
    key: 'taichung-home-care',
    title: '臺中市居家服務提供單位',
    provider: '臺中市政府衛生局',
    pageUrl: page(146988),
    category: 'HOME_CARE',
    city: '臺中市',
    url: taichung('5f813c50-c908-430a-9850-0b7b6148d920'),
  },
  {
    key: 'taichung-transport',
    title: '臺中市失能者交通接送服務',
    provider: '臺中市政府衛生局',
    pageUrl: page(91903),
    category: 'TRANSPORT',
    city: '臺中市',
    url: taichung('96251524-861c-4b92-9401-590444adcb8f'),
  },
  {
    key: 'changhua-day-care',
    title: '彰化縣日間照顧中心',
    provider: '彰化縣政府社會處',
    pageUrl: page(95188),
    category: 'DAY_CARE',
    city: '彰化縣',
    url: 'https://email.chcg.gov.tw/df/v1p8ex3iwjs339vvp5ncrifbr2xsr5',
  },
  {
    key: 'tainan-registry',
    title: '臺南市複合型服務中心（B 單位）',
    provider: '臺南市政府衛生局',
    pageUrl: page(176293),
    category: 'DAY_CARE',
    categoryBy: {
      column: '服務項目',
      rules: [
        [/日間照顧|小規模多機能/, 'DAY_CARE'],
        [/居家服務/, 'HOME_CARE'],
        [/交通接送/, 'TRANSPORT'],
      ],
    },
    city: '臺南市',
    url: 'https://data.tainan.gov.tw/File/ResourceCsvDownload/625e5c1e-219b-4170-8f8d-43af433dd8f4',
  },
  {
    key: 'kaohsiung-day-care',
    title: '高雄市 112 年日間照顧中心喘息服務特約單位',
    provider: '高雄市政府衛生局',
    pageUrl: page(161343),
    category: 'DAY_CARE',
    city: '高雄市',
    url: kaohsiung('52b314e6-8afe-46c6-87af-2ea568ef360b'),
  },
  {
    key: 'kaohsiung-home-care',
    title: '高雄市居家長照機構',
    provider: '高雄市政府社會局',
    pageUrl: page(128115),
    category: 'HOME_CARE',
    city: '高雄市',
    url: kaohsiung('59ac925f-10dd-42f7-a540-ab6c4218b93d'),
  },
  {
    key: 'taoyuan-day-care',
    title: '桃園市日間照顧、小規模多機能服務提供單位名冊',
    provider: '桃園市政府社會局',
    pageUrl: page(161013),
    category: 'DAY_CARE',
    city: '桃園市',
    url: taoyuan('7e076556-a8f1-4449-b4de-4389954a25da', 'f4b17e39-0560-4c2d-815d-b50b15a9880d'),
  },
  {
    key: 'taoyuan-transport',
    title: '桃園市長照交通接送服務單位',
    provider: '桃園市政府社會局',
    pageUrl: page(148536),
    category: 'TRANSPORT',
    city: '桃園市',
    url: taoyuan('ad10c5d0-b128-4daf-866e-4cfc9a78dadb', 'e21c957c-1ff5-4c7e-9fcc-7132b96b0033'),
  },
  {
    key: 'taoyuan-home-nursing',
    title: '桃園市居家護理所',
    provider: '桃園市政府衛生局',
    pageUrl: page(94368),
    category: 'HOME_NURSING',
    city: '桃園市',
    url: taoyuan('fe4cda8c-181c-48e2-958e-4c9b2d75729c', '5886d976-c08e-4afd-8c87-46e47ed60261'),
  },
  {
    key: 'chiayi-home-care',
    title: '嘉義市居家服務',
    provider: '嘉義市政府',
    pageUrl: page(122722),
    category: 'HOME_CARE',
    city: '嘉義市',
    url: chiayi('6af205cf-6836-4379-916a-5f5ef3a9f53b', 'd1651657-4aba-4051-9d77-0c726eac419f'),
  },
  {
    key: 'chiayi-day-care',
    title: '嘉義市日間照顧服務（含小規模多機能）',
    provider: '嘉義市政府',
    pageUrl: page(63103),
    category: 'DAY_CARE',
    city: '嘉義市',
    url: chiayi('5e9287e3-a1a8-4514-bec8-0cf014dc35fb', '440bcfb2-64f7-45eb-89a6-dcee83feed1b'),
  },
  {
    key: 'chiayi-transport',
    title: '嘉義市長照交通接送服務',
    provider: '嘉義市政府',
    pageUrl: page(122734),
    category: 'TRANSPORT',
    city: '嘉義市',
    url: chiayi('6f1af480-e132-4774-9257-8fe499db0ab5', 'b3366de1-d477-4dfa-aac6-88459b64b506'),
  },
  {
    key: 'chiayi-assistive-device',
    title: '嘉義市輔具評估單位',
    provider: '嘉義市政府',
    pageUrl: page(152176),
    category: 'ASSISTIVE_DEVICE',
    city: '嘉義市',
    url: chiayi('9ac736b8-ee82-4c69-9ecd-f846bd987abe', 'd4066fde-082e-44e4-9b0a-90032ce81bab'),
  },
];
