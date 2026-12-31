import { Router } from 'express';
import { z } from 'zod';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { id, optionalText, text } from '../lib/schemas.js';
import { hashToken, newToken } from '../lib/session.js';
import { DAY_MS } from '../lib/time.js';
import { allowRoles, familyOnly } from '../middleware/auth.js';

// 成員設定：邀請與修改共用。居服員必須指定可查看的長輩，其他角色一律可看全部
const memberSettings = z
  .object({
    role: z.enum(['MEMBER', 'CAREGIVER']),
    relationship: optionalText(30),
    elderIds: z.array(id).max(50).default([]),
  })
  .transform((b) => ({ ...b, elderIds: b.role === 'CAREGIVER' ? [...new Set(b.elderIds)] : [] }));

/** 尚未屬於任何家庭時也能使用：建立家庭、接受邀請 */
export const familiesRouter = Router();

familiesRouter.post('/families', async (req, res) => {
  const { name } = z.object({ name: text(50) }).parse(req.body);
  const family = await prisma.family.create({
    data: { name, members: { create: { userId: req.user.id, role: 'PRIMARY' } } },
  });
  res.status(201).json({ id: family.id });
});

familiesRouter.post('/invitations/accept', async (req, res) => {
  const { token } = z.object({ token: z.string().min(20).max(100) }).parse(req.body);
  const familyId = await prisma.$transaction(async (tx) => {
    const invite = await tx.familyInvitation.findUnique({ where: { tokenHash: hashToken(token) } });
    if (!invite) throw badRequest('邀請連結無效，請向家人索取新的連結。');

    const existing = await tx.familyMember.findUnique({
      where: { familyId_userId: { familyId: invite.familyId, userId: req.user.id } },
    });
    if (existing?.status === 'ACTIVE') throw conflict('你已經是這個家庭的成員。');

    // 條件式更新確保連結只能用一次，兩個請求同時送出時只有一個會成功
    const claimed = await tx.familyInvitation.updateMany({
      where: { id: invite.id, acceptedAt: null, expiresAt: { gt: new Date() } },
      data: { acceptedAt: new Date() },
    });
    if (claimed.count === 0) throw badRequest('邀請連結已使用或過期，請向家人索取新的連結。');

    const data = { role: invite.role, relationship: invite.relationship, status: 'ACTIVE' as const };
    const member = existing
      ? await tx.familyMember.update({ where: { id: existing.id }, data })
      : await tx.familyMember.create({ data: { ...data, familyId: invite.familyId, userId: req.user.id } });

    if (invite.role === 'CAREGIVER') {
      const elders = await tx.elder.findMany({
        where: { familyId: invite.familyId, archivedAt: null, id: { in: invite.elderIds as string[] } },
      });
      await tx.elderAccess.createMany({
        data: elders.map((e) => ({ familyId: invite.familyId, memberId: member.id, elderId: e.id })),
      });
    }
    return invite.familyId;
  });
  res.json({ familyId });
});

/** 以下掛在 /families/:familyId，已通過 requireMember */
export const membersRouter = Router({ mergeParams: true });

membersRouter.get('/members', familyOnly, async (req, res) => {
  const members = await prisma.familyMember.findMany({
    where: { familyId: req.member.familyId, status: 'ACTIVE' },
    include: { user: { select: { displayName: true } }, elderAccess: { select: { elderId: true } } },
    orderBy: { joinedAt: 'asc' },
  });
  res.json(
    members.map((m) => ({
      id: m.id,
      name: m.user.displayName,
      role: m.role,
      relationship: m.relationship,
      elderIds: m.elderAccess.map((a) => a.elderId),
    })),
  );
});

async function assertElders(familyId: string, role: string, elderIds: string[]) {
  if (role !== 'CAREGIVER') return;
  if (elderIds.length === 0) throw badRequest('請至少選擇一位居服員可查看的長輩。');
  const count = await prisma.elder.count({ where: { familyId, archivedAt: null, id: { in: elderIds } } });
  if (count !== elderIds.length) throw notFound();
}

membersRouter.post('/invitations', allowRoles('PRIMARY'), async (req, res) => {
  const body = memberSettings.parse(req.body);
  const { familyId } = req.member;
  await assertElders(familyId, body.role, body.elderIds);
  const token = newToken();
  const expiresAt = new Date(Date.now() + 7 * DAY_MS);
  await prisma.familyInvitation.create({
    data: { ...body, familyId, invitedById: req.member.id, tokenHash: hashToken(token), expiresAt },
  });
  // token 只在這次回應出現，資料庫只保留雜湊
  res.status(201).json({ token, expiresAt });
});

async function findManageable(familyId: string, memberId: string) {
  const member = await prisma.familyMember.findFirst({ where: { id: memberId, familyId, status: 'ACTIVE' } });
  if (!member) throw notFound();
  if (member.role === 'PRIMARY') throw badRequest('不能變更或移除主要照顧者。');
  return member;
}

membersRouter.patch('/members/:id', allowRoles('PRIMARY'), async (req, res) => {
  const { role, relationship, elderIds } = memberSettings.parse(req.body);
  const { familyId } = req.member;
  const member = await findManageable(familyId, req.params.id as string);
  await assertElders(familyId, role, elderIds);

  await prisma.$transaction(async (tx) => {
    await tx.familyMember.update({ where: { id: member.id }, data: { role, relationship } });
    await tx.elderAccess.deleteMany({ where: { memberId: member.id } });
    await tx.elderAccess.createMany({
      data: elderIds.map((elderId) => ({ familyId, memberId: member.id, elderId })),
    });
    // 失去某位長輩的查看權限後，相關的未完成任務改為未指派
    if (role === 'CAREGIVER') {
      await tx.careTask.updateMany({
        where: { assigneeId: member.id, status: 'PENDING', elderId: { notIn: elderIds } },
        data: { assigneeId: null },
      });
    }
  });
  res.status(204).end();
});

membersRouter.delete('/members/:id', allowRoles('PRIMARY'), async (req, res) => {
  const member = await findManageable(req.member.familyId, req.params.id as string);
  await prisma.$transaction([
    prisma.familyMember.update({ where: { id: member.id }, data: { status: 'REMOVED' } }),
    prisma.elderAccess.deleteMany({ where: { memberId: member.id } }),
    prisma.careTask.updateMany({ where: { assigneeId: member.id, status: 'PENDING' }, data: { assigneeId: null } }),
  ]);
  res.status(204).end();
});
