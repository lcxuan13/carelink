import type { HealthAlertRule, Prisma } from '@prisma/client';
import { memberName } from '../lib/access.js';
import { type AlertRule, healthStatus } from '../lib/healthReference.js';
import { toRevisions } from './doses.js';

/** 健康數值的回應需要的關聯資料 */
export const healthInclude = {
  createdBy: memberName,
  revisions: { include: { changedBy: memberName } },
} satisfies Prisma.HealthRecordInclude;

export function toHealth(r: Prisma.HealthRecordGetPayload<{ include: typeof healthInclude }>) {
  const value = r.value.toNumber();
  const secondaryValue = r.secondaryValue?.toNumber() ?? null;
  return {
    id: r.id,
    type: r.type,
    value,
    secondaryValue,
    ...healthStatus(r.type, value, secondaryValue),
    isUrgent: r.isUrgent,
    handledAt: r.handledAt,
    handledNote: r.handledNote,
    measuredAt: r.measuredAt,
    createdById: r.createdById,
    createdByName: r.createdBy.user.displayName,
    revisions: toRevisions(r.revisions),
  };
}

export const toAlertRule = (r: HealthAlertRule): AlertRule => ({
  low: r.low?.toNumber() ?? null,
  high: r.high?.toNumber() ?? null,
  secondaryLow: r.secondaryLow?.toNumber() ?? null,
  secondaryHigh: r.secondaryHigh?.toNumber() ?? null,
});
