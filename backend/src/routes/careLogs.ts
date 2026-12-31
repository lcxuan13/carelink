import type { FamilyMember, Prisma } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { elderName, memberName, requireElder, visibleRecord } from '../lib/access.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { date, handledBody, id, pastTimestamp, text } from '../lib/schemas.js';
import { dayRange } from '../lib/time.js';
import { familyOnly } from '../middleware/auth.js';

export const careLogsRouter = Router({ mergeParams: true });

const PAGE_SIZE = 20;
const type = z.enum(['MEAL', 'MEDICATION', 'ACTIVITY', 'HYGIENE', 'CONDITION', 'HANDOVER', 'OTHER', 'INCIDENT']);
const include = { elder: elderName, createdBy: memberName } satisfies Prisma.CareLogInclude;

const logBody = z.object({
  elderId: id,
  type,
  content: text(1000),
  occurredAt: pastTimestamp,
});

careLogsRouter.get('/care-logs', async (req, res) => {
  const q = z
    .object({
      elderId: id.optional(),
      /** 可以用逗號列出多種 */
      type: z
        .string()
        .transform((s) => s.split(','))
        .pipe(z.array(type))
        .optional(),
      from: date.optional(),
      to: date.optional(),
      page: z.coerce.number().int().min(1).max(10_000).default(1),
      size: z.coerce.number().int().min(1).max(100).default(PAGE_SIZE),
    })
    .parse(req.query);
  const where: Prisma.CareLogWhereInput = {
    ...visibleRecord(req.member),
    ...(q.elderId && { elderId: q.elderId }),
    ...(q.type && { type: { in: q.type } }),
    ...((q.from || q.to) && {
      occurredAt: { ...(q.from && { gte: dayRange(q.from).gte }), ...(q.to && { lt: dayRange(q.to).lt }) },
    }),
  };
  const [total, items] = await Promise.all([
    prisma.careLog.count({ where }),
    prisma.careLog.findMany({
      where,
      include,
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      skip: (q.page - 1) * q.size,
      take: q.size,
    }),
  ]);
  res.json({ items, total, page: q.page, pageCount: Math.max(1, Math.ceil(total / q.size)) });
});

careLogsRouter.post('/care-logs', async (req, res) => {
  const body = logBody.parse(req.body);
  if (body.type === 'INCIDENT' && req.member.role !== 'CAREGIVER') throw forbidden();
  await requireElder(req.member, body.elderId);
  const log = await prisma.careLog.create({
    data: { ...body, familyId: req.member.familyId, createdById: req.member.id },
    include,
  });
  res.status(201).json(log);
});

/** 主要照顧者可改全部，其他人只能改自己寫的 */
async function findEditable(member: FamilyMember, logId: string) {
  const log = await prisma.careLog.findFirst({ where: { id: logId, ...visibleRecord(member) } });
  if (!log) throw notFound();
  if (member.role !== 'PRIMARY' && log.createdById !== member.id) throw forbidden();
  if (member.role !== 'PRIMARY' && log.handledAt) throw badRequest('家屬已確認這則異常，不能再修改。');
  return log;
}

careLogsRouter.put('/care-logs/:id', async (req, res) => {
  const log = await findEditable(req.member, req.params.id as string);
  const body = logBody.parse(req.body);
  // 避免還沒處理的異常被改成一般日誌而消失
  if ((body.type === 'INCIDENT') !== (log.type === 'INCIDENT')) throw badRequest('異常回報不能改成其他類型。');
  await requireElder(req.member, body.elderId);
  res.json(await prisma.careLog.update({ where: { id: log.id }, data: body, include }));
});

/** 家屬確認已處理後，才從「今天」移除 */
careLogsRouter.post('/care-logs/:id/handled', familyOnly, async (req, res) => {
  const { note } = handledBody.parse(req.body ?? {});
  const { count } = await prisma.careLog.updateMany({
    where: { id: req.params.id as string, type: 'INCIDENT', handledAt: null, ...visibleRecord(req.member) },
    data: { handledAt: new Date(), handledById: req.member.id, handledNote: note },
  });
  if (count === 0) throw notFound();
  res.status(204).end();
});

careLogsRouter.delete('/care-logs/:id', async (req, res) => {
  const log = await findEditable(req.member, req.params.id as string);
  await prisma.careLog.delete({ where: { id: log.id } });
  res.status(204).end();
});
