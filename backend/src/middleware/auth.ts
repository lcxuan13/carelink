import type { FamilyMember, MemberRole, User } from '@prisma/client';
import type { RequestHandler } from 'express';
import { ApiError, forbidden, notFound } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { hashToken, SESSION_COOKIE } from '../lib/session.js';

declare global {
  namespace Express {
    interface Request {
      user: User;
      member: FamilyMember;
    }
  }
}

export const requireUser: RequestHandler = async (req, _res, next) => {
  const token: unknown = req.cookies[SESSION_COOKIE];
  const session =
    typeof token === 'string'
      ? await prisma.session.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: true } })
      : null;
  if (!session || session.expiresAt <= new Date()) {
    throw new ApiError(401, 'UNAUTHENTICATED', '請先登入。');
  }
  req.user = session.user;
  next();
};

/** 確認登入者是網址中那個家庭的有效成員。角色從資料庫讀取，不相信前端傳入的值。 */
export const requireMember: RequestHandler<{ familyId: string }> = async (req, _res, next) => {
  const member = await prisma.familyMember.findFirst({
    where: { familyId: req.params.familyId, userId: req.user.id, status: 'ACTIVE' },
  });
  if (!member) throw notFound();
  req.member = member;
  next();
};

/** 不屬於家庭的功能（長照資源、助理）：在每個家庭都只是居服員的人不能使用 */
export const requireFamilySide: RequestHandler = async (req, _res, next) => {
  const roles = await prisma.familyMember.findMany({
    where: { userId: req.user.id, status: 'ACTIVE' },
    select: { role: true },
  });
  if (roles.length > 0 && roles.every((m) => m.role === 'CAREGIVER')) throw forbidden();
  next();
};

export const allowRoles =
  (...roles: MemberRole[]): RequestHandler<any> =>
  (req, _res, next) => {
    if (!roles.includes(req.member.role)) throw forbidden();
    next();
  };

/** 家屬端的功能，居服員不能使用 */
export const familyOnly = allowRoles('PRIMARY', 'MEMBER');
