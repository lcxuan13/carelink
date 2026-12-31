import { Prisma } from '@prisma/client';
import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import { ApiError } from '../lib/errors.js';

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof ApiError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message } });
    return;
  }
  if (err instanceof ZodError) {
    const fields: Record<string, string> = {};
    for (const issue of err.issues) fields[issue.path.join('.')] ??= issue.message;
    res.status(400).json({ error: { code: 'VALIDATION', message: '資料格式不正確，請檢查欄位。', fields } });
    return;
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
    res.status(409).json({ error: { code: 'CONFLICT', message: '這筆資料已經存在。' } });
    return;
  }
  if (err?.type === 'entity.parse.failed' || err?.type === 'entity.too.large') {
    res.status(err.status).json({ error: { code: 'BAD_REQUEST', message: '無法讀取送出的資料。' } });
    return;
  }
  // 只記錄錯誤類型與程式位置。Prisma 的錯誤訊息可能帶有欄位內容，所以不記錄 message
  const frames = String(err?.stack ?? '').split('\n').filter((line) => /^\s+at /.test(line)).slice(0, 6);
  console.error(`${req.method} ${req.baseUrl}`, err?.name, err?.code ?? '', `\n${frames.join('\n')}`);
  res.status(500).json({ error: { code: 'INTERNAL', message: '系統發生錯誤，請稍後再試。' } });
};
