import type { Appointment, CareTask, FamilyMember, Prisma } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { elderName, memberName, requireElder, visibleRecord } from '../lib/access.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { overlapping } from '../lib/overlap.js';
import { prisma } from '../lib/prisma.js';
import { date, id, optionalText, text, timestamp } from '../lib/schemas.js';
import { dateOnly, DAY_MS, dayRange } from '../lib/time.js';
import { doseInclude, respitesIn, toDoses } from '../services/doses.js';
import { findOverlaps } from '../services/overlap.js';
import { healthInclude, toHealth } from '../services/health.js';
import { shiftBriefs } from '../services/caregiver.js';
import { familyOnly } from '../middleware/auth.js';

export const scheduleRouter = Router({ mergeParams: true });

const taskInclude = {
  elder: elderName,
  assignee: memberName,
  supply: { select: { id: true, name: true, unit: true } },
} satisfies Prisma.CareTaskInclude;
const appointmentInclude = {
  elder: elderName,
  resource: { select: { id: true, name: true, phone: true, address: true } },
} satisfies Prisma.AppointmentInclude;

// ───── 今天：用藥、任務、行程、耗材不足 ─────

scheduleRouter.get('/today', async (req, res) => {
  const q = z.object({ date }).parse(req.query);
  const scope = visibleRecord(req.member);
  const isCaregiver = req.member.role === 'CAREGIVER';
  const tasksOf = { ...scope, ...(isCaregiver && { assigneeId: req.member.id }) }; // 居服員只看自己的任務
  const range = dayRange(q.date);
  const day = dateOnly(q.date);

  const [medications, tasks, overdueTasks, appointments, supplies, recentLogs, alerts, incidents, briefs, respites] =
    await Promise.all([
      prisma.medication.findMany({
        // 已停用的藥品，當天登記過的仍要列出，才能更正
        where: {
          ...scope,
          OR: [{ endDate: null }, { endDate: { gte: day } }, { logs: { some: { scheduledFor: range } } }],
        },
        include: { ...doseInclude(range), elder: elderName },
      }),
      prisma.careTask.findMany({
        where: { ...tasksOf, dueAt: range },
        include: taskInclude,
        orderBy: { dueAt: 'asc' },
      }),
      prisma.careTask.findMany({
        where: { ...tasksOf, status: 'PENDING', dueAt: { lt: range.gte } },
        include: taskInclude,
        orderBy: { dueAt: 'asc' },
        take: 20,
      }),
      prisma.appointment.findMany({
        where: { ...scope, ...overlapping(range) },
        include: appointmentInclude,
        orderBy: { startsAt: 'asc' },
      }),
      prisma.careSupply.findMany({
        // 居服員要登記用量，所以列出全部；家屬只看需要補貨的
        where: isCaregiver
          ? scope
          : {
              ...scope,
              OR: [{ quantity: { lte: prisma.careSupply.fields.reorderThreshold } }, { lowReportedAt: { not: null } }],
            },
        include: { elder: elderName },
        orderBy: { name: 'asc' },
      }),
      prisma.careLog.findMany({
        where: scope,
        include: { elder: elderName, createdBy: memberName },
        orderBy: { occurredAt: 'desc' },
        take: 3,
      }),
      prisma.healthRecord.findMany({
        where: { ...scope, isUrgent: true, handledAt: null },
        include: {
          ...healthInclude,
          elder: { select: { id: true, name: true, emergencyContactName: true, emergencyContactPhone: true } },
        },
        orderBy: { measuredAt: 'desc' },
      }),
      prisma.careLog.findMany({
        where: { ...scope, type: 'INCIDENT', handledAt: null },
        include: {
          createdBy: memberName,
          elder: { select: { id: true, name: true, emergencyContactName: true, emergencyContactPhone: true } },
        },
        orderBy: { occurredAt: 'desc' },
      }),
      isCaregiver ? shiftBriefs(req.member) : null,
      respitesIn(scope.elder, range),
    ]);

  const doses = medications.flatMap((m) => toDoses(m, respites, q.date, q.date).map((d) => ({ ...d, elder: m.elder })));
  res.json({
    alerts: alerts.map((r) => ({ ...toHealth(r), elder: r.elder })),
    incidents,
    briefs,
    doses,
    tasks,
    overdueTasks,
    // 想問醫師的問題與醫囑只給家屬
    appointments: isCaregiver ? appointments.map(({ questionsToAsk: _q, visitSummary: _s, ...a }) => a) : appointments,
    supplies,
    recentLogs,
  });
});

// ───── 行事曆 ─────

scheduleRouter.get('/calendar', familyOnly, async (req, res) => {
  const q = z.object({ from: date, to: date }).parse(req.query);
  const range = dayRange(q.from, q.to);
  const days = (range.lt.getTime() - range.gte.getTime()) / DAY_MS;
  if (days < 1 || days > 62) throw badRequest('查詢範圍需在 1 到 62 天之間。');
  const scope = visibleRecord(req.member);
  const [tasks, appointments] = await Promise.all([
    prisma.careTask.findMany({ where: { ...scope, dueAt: range }, include: taskInclude, orderBy: { dueAt: 'asc' } }),
    prisma.appointment.findMany({
      where: { ...scope, ...overlapping(range) },
      include: appointmentInclude,
      orderBy: { startsAt: 'asc' },
    }),
  ]);
  res.json({ tasks, appointments });
});

// ───── 任務 ─────

const taskBody = z.object({
  elderId: id,
  assigneeId: id.nullish(),
  supplyId: id.nullish(),
  title: text(100),
  dueAt: timestamp,
  confirmOverlap: z.boolean().default(false),
});

/** previous：修改前的內容。時間與長輩都沒變時，不再重複提醒重疊 */
async function parseTask(member: FamilyMember, input: unknown, previous?: CareTask) {
  const { confirmOverlap, ...body } = taskBody.parse(input);
  await requireElder(member, body.elderId);
  if (body.assigneeId) {
    const assignee = await prisma.familyMember.findFirst({
      where: { id: body.assigneeId, familyId: member.familyId, status: 'ACTIVE' },
      include: { elderAccess: { where: { elderId: body.elderId } } },
    });
    if (!assignee) throw notFound();
    if (assignee.role === 'CAREGIVER' && assignee.elderAccess.length === 0) {
      throw badRequest('這位居服員沒有查看該長輩的權限，請選擇其他負責人。');
    }
  }
  if (body.supplyId && !(await prisma.careSupply.findFirst({ where: { id: body.supplyId, elderId: body.elderId } }))) {
    throw badRequest('請選擇同一位長輩的耗材。');
  }
  const isMoved = previous?.elderId !== body.elderId || previous.dueAt.getTime() !== body.dueAt.getTime();
  if (isMoved && !confirmOverlap) await findOverlaps(body.elderId, body.dueAt);
  return { ...body, supplyId: body.supplyId ?? null };
}

async function findTask(member: FamilyMember, taskId: string) {
  const task = await prisma.careTask.findFirst({ where: { id: taskId, ...visibleRecord(member) } });
  if (!task) throw notFound();
  return task;
}

scheduleRouter.get('/tasks', familyOnly, async (req, res) => {
  res.json(
    await prisma.careTask.findMany({
      where: { ...visibleRecord(req.member), status: 'PENDING' },
      include: taskInclude,
      orderBy: { dueAt: 'asc' },
      take: 200,
    }),
  );
});

scheduleRouter.post('/tasks', familyOnly, async (req, res) => {
  const body = await parseTask(req.member, req.body);
  const task = await prisma.careTask.create({
    data: { ...body, familyId: req.member.familyId, createdById: req.member.id },
    include: taskInclude,
  });
  res.status(201).json(task);
});

scheduleRouter.put('/tasks/:id', familyOnly, async (req, res) => {
  const task = await findTask(req.member, req.params.id as string);
  const body = await parseTask(req.member, req.body, task);
  if (task.restocked && body.supplyId !== task.supplyId)
    throw badRequest('這項任務已更新過存量，請先改為未完成，再更換耗材。');
  res.json(await prisma.careTask.update({ where: { id: task.id }, data: body, include: taskInclude }));
});

scheduleRouter.put('/tasks/:id/status', async (req, res) => {
  const { done, skipped, note, purchased } = z
    .object({
      done: z.boolean(),
      /** 沒有做，也不會再做；之後不會列在「之前未完成」 */
      skipped: z.boolean().default(false),
      note: optionalText(200),
      purchased: z.number({ error: '請輸入數量' }).int('請輸入整數').min(1, '至少 1').max(9999).nullish(),
    })
    .parse(req.body);
  if (done && skipped) throw badRequest('請選擇完成或沒有做。');
  const status = done ? 'DONE' : skipped ? 'SKIPPED' : 'PENDING';
  const task = await findTask(req.member, req.params.id as string);
  if (req.member.role === 'CAREGIVER' && task.assigneeId !== req.member.id) throw forbidden();
  if (purchased && !(done && task.supplyId)) throw badRequest('這項任務沒有連結耗材。');
  await prisma.$transaction(async (tx) => {
    // 只有狀態真的改變時才動到存量，兩人同時按也只會計算一次
    const { count } = await tx.careTask.updateMany({
      where: { id: task.id, status: status === 'PENDING' ? { not: 'PENDING' } : 'PENDING' },
      data: {
        status,
        note: status === 'PENDING' ? null : note,
        completedAt: done ? new Date() : null,
        restocked: (done && purchased) || null,
      },
    });
    if (count === 0) {
      if (purchased) throw conflict('這項任務已經由其他人完成，存量沒有重複增加。');
      return;
    }
    if (!task.supplyId) return;
    if (purchased) {
      await tx.careSupply.update({
        where: { id: task.supplyId },
        data: { quantity: { increment: purchased }, lowReportedAt: null },
      });
    } else if (task.restocked) {
      await tx.$executeRaw`UPDATE care_supplies SET quantity = GREATEST(quantity - ${task.restocked}, 0) WHERE id = ${task.supplyId}`;
    }
  });
  res.status(204).end();
});

scheduleRouter.delete('/tasks/:id', familyOnly, async (req, res) => {
  const task = await findTask(req.member, req.params.id as string);
  await prisma.careTask.delete({ where: { id: task.id } });
  res.status(204).end();
});

// ───── 回診與行程 ─────

const MAX_RESPITE_DAYS = 30;
const appointmentFields = z.object({
  elderId: id,
  type: z.enum(['CLINIC_VISIT', 'HOME_VISIT', 'TRANSPORT', 'OTHER', 'RESPITE']),
  title: text(100),
  location: optionalText(100),
  startsAt: timestamp,
  endsAt: timestamp.nullish(),
  resourceId: id.nullish(),
  questionsToAsk: optionalText(1000),
  visitSummary: optionalText(1000),
  confirmOverlap: z.boolean().default(false),
});
const appointmentBody = appointmentFields
  .superRefine((b, ctx) => {
    if (b.type !== 'RESPITE') return;
    const fail = (message: string) => ctx.addIssue({ code: 'custom', path: ['endsAt'], message });
    if (!b.endsAt) fail('請填寫結束時間');
    else if (b.endsAt <= b.startsAt) fail('結束時間必須晚於開始時間');
    else if (b.endsAt.getTime() - b.startsAt.getTime() > MAX_RESPITE_DAYS * DAY_MS)
      fail(`一次最多 ${MAX_RESPITE_DAYS} 天`);
  })
  // 改成其他類型時清掉喘息專用的欄位
  .transform((b) =>
    b.type === 'RESPITE' ? { ...b, resourceId: b.resourceId ?? null } : { ...b, endsAt: null, resourceId: null },
  );

async function parseAppointment(member: FamilyMember, input: unknown, previous?: Appointment) {
  const { confirmOverlap, ...body } = appointmentBody.parse(input);
  await requireElder(member, body.elderId);
  if (body.resourceId && !(await prisma.careResource.findUnique({ where: { id: body.resourceId } }))) throw notFound();
  const isMoved =
    previous?.elderId !== body.elderId ||
    previous.type !== body.type ||
    previous.startsAt.getTime() !== body.startsAt.getTime() ||
    previous.endsAt?.getTime() !== body.endsAt?.getTime();
  if (isMoved && !confirmOverlap) await findOverlaps(body.elderId, body.startsAt, body.endsAt, previous?.id);
  return body;
}

async function findAppointment(member: FamilyMember, appointmentId: string) {
  const appointment = await prisma.appointment.findFirst({ where: { id: appointmentId, ...visibleRecord(member) } });
  if (!appointment) throw notFound();
  return appointment;
}

/** 進行中與即將到來的喘息 */
scheduleRouter.get('/respites', familyOnly, async (req, res) => {
  res.json(
    await prisma.appointment.findMany({
      where: { ...visibleRecord(req.member), type: 'RESPITE', endsAt: { gt: new Date() } },
      include: appointmentInclude,
      orderBy: { startsAt: 'asc' },
      take: 20,
    }),
  );
});

scheduleRouter.get('/appointments/:id', familyOnly, async (req, res) => {
  const { id: appointmentId } = await findAppointment(req.member, req.params.id as string);
  res.json(await prisma.appointment.findUniqueOrThrow({ where: { id: appointmentId }, include: appointmentInclude }));
});

scheduleRouter.post('/appointments', familyOnly, async (req, res) => {
  const body = await parseAppointment(req.member, req.body);
  const appointment = await prisma.appointment.create({
    data: { ...body, familyId: req.member.familyId, createdById: req.member.id },
  });
  res.status(201).json(appointment);
});

scheduleRouter.put('/appointments/:id', familyOnly, async (req, res) => {
  const appointment = await findAppointment(req.member, req.params.id as string);
  const body = await parseAppointment(req.member, req.body, appointment);
  res.json(await prisma.appointment.update({ where: { id: appointment.id }, data: body }));
});

scheduleRouter.delete('/appointments/:id', familyOnly, async (req, res) => {
  const appointment = await findAppointment(req.member, req.params.id as string);
  await prisma.appointment.delete({ where: { id: appointment.id } });
  res.status(204).end();
});
