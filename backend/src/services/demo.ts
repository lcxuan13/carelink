import { monthPlans } from '../data/demoCalendar.js';
import { profileOf } from '../lib/changes.js';
import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { dateOnly, DAY_MS, taipeiTime, todayInTaipei } from '../lib/time.js';

/** 線上展示版：開放一鍵體驗，並關閉註冊，避免有人填入真實的個人資料 */
export const isDemoSite = () => process.env.DEMO_MODE === '1';

const DEMO_MS = DAY_MS;
export const demoNames = { primary: '王淑芬', member: '王柏宇', caregiver: '蘇美玲' };
type DemoRole = keyof typeof demoNames;

/** 為一位訪客建立獨立的示範家庭，訪客之間不會互相影響 */
export async function createDemoVisitor(role: DemoRole) {
  const demoExpiresAt = new Date(Date.now() + DEMO_MS);
  return prisma.$transaction(
    async (tx) => {
      const add = (key: DemoRole) =>
        tx.user.create({
          // 不是有效的 bcrypt 雜湊，因此無法用密碼登入，也無法更換密碼
          data: {
            email: `${randomUUID()}@demo.invalid`,
            displayName: demoNames[key],
            passwordHash: '-',
            demoExpiresAt,
          },
        });
      const users = { primary: await add('primary'), member: await add('member'), caregiver: await add('caregiver') };
      await createDemoFamily(tx, {
        primary: users.primary.id,
        member: users.member.id,
        caregiver: users.caregiver.id,
      });
      return users[role];
    },
    { timeout: 30_000, maxWait: 10_000 },
  );
}

/** 刪除家庭與所有照護資料。成員被紀錄參照，必須先刪長輩與邀請，最後才刪家庭 */
export async function deleteFamilies(where: Prisma.FamilyWhereInput) {
  const families = await prisma.family.findMany({ where, select: { id: true } });
  const familyId = { in: families.map((f) => f.id) };
  await prisma.$transaction([
    prisma.elder.deleteMany({ where: { familyId } }),
    prisma.familyInvitation.deleteMany({ where: { familyId } }),
    prisma.family.deleteMany({ where: { id: familyId } }),
  ]);
}

export async function removeExpiredDemos() {
  const expired = { demoExpiresAt: { lte: new Date() } };
  await deleteFamilies({ members: { some: { role: 'PRIMARY', user: expired } } });
  await prisma.user.deleteMany({ where: { ...expired, memberships: { none: {} } } });
}

export function scheduleDemoCleanup() {
  const run = () => removeExpiredDemos().catch((err) => console.error('清除示範資料失敗', err?.name));
  void run();
  return setInterval(run, 60 * 60 * 1000);
}

/** 虛構的示範家庭。日期都以今天為準，任何時候打開都有內容 */
export async function createDemoFamily(db: Prisma.TransactionClient, userIds: Record<DemoRole, string>) {
  const day = (offset: number) =>
    new Date(dateOnly(todayInTaipei()).getTime() + offset * DAY_MS).toISOString().slice(0, 10);
  const at = (offset: number, time: string) => taipeiTime(day(offset), time);

  const family = await db.family.create({ data: { name: '王家' } });
  const familyId = family.id;
  const addMember = (userId: string, role: 'PRIMARY' | 'MEMBER' | 'CAREGIVER', relationship: string) =>
    db.familyMember.create({ data: { familyId, userId, role, relationship } });
  const primary = await addMember(userIds.primary, 'PRIMARY', '女兒');
  const member = await addMember(userIds.member, 'MEMBER', '孫子');
  const caregiver = await addMember(userIds.caregiver, 'CAREGIVER', '居服員');

  const grandma = await db.elder.create({
    data: {
      familyId,
      name: '陳秀月',
      birthDate: dateOnly('1941-03-12'),
      city: '臺北市',
      chronicConditions: '高血壓、高血脂、糖尿病、輕度失智',
      allergies: '盤尼西林',
      emergencyContactName: '王淑芬',
      emergencyContactPhone: '0900-000-001',
      notes: '右耳聽力較差，說話請靠左側。',
    },
  });
  const grandpa = await db.elder.create({
    data: {
      familyId,
      name: '王金水',
      birthDate: dateOnly('1938-09-02'),
      city: '新北市',
      chronicConditions: '糖尿病、行動不便',
      emergencyContactName: '王淑芬',
      emergencyContactPhone: '0900-000-001',
      notes: '使用助行器，起身時需有人在旁。',
    },
  });
  await db.elderAccess.createMany({
    data: [grandma, grandpa].map((e) => ({ familyId, memberId: caregiver.id, elderId: e.id })),
  });

  const addMedication = (elderId: string, name: string, instructions: string, times: string[]) =>
    db.medication.create({
      data: {
        familyId,
        elderId,
        name,
        dosage: '1 顆',
        instructions,
        startDate: dateOnly(day(-30)),
        firstDoseAt: at(-30, '00:00'),
        createdAt: at(-30, '00:00'),
        schedules: { create: times.map((timeOfDay) => ({ timeOfDay })) },
      },
      include: { schedules: true },
    });
  // 展示用的假設處方，藥名與用法參考國內仿單，不是用藥建議。
  // 兩位都超過 80 歲，仿單不建議這個年紀開始用 metformin，所以降血糖藥選別種
  const medications = [
    await addMedication(grandma.id, '脈優 5 mg（Amlodipine）', '早餐後', ['08:00']),
    await addMedication(grandma.id, '糖漸平 5 mg（Linagliptin）', '早餐後', ['08:00']),
    await addMedication(grandma.id, '立普妥 10 mg（Atorvastatin）', '睡前', ['21:00']),
    await addMedication(grandpa.id, '醣祿 50 mg（Acarbose）', '和第一口飯一起', ['08:00', '12:00', '18:00']),
  ];
  // 過去 13 天的服藥紀錄，刻意留幾次沒有登記
  const forgotten = new Set(['2-3', '2-8', '3-5']);
  await db.medicationLog.createMany({
    data: medications.flatMap((m, i) =>
      Array.from({ length: 13 }, (_, n) => n + 1).flatMap((ago) =>
        m.schedules
          .filter((_s, k) => !(k === 0 && forgotten.has(`${i}-${ago}`)))
          .map((s) => ({
            familyId,
            medicationId: m.id,
            recordedById: ago % 3 === 0 ? member.id : primary.id,
            scheduledFor: at(-ago, s.timeOfDay),
            takenAt: new Date(at(-ago, s.timeOfDay).getTime() + 10 * 60_000),
            recordedAt: new Date(at(-ago, s.timeOfDay).getTime() + 12 * 60_000),
          })),
      ),
    ),
  });

  // 居服員昨天離開之後的修改，讓「上次到現在的變化」有內容可看
  const revise = (elderId: string, changedAt: Date, before: object, medicationId?: string) => ({
    familyId,
    elderId,
    medicationId,
    before,
    effectiveFrom: changedAt,
    changedAt,
    changedById: primary.id,
  });
  await db.recordRevision.createMany({
    data: [
      revise(grandma.id, at(-1, '19:30'), { ...profileOf(grandma), notes: '右耳聽力較差。' }),
      revise(
        grandma.id,
        at(-1, '20:00'),
        { name: '立普妥 10 mg（Atorvastatin）', dosage: '1 顆', instructions: '晚餐後', times: ['21:00'] },
        medications[2]!.id,
      ),
      revise(grandpa.id, at(-3, '20:00'), { ...profileOf(grandpa), notes: '使用助行器。' }),
    ],
  });

  await db.healthRecord.createMany({
    data: [
      [-12, 138, 84],
      [-9, 134, 82],
      [-6, 131, 80],
      [-3, 135, 81],
      [-1, 128, 76],
    ].map(([offset, value, secondaryValue]) => ({
      familyId,
      elderId: grandma.id,
      createdById: primary.id,
      type: 'BLOOD_PRESSURE' as const,
      value: value!,
      secondaryValue: secondaryValue!,
      measuredAt: at(offset!, '09:00'),
    })),
  });
  const measure = (
    elderId: string,
    type: 'BLOOD_SUGAR' | 'BLOOD_OXYGEN' | 'BLOOD_PRESSURE',
    offset: number,
    value: number,
    secondaryValue?: number,
  ) => ({
    familyId,
    elderId,
    createdById: member.id,
    type,
    value,
    secondaryValue,
    measuredAt: at(offset, '07:30'),
  });
  await db.healthRecord.createMany({
    data: [
      ...[132, 141, 128, 156, 149, 192, 138, 126].map((v, i) => measure(grandpa.id, 'BLOOD_SUGAR', i * 2 - 15, v)),
      ...[97, 96, 97, 95, 93, 96].map((v, i) => measure(grandpa.id, 'BLOOD_OXYGEN', i * 2 - 11, v)),
      ...[142, 136, 151, 133].map((v, i) => measure(grandma.id, 'BLOOD_SUGAR', i * 3 - 11, v)),
      measure(grandma.id, 'BLOOD_PRESSURE', -5, 148, 88),
      measure(grandma.id, 'BLOOD_OXYGEN', -2, 97),
    ],
  });

  const log = (
    elderId: string,
    createdById: string,
    type: 'MEAL' | 'HANDOVER' | 'CONDITION' | 'ACTIVITY',
    occurredAt: Date,
    content: string,
  ) => ({
    familyId,
    elderId,
    createdById,
    type,
    occurredAt,
    content,
    createdAt: occurredAt,
  });
  await db.careLog.createMany({
    data: [
      log(grandma.id, primary.id, 'MEAL', at(-1, '08:20'), '早餐吃了一碗粥和半顆蛋，胃口正常。'),
      log(grandma.id, caregiver.id, 'HANDOVER', at(-1, '16:40'), '日照中心說下午有參加唱歌活動，午睡約 40 分鐘。'),
      log(grandpa.id, member.id, 'CONDITION', at(-1, '19:10'), '走路時說左膝不太舒服，已記下回診時詢問。'),
      log(grandma.id, primary.id, 'CONDITION', at(-1, '21:30'), '睡前說腰有點痠，明天散步不要走太遠。'),
      log(grandma.id, primary.id, 'CONDITION', at(-2, '07:00'), '夜裡醒來兩次，早上精神較差。'),
      log(grandma.id, caregiver.id, 'ACTIVITY', at(-3, '10:00'), '在公園散步 20 分鐘。'),
      log(grandpa.id, caregiver.id, 'HANDOVER', at(-4, '16:20'), '午餐吃了八分滿，下午扶助行器在客廳走了兩趟。'),
    ],
  });

  const pads = await db.careSupply.create({
    data: {
      familyId,
      elderId: grandpa.id,
      name: '看護墊',
      specification: '60×90 cm',
      unit: '片',
      quantity: 6,
      reorderThreshold: 10,
    },
  });
  await db.careSupply.createMany({
    data: [
      {
        familyId,
        elderId: grandpa.id,
        name: '血糖試紙',
        specification: '50 片裝',
        unit: '片',
        quantity: 32,
        reorderThreshold: 15,
      },
      {
        familyId,
        elderId: grandma.id,
        name: '營養品',
        specification: '237 ml',
        unit: '罐',
        quantity: 14,
        reorderThreshold: 8,
      },
    ],
  });

  const task = (elderId: string, assigneeId: string, dueAt: Date, title: string) => ({
    familyId,
    elderId,
    createdById: primary.id,
    assigneeId,
    dueAt,
    title,
  });
  await db.careTask.createMany({
    data: [
      task(grandma.id, primary.id, at(0, '10:00'), '確認回診要帶的健保卡和藥單'),
      task(grandma.id, caregiver.id, at(0, '15:30'), '陪同散步'),
      { ...task(grandpa.id, member.id, at(0, '17:00'), '採買看護墊'), supplyId: pads.id },
      task(grandpa.id, caregiver.id, at(0, '16:30'), '協助洗澡'),
      task(grandpa.id, member.id, at(3, '10:00'), '預約輔具檢查'),
    ],
  });
  const respite = { from: 5, to: 7 };

  // 用真實的機構當例子，地點會註明是示範
  const place = await db.careResource.findFirst({
    where: { isActive: true, category: 'RESPITE', city: '新北市', serviceItem: { startsWith: '住宿：護理之家' } },
    orderBy: [{ district: 'asc' }, { name: 'asc' }],
  });
  await db.appointment.createMany({
    data: [
      {
        familyId,
        elderId: grandpa.id,
        createdById: primary.id,
        type: 'HOME_VISIT',
        title: '居家護理師到府',
        location: '家中',
        startsAt: at(0, '14:00'),
      },
      {
        familyId,
        elderId: grandma.id,
        createdById: primary.id,
        type: 'OTHER',
        title: '居服員到班',
        location: '家中，蘇美玲',
        startsAt: at(0, '15:00'),
      },
      {
        familyId,
        elderId: grandma.id,
        createdById: primary.id,
        type: 'CLINIC_VISIT',
        title: '家庭醫師回診',
        location: '示範診所',
        startsAt: at(1, '09:30'),
        questionsToAsk: '最近夜裡常醒來，需要調整作息嗎？',
      },
      {
        familyId,
        elderId: grandma.id,
        createdById: primary.id,
        type: 'TRANSPORT',
        title: '日照中心接送',
        location: '示範日照中心',
        startsAt: at(2, '08:30'),
      },
      {
        familyId,
        elderId: grandpa.id,
        createdById: primary.id,
        type: 'RESPITE',
        title: '住宿式喘息',
        location: place ? `${place.name.slice(0, 80)}（示範，未實際預約）` : '示範喘息機構',
        resourceId: place?.id,
        startsAt: at(respite.from, '10:00'),
        endsAt: at(respite.to, '16:00'),
      },
    ],
  });

  // 其他日子的安排，從這個月 1 日排到下個月底。過去的任務都已完成，才不會出現在「之前未完成」
  const plans = monthPlans(todayInTaipei(), respite);
  const elderIds = { grandma: grandma.id, grandpa: grandpa.id };
  const memberIds = { primary: primary.id, member: member.id, caregiver: caregiver.id };
  await db.careTask.createMany({
    data: plans.flatMap((p) => {
      if (!('who' in p)) return [];
      const dueAt = at(p.offset, p.time);
      const done = p.offset < 0 && { status: 'DONE' as const, completedAt: dueAt };
      return { ...task(elderIds[p.elder], memberIds[p.who], dueAt, p.title), ...done };
    }),
  });
  await db.appointment.createMany({
    data: plans.flatMap((p) => {
      if ('who' in p) return [];
      const { type, title, location, visitSummary } = p;
      return {
        familyId,
        elderId: elderIds[p.elder],
        createdById: primary.id,
        type,
        title,
        location,
        startsAt: at(p.offset, p.time),
        visitSummary: p.offset < 0 ? visitSummary : undefined,
      };
    }),
  });
}
