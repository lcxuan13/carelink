import type { Prisma } from '@prisma/client';

// 時間重疊的唯一一份規則：行事曆、「今天」、喘息期間的用藥與儲存前的提醒都用這裡

export interface Period {
  startsAt: Date;
  endsAt: Date;
}

/** 喘息可能跨好幾天，只要和期間有重疊就算 */
export const overlapping = (range: { gte: Date; lt: Date }): Prisma.AppointmentWhereInput => ({
  startsAt: { lt: range.lt },
  OR: [{ startsAt: { gte: range.gte } }, { endsAt: { gt: range.gte } }],
});

export const isDuring = (at: Date, periods: Period[]) => periods.some((p) => p.startsAt <= at && at < p.endsAt);
