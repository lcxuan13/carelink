import { Router } from 'express';
import { z } from 'zod';
import { answerQuestion } from '../data/knowledge.js';
import { notFound } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { text } from '../lib/schemas.js';
import { requireFamilySide } from '../middleware/auth.js';

export const resourcesRouter = Router();
resourcesRouter.use(['/resources', '/assistant'], requireFamilySide);

const PAGE_SIZE = 24;

resourcesRouter.get('/resources', async (req, res) => {
  const q = z
    .object({
      city: z.string().max(10).optional(),
      district: z.string().max(10).optional(),
      category: z
        .enum(['HOME_CARE', 'DAY_CARE', 'HOME_NURSING', 'RESPITE', 'TRANSPORT', 'ASSISTIVE_DEVICE'])
        .optional(),
      q: z.string().trim().max(50).optional(),
      way: z.enum(['住宿', '到家', '社區', '其他']).optional(), // 喘息的照顧方式，由機構種類判斷
      favorite: z.literal('1').optional(),
      page: z.coerce.number().int().min(1).max(1000).default(1),
    })
    .parse(req.query);
  const where = {
    // 收藏的機構即使已從來源移除也要顯示，並在畫面註明
    ...(q.favorite ? { favorites: { some: { userId: req.user.id } } } : { isActive: true }),
    ...(q.city && { city: q.city }),
    ...(q.district && { district: q.district }),
    ...(q.category && { category: q.category }),
    ...(q.way && { serviceItem: { contains: q.way } }),
    ...(q.q && { OR: [{ name: { contains: q.q } }, { address: { contains: q.q } }] }),
  };
  const [total, items] = await Promise.all([
    prisma.careResource.count({ where }),
    prisma.careResource.findMany({
      where,
      include: {
        source: { select: { title: true, provider: true, pageUrl: true, lastSyncedAt: true } },
        favorites: { where: { userId: req.user.id }, select: { userId: true } },
      },
      orderBy: [{ city: 'asc' }, { district: 'asc' }, { name: 'asc' }, { id: 'asc' }],
      skip: (q.page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
  ]);
  res.json({
    items: items.map(({ favorites, externalKey: _key, ...r }) => ({ ...r, isFavorite: favorites.length > 0 })),
    total,
    page: q.page,
    pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)),
  });
});

resourcesRouter.get('/resources/areas', async (_req, res) => {
  const rows = await prisma.careResource.groupBy({
    by: ['city', 'district'],
    where: { isActive: true },
    orderBy: [{ city: 'asc' }, { district: 'asc' }],
  });
  const areas: Record<string, string[]> = {};
  for (const { city, district } of rows) {
    areas[city] ??= [];
    if (district) areas[city].push(district);
  }
  res.json(areas);
});

resourcesRouter.put('/resources/:id/favorite', async (req, res) => {
  const resource = await prisma.careResource.findUnique({ where: { id: req.params.id } });
  if (!resource) throw notFound();
  const key = { userId: req.user.id, resourceId: resource.id };
  await prisma.resourceFavorite.upsert({ where: { userId_resourceId: key }, create: key, update: {} });
  res.status(204).end();
});

resourcesRouter.delete('/resources/:id/favorite', async (req, res) => {
  await prisma.resourceFavorite.deleteMany({ where: { userId: req.user.id, resourceId: req.params.id } });
  res.status(204).end();
});

resourcesRouter.post('/assistant', (req, res) => {
  const { question } = z.object({ question: text(200) }).parse(req.body);
  res.json(answerQuestion(question));
});
