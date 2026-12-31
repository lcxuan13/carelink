import type { FamilyMember } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { elderName, requireElder, visibleRecord } from '../lib/access.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { id, optionalText, text } from '../lib/schemas.js';
import { familyOnly } from '../middleware/auth.js';

export const suppliesRouter = Router({ mergeParams: true });

const amount = z.number({ error: '請輸入數量' }).int('請輸入整數').min(0, '不能小於 0').max(99_999);
const supplyBody = z.object({
  elderId: id,
  name: text(50),
  specification: optionalText(50),
  unit: text(10),
  quantity: amount,
  reorderThreshold: amount,
});

async function findSupply(member: FamilyMember, supplyId: string) {
  const supply = await prisma.careSupply.findFirst({ where: { id: supplyId, ...visibleRecord(member) } });
  if (!supply) throw notFound();
  return supply;
}

suppliesRouter.get('/supplies', familyOnly, async (req, res) => {
  res.json(
    await prisma.careSupply.findMany({
      where: visibleRecord(req.member),
      include: { elder: elderName },
      orderBy: { name: 'asc' },
    }),
  );
});

suppliesRouter.post('/supplies', familyOnly, async (req, res) => {
  const body = supplyBody.parse(req.body);
  await requireElder(req.member, body.elderId);
  res.status(201).json(await prisma.careSupply.create({ data: { ...body, familyId: req.member.familyId } }));
});

suppliesRouter.put('/supplies/:id', familyOnly, async (req, res) => {
  const supply = await findSupply(req.member, req.params.id as string);
  // 表單開著時別人可能已補貨，所以沒改數量就不送；有改則帶上原本看到的數量，不一致就不覆蓋
  const { quantity, previousQuantity, ...body } = supplyBody
    .partial({ quantity: true })
    .extend({ previousQuantity: amount.optional() })
    .parse(req.body);
  await requireElder(req.member, body.elderId);
  if (body.elderId !== supply.elderId && (await prisma.careTask.count({ where: { supplyId: supply.id } }))) {
    throw badRequest('這項耗材已連結採買任務，不能改成其他長輩。');
  }
  const { count } = await prisma.careSupply.updateMany({
    where: {
      id: supply.id,
      ...(quantity !== undefined && previousQuantity !== undefined && { quantity: previousQuantity }),
    },
    data: { ...body, ...(quantity !== undefined && { quantity, lowReportedAt: null }) },
  });
  if (count === 0)
    throw conflict(`存量剛剛已由其他人改成 ${(await findSupply(req.member, supply.id)).quantity}，請重新打開再修改。`);
  res.status(204).end();
});

suppliesRouter.post('/supplies/:id/adjust', async (req, res) => {
  const { delta } = z.object({ delta: z.number().int().min(-9999).max(9999) }).parse(req.body);
  if (req.member.role === 'CAREGIVER' && delta > 0) throw forbidden(); // 居服員只登記用掉的數量
  const supply = await findSupply(req.member, req.params.id as string);
  // 單一 UPDATE 同時檢查與增減，兩人同時操作也不會算錯或變成負數
  const { count } = await prisma.careSupply.updateMany({
    where: { id: supply.id, quantity: { gte: -delta } },
    data: { quantity: { increment: delta }, ...(delta > 0 && { lowReportedAt: null }) },
  });
  if (count === 0) throw badRequest('存量不足，無法扣除。');
  res.status(204).end();
});

/** 居服員回報快沒了，家屬的「今天」會列入需要補貨 */
suppliesRouter.post('/supplies/:id/report-low', async (req, res) => {
  const supply = await findSupply(req.member, req.params.id as string);
  await prisma.careSupply.update({ where: { id: supply.id }, data: { lowReportedAt: new Date() } });
  res.status(204).end();
});

suppliesRouter.delete('/supplies/:id', familyOnly, async (req, res) => {
  const supply = await findSupply(req.member, req.params.id as string);
  await prisma.careSupply.delete({ where: { id: supply.id } });
  res.status(204).end();
});
