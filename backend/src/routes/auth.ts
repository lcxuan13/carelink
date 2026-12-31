import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { ApiError, badRequest, conflict, notFound } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { text } from '../lib/schemas.js';
import { clearSessionCookie, hashToken, SESSION_COOKIE, startSession } from '../lib/session.js';
import { createDemoVisitor, isDemoSite } from '../services/demo.js';
import { requireUser } from '../middleware/auth.js';

export const authRouter = Router();

const HASH_ROUNDS = process.env.NODE_ENV === 'test' ? 4 : 12;
// 帳號不存在時也比對一次，讓回應時間相近，避免被用來探測哪些 Email 已註冊
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', HASH_ROUNDS);

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: process.env.NODE_ENV === 'test' ? 1000 : 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: 'RATE_LIMITED', message: '嘗試次數過多，請 15 分鐘後再試。' } },
});

const email = z.string().trim().toLowerCase().max(191).pipe(z.email('請輸入正確的 Email'));
// bcrypt 只處理前 72 bytes，超過的部分會被忽略，所以直接拒絕
const password = z
  .string()
  .min(8, '密碼至少需要 8 個字')
  .refine((s) => Buffer.byteLength(s) <= 72, '密碼太長');

authRouter.post('/register', limiter, async (req, res) => {
  if (isDemoSite()) throw badRequest('展示版不開放註冊，請使用示範帳號。');
  const body = z.object({ email, password, displayName: text(50) }).parse(req.body);
  if (await prisma.user.findUnique({ where: { email: body.email } })) throw conflict('這個 Email 已經註冊過。');
  const user = await prisma.user.create({
    data: {
      email: body.email,
      displayName: body.displayName,
      passwordHash: await bcrypt.hash(body.password, HASH_ROUNDS),
    },
  });
  await startSession(res, user.id);
  res.status(201).json({ id: user.id });
});

authRouter.post('/login', limiter, async (req, res) => {
  const body = z.object({ email, password: z.string().min(1, '請輸入密碼').max(200) }).parse(req.body);
  const user = await prisma.user.findUnique({ where: { email: body.email } });
  const matches = await bcrypt.compare(body.password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !matches) throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email 或密碼不正確。');
  await prisma.session.deleteMany({ where: { userId: user.id, expiresAt: { lte: new Date() } } });
  await startSession(res, user.id);
  res.json({ id: user.id });
});

/** 登入頁用來決定要顯示一鍵體驗還是註冊 */
authRouter.get('/config', (_req, res) => {
  res.json({ demo: isDemoSite() });
});

// 額度比登入寬，因為同一個網路的多位訪客會共用
const demoLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: 'RATE_LIMITED', message: '目前體驗人數較多，請稍後再試。' } },
});

authRouter.post('/demo', demoLimiter, async (req, res) => {
  if (!isDemoSite()) throw notFound();
  const { role } = z.object({ role: z.enum(['primary', 'caregiver']) }).parse(req.body);
  const user = await createDemoVisitor(role);
  await startSession(res, user.id);
  res.status(201).json({ id: user.id });
});

authRouter.post('/logout', async (req, res) => {
  const token: unknown = req.cookies[SESSION_COOKIE];
  if (typeof token === 'string') await prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } });
  clearSessionCookie(res);
  res.status(204).end();
});

authRouter.get('/me', requireUser, async (req, res) => {
  const memberships = await prisma.familyMember.findMany({
    where: { userId: req.user.id, status: 'ACTIVE' },
    include: { family: { select: { name: true } } },
    orderBy: { joinedAt: 'asc' },
  });
  res.json({
    id: req.user.id,
    email: req.user.email,
    displayName: req.user.displayName,
    memberships: memberships.map((m) => ({
      memberId: m.id,
      familyId: m.familyId,
      familyName: m.family.name,
      role: m.role,
    })),
  });
});

authRouter.patch('/me', requireUser, async (req, res) => {
  const { displayName } = z.object({ displayName: text(50) }).parse(req.body);
  await prisma.user.update({ where: { id: req.user.id }, data: { displayName } });
  res.status(204).end();
});

authRouter.post('/password', requireUser, limiter, async (req, res) => {
  const body = z.object({ currentPassword: z.string().max(200), newPassword: password }).parse(req.body);
  if (!(await bcrypt.compare(body.currentPassword, req.user.passwordHash))) throw badRequest('目前的密碼不正確。');
  const passwordHash = await bcrypt.hash(body.newPassword, HASH_ROUNDS);
  // 更換密碼後，其他裝置的登入全部失效
  await prisma.$transaction([
    prisma.user.update({ where: { id: req.user.id }, data: { passwordHash } }),
    prisma.session.deleteMany({ where: { userId: req.user.id } }),
  ]);
  await startSession(res, req.user.id);
  res.status(204).end();
});
