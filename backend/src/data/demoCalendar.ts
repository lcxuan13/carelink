import { DAY_MS } from '../lib/time.js';

// 示範家庭的每週安排。內容依星期與第幾週輪替，打開行事曆時整個月都有東西可看

interface Base {
  elder: 'grandma' | 'grandpa';
  time: string;
  title: string;
}
interface DemoTask extends Base {
  who: 'primary' | 'member' | 'caregiver';
}
interface DemoVisit extends Base {
  type: 'CLINIC_VISIT' | 'HOME_VISIT' | 'TRANSPORT' | 'OTHER';
  location?: string;
  /** 只有過去的回診會填 */
  visitSummary?: string;
}
type Plan = DemoTask | DemoVisit;

const task = (elder: Base['elder'], who: DemoTask['who'], time: string, ...titles: string[]) =>
  titles.map((title): Plan => ({ elder, who, time, title }));
const visit = (
  elder: Base['elder'],
  type: DemoVisit['type'],
  time: string,
  location: string | undefined,
  ...titles: string[]
) => titles.map((title): Plan => ({ elder, type, time, location, title }));

/** demo.ts 裡居服員寫過日誌的日子，那天一定有到班 */
const SHIFTS: Record<number, Plan> = {
  [-1]: { elder: 'grandma', type: 'OTHER', time: '14:00', title: '居服員到班', location: '家中，蘇美玲' },
  [-3]: { elder: 'grandma', type: 'OTHER', time: '09:00', title: '居服員到班', location: '家中，蘇美玲' },
  [-4]: { elder: 'grandpa', type: 'OTHER', time: '15:00', title: '居服員到班', location: '家中，蘇美玲' },
};

/** 星期日到星期六，每一列依第幾週輪替 */
const WEEKLY: Plan[][][] = [
  [
    visit('grandma', 'OTHER', '10:30', undefined, '全家一起吃午餐', '姑姑來訪', '全家去公園', '和孫子視訊'),
    task('grandpa', 'primary', '20:00', '整理下週的藥盒'),
  ],
  [
    visit('grandma', 'OTHER', '09:00', '家中，蘇美玲', '居服員到班'),
    visit('grandpa', 'OTHER', '14:30', '沐安復健診所', '復健治療'),
    task('grandma', 'primary', '19:00', '領慢性處方箋的藥', '預約下次回診', '確認日照中心出席日', '整理就醫收據'),
  ],
  [
    visit('grandma', 'TRANSPORT', '08:30', '晴禾日照中心', '日照中心接送'),
    task('grandpa', 'member', '18:30', '採買水果和牛奶', '清洗助行器腳墊', '補充血糖試紙', '檢查浴室止滑墊'),
  ],
  [
    visit('grandpa', 'OTHER', '09:00', '家中，蘇美玲', '居服員到班'),
    task('grandma', 'primary', '19:30', '陪媽媽看老照片', '更換床單', '修剪指甲', '整理換季衣物'),
  ],
  [
    visit('grandma', 'TRANSPORT', '08:30', '晴禾日照中心', '日照中心接送'),
    visit('grandpa', 'HOME_VISIT', '14:00', '家中', '居家護理師到府', '營養師到府', '居家護理師到府', '物理治療師到府'),
  ],
  [
    visit('grandma', 'OTHER', '09:00', '家中，蘇美玲', '居服員到班'),
    visit('grandpa', 'OTHER', '14:30', '沐安復健診所', '復健治療'),
    task('grandpa', 'member', '19:00', '採買週末食材', '量體重並登記', '採買營養品', '幫輪椅打氣'),
  ],
  [
    visit('grandpa', 'OTHER', '10:00', '家中', '柏宇輪班照顧', '淑芬輪班照顧'),
    task('grandma', 'member', '16:00', '陪同去菜市場', '陪同剪頭髮', '一起做餅乾', '陪同去圖書館'),
  ],
];

/** 每個月固定日期的回診 */
const MONTHLY: Record<number, Plan> = {
  8: {
    elder: 'grandpa',
    type: 'CLINIC_VISIT',
    time: '11:00',
    title: '新陳代謝科回診',
    location: '禾青醫院',
    visitSummary: '帶血糖紀錄給醫師看過，下個月再回診。',
  },
  13: {
    elder: 'grandma',
    type: 'CLINIC_VISIT',
    time: '15:00',
    title: '神經內科回診',
    location: '禾青醫院',
    visitSummary: '家屬說明最近的睡眠情形，三個月後再回診。',
  },
  19: { elder: 'grandpa', type: 'CLINIC_VISIT', time: '11:00', title: '眼科檢查', location: '澄禾眼科診所' },
  24: { elder: 'grandma', type: 'CLINIC_VISIT', time: '17:00', title: '牙科洗牙', location: '禾悅牙醫診所' },
};

/**
 * 從 today 那個月的 1 日到下個月底。offset 是和今天相差的天數。
 * 今天的安排另外寫在 demo.ts；王金水喘息期間由機構照顧，不排其他事。
 */
export function monthPlans(today: string, respite: { from: number; to: number }) {
  const start = Date.parse(today);
  const [year, month] = today.split('-').map(Number) as [number, number];
  const first = Date.UTC(year, month - 1, 1);
  const end = Date.UTC(year, month + 1, 1);
  const plans: (Plan & { offset: number })[] = [];
  for (let at = first; at < end; at += DAY_MS) {
    const offset = Math.round((at - start) / DAY_MS);
    if (offset === 0) continue;
    const date = new Date(at);
    const week = Math.floor((date.getUTCDate() - 1) / 7);
    const monthly = MONTHLY[date.getUTCDate()];
    const daily = WEEKLY[date.getUTCDay()]!.map((choices) => choices[week % choices.length]!);
    const shift = SHIFTS[offset];
    const hasShift = shift && daily.some((p) => p.elder === shift.elder && p.title === shift.title);
    for (const plan of [...daily, ...(monthly ? [monthly] : []), ...(shift && !hasShift ? [shift] : [])]) {
      const isAway = plan.elder === 'grandpa' && offset >= respite.from && offset <= respite.to;
      // demo.ts 排了明天的回診、後天的日照中心，陳秀月這兩天早上不再排別的
      const isBusy = plan.elder === 'grandma' && (offset === 1 || offset === 2) && plan.time < '12:00';
      if (!isAway && !isBusy) plans.push({ ...plan, offset });
    }
  }
  return plans;
}
