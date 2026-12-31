import type { HealthRecordType } from '@prisma/client';

/** 參考範圍，含上下限。低於 min 為偏低，高於 max 為偏高 */
export interface Range {
  min: number;
  max: number | null;
}
interface Reference {
  value: Range;
  secondary?: Range;
}

// 成人的一般參考範圍，只用來提醒，不是診斷標準。來源與取捨寫在 docs/ui-ux-spec.md。
// 體重沒有放入，因為要搭配身高與變化趨勢才有意義。
export const healthReference: Partial<Record<HealthRecordType, Reference>> = {
  BLOOD_PRESSURE: { value: { min: 90, max: 140 }, secondary: { min: 60, max: 90 } },
  BLOOD_OXYGEN: { value: { min: 94, max: null } },
  BLOOD_SUGAR: { value: { min: 70, max: 180 } },
  HEART_RATE: { value: { min: 60, max: 100 } },
  TEMPERATURE: { value: { min: 35, max: 37.9 } },
};

/** 「需立即處理」的標準，含界線本身。由家屬依醫師交代填寫，這裡不能有預設值 */
export interface AlertRule {
  low: number | null;
  high: number | null;
  secondaryLow: number | null;
  secondaryHigh: number | null;
}

const reaches = (value: number | null, low: number | null, high: number | null) =>
  value !== null && ((low !== null && value <= low) || (high !== null && value >= high));

export const isUrgent = (rule: AlertRule | null, value: number, secondaryValue: number | null) =>
  !!rule && (reaches(value, rule.low, rule.high) || reaches(secondaryValue, rule.secondaryLow, rule.secondaryHigh));

export type HealthStatus = 'LOW' | 'HIGH' | null;

function compare(value: number | null, range: Range | undefined): HealthStatus {
  if (value === null || !range) return null;
  if (value < range.min) return 'LOW';
  return range.max !== null && value > range.max ? 'HIGH' : null;
}

export function healthStatus(type: HealthRecordType, value: number, secondaryValue: number | null) {
  const reference = healthReference[type];
  return {
    valueStatus: compare(value, reference?.value),
    secondaryStatus: compare(secondaryValue, reference?.secondary),
  };
}
