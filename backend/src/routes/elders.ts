import type { FamilyMember } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { requireElder, visibleElder, visibleRecord } from '../lib/access.js';
import { notFound } from '../lib/errors.js';
import { PROFILE_FIELDS, profileOf } from '../lib/changes.js';
import { healthReference, isUrgent } from '../lib/healthReference.js';
import { prisma } from '../lib/prisma.js';
import { date, handledBody, id, optionalText, pastTimestamp, text } from '../lib/schemas.js';
import { dateOnly, DAY_MS, dayRange, todayInTaipei } from '../lib/time.js';
import { allowRoles, familyOnly } from '../middleware/auth.js';
import { careElder, careElderDetail } from '../services/caregiver.js';
import { changesForHandover } from '../services/changes.js';
import { courseInclude, doseInclude, respitesIn, toDoses, toMedication, toRevisions } from '../services/doses.js';
import { healthInclude, toAlertRule, toHealth } from '../services/health.js';

export const eldersRouter = Router({ mergeParams: true });

const CITIES = [
  ...['臺北市', '新北市', '基隆市', '桃園市', '新竹市', '新竹縣', '苗栗縣', '臺中市', '彰化縣', '南投縣', '雲林縣'],
  ...['嘉義市', '嘉義縣', '臺南市', '高雄市', '屏東縣', '宜蘭縣', '花蓮縣', '臺東縣', '澎湖縣', '金門縣', '連江縣'],
] as const;

const elderBody = z.object({
  name: text(50),
  birthDate: date.refine((d) => d <= todayInTaipei(), '生日不能晚於今天').transform(dateOnly),
  city: z.union([z.enum(CITIES), z.literal('').transform(() => null)]).nullish(),
  chronicConditions: optionalText(500),
  allergies: optionalText(500),
  emergencyContactName: optionalText(50),
  emergencyContactPhone: optionalText(30),
  notes: optionalText(1000),
});

eldersRouter.get('/elders', async (req, res) => {
  const isCaregiver = req.member.role === 'CAREGIVER';
  res.json(
    await prisma.elder.findMany({
      where: visibleElder(req.member),
      ...(isCaregiver && { select: careElder }),
      orderBy: { createdAt: 'asc' },
    }),
  );
});

eldersRouter.post('/elders', allowRoles('PRIMARY'), async (req, res) => {
  const data = elderBody.parse(req.body);
  res.status(201).json(await prisma.elder.create({ data: { ...data, familyId: req.member.familyId } }));
});

eldersRouter.get('/elders/:id', async (req, res) => {
  const elder = await requireElder(req.member, req.params.id as string);
  if (req.member.role === 'CAREGIVER') {
    res.json(await careElderDetail(elder.id));
    return;
  }
  const today = dayRange(todayInTaipei());
  const [medications, health, upcoming, rules] = await Promise.all([
    prisma.medication.findMany({
      where: { elderId: elder.id },
      include: courseInclude,
      orderBy: [{ createdAt: 'asc' }, { name: 'asc' }],
    }),
    prisma.healthRecord.findMany({
      where: { elderId: elder.id },
      include: healthInclude,
      orderBy: [{ measuredAt: 'desc' }, { createdAt: 'desc' }],
      take: 1000, // 供趨勢圖使用，每天記錄 5 項約可看半年
    }),
    // 從今天零點算起：看診時預約時間通常已過，仍要看得到想問的問題
    prisma.appointment.findMany({
      where: { elderId: elder.id, type: 'CLINIC_VISIT', startsAt: { gte: today.gte } },
      orderBy: { startsAt: 'asc' },
      take: 10,
    }),
    prisma.healthAlertRule.findMany({ where: { elderId: elder.id } }),
  ]);
  const visitsToday = upcoming.filter((v) => v.startsAt < today.lt);
  res.json({
    ...elder,
    medications: medications.map((m) => ({ ...toMedication(m), revisions: toRevisions(m.revisions) })),
    health: health.map(toHealth),
    healthReference,
    alertRules: rules.map((r) => ({ type: r.type, orderedBy: r.orderedBy, updatedAt: r.updatedAt, ...toAlertRule(r) })),
    visits: visitsToday.length ? visitsToday : upcoming.slice(0, 1), // 今天的回診；今天沒有就給下一次
  });
});

/** 服藥紀錄：已登記的，以及過了時間沒有登記的，最近的在前 */
eldersRouter.get('/elders/:id/doses', familyOnly, async (req, res) => {
  const elder = await requireElder(req.member, req.params.id as string);
  const { days } = z.object({ days: z.coerce.number().int().min(1).max(90).default(14) }).parse(req.query);
  const now = new Date();
  const to = todayInTaipei();
  const from = new Date(dateOnly(to).getTime() - (days - 1) * DAY_MS).toISOString().slice(0, 10);
  const range = dayRange(from, to);
  const [medications, respites] = await Promise.all([
    prisma.medication.findMany({ where: { elderId: elder.id }, include: doseInclude(range) }),
    respitesIn({ id: elder.id }, range),
  ]);
  const items = medications
    .flatMap((m) => toDoses(m, respites, from, to))
    .filter((d) => d.record || d.status === 'MISSED' || (d.status === 'RESPITE' && d.scheduledFor <= now))
    .sort((a, b) => b.scheduledFor.getTime() - a.scheduledFor.getTime() || a.name.localeCompare(b.name));
  res.json({ from, to, items });
});

/** 上次到現在的變化，給交接單使用 */
eldersRouter.get('/elders/:id/changes', familyOnly, async (req, res) => {
  const elder = await requireElder(req.member, req.params.id as string);
  const { since } = z
    .object({ since: date.refine((d) => d <= todayInTaipei(), '日期不能晚於今天').optional() })
    .parse(req.query);
  res.json(await changesForHandover(elder.id, since));
});

eldersRouter.put('/elders/:id', allowRoles('PRIMARY'), async (req, res) => {
  const elder = await requireElder(req.member, req.params.id as string);
  const data = elderBody.parse(req.body);
  const [before, after] = [profileOf(elder), profileOf({ ...elder, ...data })];
  const isSame = PROFILE_FIELDS.every((k) => before[k] === after[k]);
  const update = prisma.elder.update({ where: { id: elder.id }, data });
  if (isSame) {
    res.json(await update);
    return;
  }
  // 保留原內容，接手的人才看得到改了什麼
  const [, updated] = await prisma.$transaction([
    prisma.recordRevision.create({
      data: {
        familyId: elder.familyId,
        elderId: elder.id,
        before,
        effectiveFrom: new Date(),
        changedById: req.member.id,
      },
    }),
    update,
  ]);
  res.json(updated);
});

// 封存而非刪除，保留歷史紀錄
eldersRouter.delete('/elders/:id', allowRoles('PRIMARY'), async (req, res) => {
  const elder = await requireElder(req.member, req.params.id as string);
  await prisma.elder.update({ where: { id: elder.id }, data: { archivedAt: new Date() } });
  res.status(204).end();
});

// 只擋明顯打錯的數值，不判斷健康與否
const healthRange = {
  BLOOD_PRESSURE: [40, 300],
  BLOOD_SUGAR: [10, 1000],
  HEART_RATE: [20, 300],
  TEMPERATURE: [30, 45],
  WEIGHT: [10, 300],
  BLOOD_OXYGEN: [50, 100],
} as const;

const reading = z.object({
  value: z.number({ error: '請輸入數值' }),
  secondaryValue: z.number().nullish(),
  measuredAt: pastTimestamp,
});
type HealthType = keyof typeof healthRange;

function checkReading(type: HealthType, b: z.infer<typeof reading>, ctx: z.RefinementCtx) {
  const [min, max] = healthRange[type];
  if (b.value < min || b.value > max) {
    ctx.addIssue({ code: 'custom', path: ['value'], message: `數值應在 ${min} 到 ${max} 之間` });
  }
  if (type === 'BLOOD_PRESSURE') {
    if (b.secondaryValue == null || b.secondaryValue < 20 || b.secondaryValue >= b.value) {
      ctx.addIssue({ code: 'custom', path: ['secondaryValue'], message: '舒張壓必須小於收縮壓' });
    }
  } else if (b.secondaryValue != null) {
    ctx.addIssue({ code: 'custom', path: ['secondaryValue'], message: '只有血壓需要第二個數值' });
  }
}

const healthBody = z
  .object({
    elderId: id,
    type: z.enum(['BLOOD_PRESSURE', 'BLOOD_SUGAR', 'HEART_RATE', 'TEMPERATURE', 'WEIGHT', 'BLOOD_OXYGEN']),
    ...reading.shape,
  })
  .superRefine((b, ctx) => checkReading(b.type, b, ctx));

async function judgeUrgent(elderId: string, type: HealthType, b: z.infer<typeof reading>) {
  if (type === 'WEIGHT') return false;
  const rule = await prisma.healthAlertRule.findUnique({ where: { elderId_type: { elderId, type } } });
  return isUrgent(rule && toAlertRule(rule), b.value, b.secondaryValue ?? null);
}

eldersRouter.post('/health-records', async (req, res) => {
  const body = healthBody.parse(req.body);
  await requireElder(req.member, body.elderId);
  const urgent = await judgeUrgent(body.elderId, body.type, body);
  const record = await prisma.healthRecord.create({
    data: { ...body, isUrgent: urgent, familyId: req.member.familyId, createdById: req.member.id },
    include: healthInclude,
  });
  res.status(201).json(toHealth(record));
});

/** 主要照顧者可改全部，其他人只能改自己記錄的 */
const ownHealth = (member: FamilyMember, recordId: string) => ({
  id: recordId,
  ...visibleRecord(member),
  ...(member.role !== 'PRIMARY' && { createdById: member.id }),
});

/** 更正數值，保留原內容。項目選錯時請刪除後重新新增 */
eldersRouter.put('/health-records/:id', async (req, res) => {
  const record = await prisma.healthRecord.findFirst({ where: ownHealth(req.member, req.params.id as string) });
  if (!record) throw notFound();
  const body = reading.superRefine((b, ctx) => checkReading(record.type, b, ctx)).parse(req.body);
  const before = {
    value: record.value.toNumber(),
    secondaryValue: record.secondaryValue?.toNumber() ?? null,
    measuredAt: record.measuredAt.toISOString(),
  };
  const isSame =
    before.value === body.value &&
    before.secondaryValue === (body.secondaryValue ?? null) &&
    record.measuredAt.getTime() === body.measuredAt.getTime();
  if (!isSame) {
    const urgent = await judgeUrgent(record.elderId, record.type, body);
    await prisma.$transaction([
      prisma.recordRevision.create({
        data: {
          familyId: record.familyId,
          elderId: record.elderId,
          healthRecordId: record.id,
          before,
          effectiveFrom: new Date(),
          changedById: req.member.id,
        },
      }),
      prisma.healthRecord.update({
        where: { id: record.id },
        // 更正後才達到標準的，要重新提醒家屬
        data: {
          ...body,
          isUrgent: urgent,
          ...(urgent !== record.isUrgent && { handledAt: null, handledById: null, handledNote: null }),
        },
      }),
    ]);
  }
  res.status(204).end();
});

eldersRouter.delete('/health-records/:id', async (req, res) => {
  const { count } = await prisma.healthRecord.deleteMany({
    where: ownHealth(req.member, req.params.id as string),
  });
  if (count === 0) throw notFound();
  res.status(204).end();
});

/** 家屬確認已處理後，才從「今天」移除 */
eldersRouter.post('/health-records/:id/handled', familyOnly, async (req, res) => {
  const { note } = handledBody.parse(req.body ?? {});
  const { count } = await prisma.healthRecord.updateMany({
    where: { id: req.params.id as string, isUrgent: true, handledAt: null, ...visibleRecord(req.member) },
    data: { handledAt: new Date(), handledById: req.member.id, handledNote: note },
  });
  if (count === 0) throw notFound();
  res.status(204).end();
});

// ───── 「需立即處理」的標準 ─────

const ruleType = z.enum(['BLOOD_PRESSURE', 'BLOOD_SUGAR', 'HEART_RATE', 'TEMPERATURE', 'BLOOD_OXYGEN']);
const bound = z
  .number({ error: '請輸入數值' })
  .nullish()
  .transform((v) => v ?? null);

function parseRule(type: z.infer<typeof ruleType>, input: unknown) {
  const [min, max] = healthRange[type];
  return z
    .object({ low: bound, high: bound, secondaryLow: bound, secondaryHigh: bound, orderedBy: text(50) })
    .superRefine((b, ctx) => {
      const fail = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
      const pairs = [
        ['low', 'high', min],
        ['secondaryLow', 'secondaryHigh', 20],
      ] as const;
      for (const [low, high, floor] of pairs) {
        for (const key of [low, high]) {
          const value = b[key];
          if (value !== null && (value < floor || value > max)) fail(key, `數值應在 ${floor} 到 ${max} 之間`);
        }
        if (b[low] !== null && b[high] !== null && b[low] >= b[high]) fail(high, '必須大於偏低的標準');
      }
      if (type !== 'BLOOD_PRESSURE' && (b.secondaryLow ?? b.secondaryHigh) !== null)
        fail('secondaryLow', '只有血壓需要第二個數值');
      if ([b.low, b.high, b.secondaryLow, b.secondaryHigh].every((v) => v === null)) fail('high', '請至少填寫一個數值');
    })
    .parse(input);
}

eldersRouter.put('/elders/:id/alert-rules/:type', allowRoles('PRIMARY'), async (req, res) => {
  const elder = await requireElder(req.member, req.params.id as string);
  const type = ruleType.parse(req.params.type);
  const data = { ...parseRule(type, req.body), updatedById: req.member.id };
  await prisma.healthAlertRule.upsert({
    where: { elderId_type: { elderId: elder.id, type } },
    create: { ...data, type, elderId: elder.id, familyId: elder.familyId },
    update: data,
  });
  res.status(204).end();
});

eldersRouter.delete('/elders/:id/alert-rules/:type', allowRoles('PRIMARY'), async (req, res) => {
  const elder = await requireElder(req.member, req.params.id as string);
  await prisma.healthAlertRule.deleteMany({ where: { elderId: elder.id, type: ruleType.parse(req.params.type) } });
  res.status(204).end();
});
