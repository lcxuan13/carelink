import { createHash, randomBytes } from 'node:crypto';
import type { CookieOptions, Response } from 'express';
import { prisma } from './prisma.js';
import { DAY_MS } from './time.js';

export const SESSION_COOKIE = 'carelink_session';
const SESSION_MS = 7 * DAY_MS;

export const newToken = () => randomBytes(32).toString('base64url');
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

const cookieOptions = (): CookieOptions => ({
  httpOnly: true, // JavaScript 讀不到，降低 XSS 竊取登入憑證的風險
  sameSite: 'lax',
  secure: process.env.NODE_ENV === 'production',
  path: '/',
});

export async function startSession(res: Response, userId: string) {
  const token = newToken();
  await prisma.session.create({
    data: { userId, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + SESSION_MS) },
  });
  res.cookie(SESSION_COOKIE, token, { ...cookieOptions(), maxAge: SESSION_MS });
}

export const clearSessionCookie = (res: Response) => res.clearCookie(SESSION_COOKIE, cookieOptions());
