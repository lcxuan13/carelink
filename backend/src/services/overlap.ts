import { needsConfirm } from '../lib/errors.js';
import { overlapping } from '../lib/overlap.js';
import { prisma } from '../lib/prisma.js';
import { toTaipei } from '../lib/time.js';

const MAX_LISTED = 10;

const label = (at: Date) => {
  const { date, time } = toTaipei(at);
  return `${Number(date.slice(5, 7))}月${Number(date.slice(8))}日 ${time}`;
};

/**
 * 喘息和同一位長輩的其他安排重疊時，列出來請家屬再確認；不自動刪除或改期。
 * 有 endsAt 代表正在安排喘息，列出期間內的任務、行程與其他喘息；沒有則只檢查是否落在喘息期間。
 */
export async function findOverlaps(elderId: string, startsAt: Date, endsAt?: Date | null, exceptId?: string) {
  const range = { gte: startsAt, lt: endsAt ?? new Date(startsAt.getTime() + 1) };
  const [appointments, tasks] = await Promise.all([
    prisma.appointment.findMany({
      where: { elderId, id: { not: exceptId }, ...(!endsAt && { type: 'RESPITE' }), ...overlapping(range) },
    }),
    endsAt ? prisma.careTask.findMany({ where: { elderId, status: 'PENDING', dueAt: range } }) : [],
  ]);
  const found = [
    ...appointments.map((a) => ({
      at: a.startsAt,
      text: a.endsAt
        ? `${label(a.startsAt)} 到 ${label(a.endsAt)} ${a.title}（喘息）`
        : `${label(a.startsAt)} ${a.title}`,
    })),
    ...tasks.map((t) => ({ at: t.dueAt, text: `${label(t.dueAt)} ${t.title}（任務）` })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());
  if (found.length === 0) return;
  const lines = found.slice(0, MAX_LISTED).map((f) => `・${f.text}`);
  if (found.length > MAX_LISTED) lines.push(`・以及另外 ${found.length - MAX_LISTED} 項`);
  const title = endsAt ? `這段期間已有 ${found.length} 項安排：` : '這個時間在喘息期間：';
  throw needsConfirm('CONFIRM_OVERLAP', [title, ...lines].join('\n'));
}
