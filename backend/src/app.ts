import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import cookieParser from 'cookie-parser';
import express, { Router } from 'express';
import helmet from 'helmet';
import { notFound } from './lib/errors.js';
import { requireMember, requireUser } from './middleware/auth.js';
import { errorHandler } from './middleware/errorHandler.js';
import { authRouter } from './routes/auth.js';
import { careLogsRouter } from './routes/careLogs.js';
import { eldersRouter } from './routes/elders.js';
import { familiesRouter, membersRouter } from './routes/families.js';
import { medicationsRouter } from './routes/medications.js';
import { resourcesRouter } from './routes/resources.js';
import { scheduleRouter } from './routes/schedule.js';
import { suppliesRouter } from './routes/supplies.js';

export const app = express();

app.disable('x-powered-by');
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY));
app.use(helmet());
app.use(express.json({ limit: '50kb' }));
app.use(cookieParser());

const api = Router();
api.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store'); // 健康資料不留在瀏覽器快取
  next();
});
api.get('/health', (_req, res) => {
  res.json({ ok: true });
});
api.use('/auth', authRouter);
api.use(requireUser); // 以下全部需要登入
api.use(familiesRouter);
api.use(resourcesRouter);
api.use(
  '/families/:familyId',
  requireMember, // 以下全部需要是該家庭的有效成員
  membersRouter,
  eldersRouter,
  medicationsRouter,
  careLogsRouter,
  scheduleRouter,
  suppliesRouter,
);
api.use(() => {
  throw notFound();
});
app.use('/api', api);

// 正式環境由同一個服務提供前端檔案，前後端同網域，不需要開放 CORS
const frontend = resolve(import.meta.dirname, '..', '..', 'frontend', 'dist');
if (existsSync(frontend)) {
  app.use(express.static(frontend));
  app.get('/{*path}', (_req, res) => res.sendFile('index.html', { root: frontend }));
}

app.use(errorHandler);
