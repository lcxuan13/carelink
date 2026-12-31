import type {
  AppointmentType,
  CareLogType,
  DoseResult,
  HealthRecord,
  HealthType,
  Regimen,
  ResourceCategory,
  Role,
} from '../types';

export const roleLabels: Record<Role, string> = {
  PRIMARY: '主要照顧者',
  MEMBER: '協助照顧的家人',
  CAREGIVER: '居服員',
};

export const logTypeLabels: Record<CareLogType, string> = {
  MEAL: '飲食',
  MEDICATION: '用藥',
  ACTIVITY: '活動',
  HYGIENE: '清潔',
  CONDITION: '身體狀況',
  HANDOVER: '交接',
  OTHER: '其他',
  INCIDENT: '異常',
};

export const doseResultLabels: Record<DoseResult, string> = {
  TAKEN: '已服用',
  REFUSED: '拒服',
  HELD: '暫停',
  NOT_TAKEN: '未服',
};

/** 居服員只提醒，由長輩自行服用，所以不寫「已服用」。正式使用前請向居服督導確認 */
export const remindedLabel = '已提醒，長輩已自行服用';

export const appointmentLabels: Record<AppointmentType, string> = {
  CLINIC_VISIT: '回診',
  HOME_VISIT: '醫護到府',
  TRANSPORT: '接送',
  RESPITE: '喘息',
  OTHER: '其他',
};

export const cities = [
  ...['臺北市', '新北市', '基隆市', '桃園市', '新竹市', '新竹縣', '苗栗縣', '臺中市', '彰化縣', '南投縣', '雲林縣'],
  ...['嘉義市', '嘉義縣', '臺南市', '高雄市', '屏東縣', '宜蘭縣', '花蓮縣', '臺東縣', '澎湖縣', '金門縣', '連江縣'],
];

export const categoryLabels: Record<ResourceCategory, string> = {
  HOME_CARE: '居家服務',
  DAY_CARE: '日間照顧',
  HOME_NURSING: '居家護理',
  RESPITE: '喘息服務',
  TRANSPORT: '交通接送',
  ASSISTIVE_DEVICE: '輔具服務',
};

export const healthTypes: Record<HealthType, { label: string; unit: string }> = {
  BLOOD_PRESSURE: { label: '血壓', unit: 'mmHg' },
  BLOOD_SUGAR: { label: '血糖', unit: 'mg/dL' },
  HEART_RATE: { label: '心跳', unit: '次/分' },
  TEMPERATURE: { label: '體溫', unit: '°C' },
  WEIGHT: { label: '體重', unit: '公斤' },
  BLOOD_OXYGEN: { label: '血氧', unit: '%' },
};

/** 畫面上的排列順序 */
export const healthOrder: HealthType[] = [
  'BLOOD_PRESSURE',
  'BLOOD_OXYGEN',
  'BLOOD_SUGAR',
  'HEART_RATE',
  'TEMPERATURE',
  'WEIGHT',
];

export const statusLabels = { LOW: '偏低', HIGH: '偏高' };
export const isFlagged = (r: HealthRecord) => r.valueStatus !== null || r.secondaryStatus !== null;

export const healthValue = (r: Pick<HealthRecord, 'type' | 'value' | 'secondaryValue'>) =>
  `${r.value}${r.secondaryValue === null ? '' : `/${r.secondaryValue}`} ${healthTypes[r.type].unit}`;

export const regimenText = (r: Regimen) =>
  [`${r.name}，${r.dosage}`, r.instructions, `每天 ${r.times.join('、')}`].filter(Boolean).join('・');
