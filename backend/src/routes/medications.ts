import { type Elder, type FamilyMember, Prisma } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { requireElder, visibleRecord } from '../lib/access.js';
import { matchAllergies } from '../lib/allergy.js';
import { DOSE_RESULTS, EARLY_MINUTES, firstDose, isEarly, isScheduled } from '../lib/doses.js';
import { badRequest, conflict, forbidden, needsConfirm, notFound } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { date, id, optionalText, pastTimestamp, text, time } from '../lib/schemas.js';
import { dateOnly, DAY_MS, taipeiTime, todayInTaipei } from '../lib/time.js';
import { allowRoles } from '../middleware/auth.js';
import { courseInclude } from '../services/doses.js';

export const medicationsRouter = Router({ mergeParams: true });

const regimen = z.object({
  name: text(100),
  dosage: text(50),
  instructions: optionalText(200),
  times: z
    .array(time)
    .min(1, '請至少填寫一個時間')
    .max(8)
    .transform((t) => [...new Set(t)].sort()),
  confirmAllergy: z.boolean().default(false),
});

function checkAllergy(elder: Elder, name: string, isConfirmed: boolean) {
  const matched = matchAllergies(elder.allergies, name);
  if (matched.length > 0 && !isConfirmed) {
    throw needsConfirm('CONFIRM_ALLERGY', `${elder.name}的過敏資料有「${matched.join('、')}」，和這個藥名相符。`);
  }
}

medicationsRouter.post('/medications', allowRoles('PRIMARY'), async (req, res) => {
  const { firstTime, confirmAllergy, startDate, times, ...body } = regimen
    .extend({
      elderId: id,
      startDate: date,
      firstTime: time.nullish(), // 今天從哪一次開始；不填就從下一次開始
    })
    .refine((b) => !b.firstTime || b.times.includes(b.firstTime), {
      path: ['firstTime'],
      message: '請選擇其中一個服藥時間',
    })
    .parse(req.body);
  const elder = await requireElder(req.member, body.elderId);
  checkAllergy(elder, body.name, confirmAllergy);
  const medication = await prisma.medication.create({
    data: {
      ...body,
      familyId: req.member.familyId,
      startDate: dateOnly(startDate),
      firstDoseAt: firstDose(startDate, times, firstTime),
      schedules: { create: times.map((timeOfDay) => ({ timeOfDay })) },
    },
  });
  res.status(201).json(medication);
});

/** 修改藥品。只影響生效之後的劑次，過去的服藥紀錄保留當時的內容 */
medicationsRouter.put('/medications/:id', allowRoles('PRIMARY'), async (req, res) => {
  const medication = await findMedication(req.member, req.params.id as string);
  if (medication.endDate) throw badRequest('藥品已停用，請先恢復再修改。');
  const { confirmAllergy, startsTomorrow, times, ...body } = regimen
    .extend({ startsTomorrow: z.boolean().default(false) })
    .parse(req.body);
  const elder = await requireElder(req.member, medication.elderId);
  const before = regimenOf(medication);
  if (body.name !== before.name) checkAllergy(elder, body.name, confirmAllergy);
  const after = { ...body, instructions: body.instructions ?? null, times };
  const isSame = (Object.keys(before) as (keyof typeof before)[]).every(
    (k) => String(before[k] ?? '') === String(after[k] ?? ''),
  );
  if (!isSame) {
    const effectiveFrom = startsTomorrow
      ? new Date(taipeiTime(todayInTaipei(), '00:00').getTime() + DAY_MS)
      : new Date();
    await prisma.$transaction([
      // 還沒生效的修改由這一次取代
      prisma.recordRevision.updateMany({
        where: { medicationId: medication.id, effectiveFrom: { gt: effectiveFrom } },
        data: { effectiveFrom },
      }),
      prisma.recordRevision.create({ data: { ...revisionOf(req.member, medication), before, effectiveFrom } }),
      prisma.medicationSchedule.deleteMany({ where: { medicationId: medication.id } }),
      prisma.medication.update({
        where: { id: medication.id },
        data: { ...body, schedules: { create: times.map((timeOfDay) => ({ timeOfDay })) } },
      }),
    ]);
  }
  res.status(204).end();
});

/** 恢復已停用的藥品。停用期間不補列為沒有登記；今天才停用的視為按錯，當作沒有停用過 */
medicationsRouter.post('/medications/:id/resume', allowRoles('PRIMARY'), async (req, res) => {
  const medication = await findMedication(req.member, req.params.id as string);
  if (!medication.endDate) throw badRequest('這個藥品沒有停用。');
  const elder = await requireElder(req.member, medication.elderId);
  const { confirmAllergy } = z.object({ confirmAllergy: z.boolean().default(false) }).parse(req.body);
  checkAllergy(elder, medication.name, confirmAllergy);
  const now = new Date();
  const stoppedOn = new Date(medication.endDate.getTime() + DAY_MS).toISOString().slice(0, 10);
  const effectiveFrom = stoppedOn >= todayInTaipei() ? now : taipeiTime(stoppedOn, '00:00');
  await prisma.$transaction([
    prisma.recordRevision.create({
      data: {
        ...revisionOf(req.member, medication),
        action: 'RESUME',
        before: regimenOf(medication),
        effectiveFrom,
        changedAt: now,
      },
    }),
    prisma.medication.update({ where: { id: medication.id }, data: { endDate: null } }),
  ]);
  res.status(204).end();
});

// 停藥：今天起不再出現，但保留過去的服藥紀錄
medicationsRouter.post('/medications/:id/stop', allowRoles('PRIMARY'), async (req, res) => {
  const { count } = await prisma.medication.updateMany({
    where: { id: req.params.id as string, endDate: null, ...visibleRecord(req.member) },
    data: { endDate: new Date(dateOnly(todayInTaipei()).getTime() - DAY_MS) },
  });
  if (count === 0) throw notFound();
  res.status(204).end();
});

const doseKey = z.object({ date, time });
const doseBody = doseKey.extend({
  result: z.enum(DOSE_RESULTS).default('TAKEN'),
  reason: optionalText(200),
  takenAt: pastTimestamp.nullish(),
  confirmEarly: z.boolean().default(false),
});

async function findMedication(member: FamilyMember, medicationId: string) {
  const medication = await prisma.medication.findFirst({
    where: { id: medicationId, ...visibleRecord(member) },
    include: courseInclude,
  });
  if (!medication) throw notFound();
  return medication;
}

type Found = Awaited<ReturnType<typeof findMedication>>;

const regimenOf = (m: Found) => ({
  name: m.name,
  dosage: m.dosage,
  instructions: m.instructions,
  times: m.schedules.map((s) => s.timeOfDay).sort(),
});

const revisionOf = (member: FamilyMember, m: Found) => ({
  familyId: m.familyId,
  elderId: m.elderId,
  medicationId: m.id,
  changedById: member.id,
});

/** 檢查登記內容，並整理成要寫入的欄位 */
function parseDose(member: FamilyMember, input: unknown) {
  const body = doseBody.parse(input);
  if (member.role === 'CAREGIVER' && body.result === 'HELD') throw forbidden(); // 暫停是醫囑，由家屬登記
  if (body.date > todayInTaipei()) throw badRequest('不能登記未來的用藥。');
  const scheduledFor = taipeiTime(body.date, body.time);
  const isTaken = body.result === 'TAKEN';
  const at = (isTaken && body.takenAt) || new Date();
  if (isTaken && Math.abs(at.getTime() - scheduledFor.getTime()) > DAY_MS) {
    throw badRequest('實際服用時間和排定時間相差超過一天，請確認日期。');
  }
  // 依醫囑暫停可以事先登記，其他結果都要等時間到
  if (body.result !== 'HELD' && isEarly(scheduledFor, at) && !body.confirmEarly) {
    throw needsConfirm('CONFIRM_EARLY', `這一劑排定在 ${body.time}，現在登記會提早超過 ${EARLY_MINUTES} 分鐘。`);
  }
  return { scheduledFor, data: { result: body.result, reason: body.reason ?? null, takenAt: isTaken ? at : null } };
}

medicationsRouter.post('/medications/:id/doses', async (req, res) => {
  const medication = await findMedication(req.member, req.params.id as string);
  const { date: day, time: timeOfDay } = doseKey.parse(req.body);
  if (!isScheduled(medication, taipeiTime(day, timeOfDay))) throw badRequest('這個時間沒有安排用藥。');
  const { scheduledFor, data } = parseDose(req.member, req.body);
  try {
    await prisma.medicationLog.create({
      data: {
        ...data,
        familyId: medication.familyId,
        medicationId: medication.id,
        recordedById: req.member.id,
        scheduledFor,
      },
    });
  } catch (err) {
    // 由資料庫的唯一鍵判斷，避免兩位家人同時登記時重複給藥
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw conflict('這一劑已經由其他人登記，請勿重複給藥。');
    }
    throw err;
  }
  res.status(201).json({ ok: true });
});

/** 只有登記者與主要照顧者能更正或取消。不檢查藥品是否已停用，停用當天的登記才改得到 */
const ownDose = (member: FamilyMember, medicationId: string, scheduledFor: Date) => ({
  medicationId,
  scheduledFor,
  ...(member.role !== 'PRIMARY' && { recordedById: member.id }),
});

medicationsRouter.put('/medications/:id/doses', async (req, res) => {
  const medication = await findMedication(req.member, req.params.id as string);
  const { scheduledFor, data } = parseDose(req.member, req.body);
  const { count } = await prisma.medicationLog.updateMany({
    where: ownDose(req.member, medication.id, scheduledFor),
    data: { ...data, recordedById: req.member.id, recordedAt: new Date() },
  });
  if (count === 0) throw notFound();
  res.status(204).end();
});

medicationsRouter.post('/medications/:id/doses/undo', async (req, res) => {
  const medication = await findMedication(req.member, req.params.id as string);
  const dose = doseKey.parse(req.body);
  const { count } = await prisma.medicationLog.deleteMany({
    where: ownDose(req.member, medication.id, taipeiTime(dose.date, dose.time)),
  });
  if (count === 0) throw notFound();
  res.status(204).end();
});
