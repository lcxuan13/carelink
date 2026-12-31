export type Role = 'PRIMARY' | 'MEMBER' | 'CAREGIVER';
export type CareLogType =
  'MEAL' | 'MEDICATION' | 'ACTIVITY' | 'HYGIENE' | 'CONDITION' | 'HANDOVER' | 'OTHER' | 'INCIDENT';
export type HealthType = 'BLOOD_PRESSURE' | 'BLOOD_SUGAR' | 'HEART_RATE' | 'TEMPERATURE' | 'WEIGHT' | 'BLOOD_OXYGEN';
export type HealthStatus = 'LOW' | 'HIGH' | null;
export interface HealthRange {
  min: number;
  max: number | null;
}
export type AppointmentType = 'CLINIC_VISIT' | 'HOME_VISIT' | 'TRANSPORT' | 'OTHER' | 'RESPITE';
export type ResourceCategory = 'HOME_CARE' | 'DAY_CARE' | 'HOME_NURSING' | 'RESPITE' | 'TRANSPORT' | 'ASSISTIVE_DEVICE';

export interface Session {
  id: string;
  email: string;
  displayName: string;
  memberships: { memberId: string; familyId: string; familyName: string; role: Role }[];
}

interface Named {
  id: string;
  name: string;
}
interface MemberRef {
  id: string;
  role: Role;
  user: { displayName: string };
}

export interface Member extends Named {
  role: Role;
  relationship: string | null;
  elderIds: string[];
}

export interface Elder extends Named {
  birthDate: string;
  city: string | null;
  chronicConditions: string | null;
  allergies: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  notes: string | null;
}

/** 居服員看得到的長輩資料 */
export type CareElder = Pick<
  Elder,
  'id' | 'name' | 'allergies' | 'notes' | 'emergencyContactName' | 'emergencyContactPhone'
>;
export interface CareElderDetail extends CareElder {
  medications: Medication[];
  /** 每個項目最近一次 */
  health: HealthRecord[];
}
/** 到班重點 */
export interface Brief extends CareElder {
  handover: Pick<CareLog, 'content' | 'occurredAt' | 'createdBy'> | null;
  /** 第一次照顧這位長輩時為 null */
  changes: Changes | null;
  /** 上次離開後別人寫的日誌；第一次照顧時為最近 7 天 */
  logs: { items: CareLog[]; hasMore: boolean };
}

/** 上次到現在的變化 */
export interface Changes {
  since: string;
  /** 從哪裡算起：自己上次記錄、上次喘息結束、最近 7 天、指定的日期 */
  basis: 'LAST_RECORD' | 'RESPITE' | 'RECENT' | 'DATE';
  medications: {
    medicationId: string;
    kind: 'ADDED' | 'CHANGED' | 'STOPPED' | 'RESUMED';
    before: Regimen | null;
    after: Regimen;
    /** 還沒生效時，從這天開始 */
    from: string | null;
  }[];
  health: { before: HealthRecord | null; after: HealthRecord }[];
  profile: {
    field: 'allergies' | 'notes' | 'chronicConditions' | 'emergencyContactName' | 'emergencyContactPhone';
    before: string | null;
    after: string | null;
  }[];
}

export interface Regimen {
  name: string;
  dosage: string;
  instructions: string | null;
  times: string[];
}

export interface Revision<T> {
  id: string;
  action: 'UPDATE' | 'RESUME';
  before: T;
  changedAt: string;
  changedByName: string;
}

/** 內容是現在適用的；修改還沒生效時放在 upcoming */
export interface Medication extends Regimen {
  id: string;
  upcoming: (Regimen & { from: string }) | null;
  /** 居服員看不到修改紀錄 */
  revisions?: Revision<Regimen>[];
  startDate: string;
  endDate: string | null;
}

export interface HealthRecord {
  id: string;
  type: HealthType;
  value: number;
  secondaryValue: number | null;
  valueStatus: HealthStatus;
  secondaryStatus: HealthStatus;
  /** 新增當時達到這位長輩「需立即處理」的標準 */
  isUrgent: boolean;
  handledAt: string | null;
  handledNote: string | null;
  measuredAt: string;
  createdById: string;
  createdByName: string;
  revisions: Revision<Pick<HealthRecord, 'value' | 'secondaryValue' | 'measuredAt'>>[];
}

/** 「需立即處理」的標準，含界線本身 */
export interface AlertRule {
  type: HealthType;
  low: number | null;
  high: number | null;
  secondaryLow: number | null;
  secondaryHigh: number | null;
  orderedBy: string;
}

type ContactElder = Named & Pick<Elder, 'emergencyContactName' | 'emergencyContactPhone'>;
export interface UrgentRecord extends HealthRecord {
  elder: ContactElder;
}

export interface Appointment {
  id: string;
  elderId: string;
  elder: Named;
  type: AppointmentType;
  title: string;
  location: string | null;
  startsAt: string;
  /** 僅喘息 */
  endsAt: string | null;
  resourceId: string | null;
  resource?: { id: string; name: string; phone: string | null; address: string } | null;
  questionsToAsk: string | null;
  visitSummary: string | null;
}

export interface ElderDetail extends Elder {
  medications: Medication[];
  health: HealthRecord[];
  healthReference: Partial<Record<HealthType, { value: HealthRange; secondary?: HealthRange }>>;
  alertRules: AlertRule[];
  /** 今天的回診；今天沒有時為下一次，最多一筆 */
  visits: Omit<Appointment, 'elder'>[];
}

export interface CareLog {
  id: string;
  elderId: string;
  elder: Named;
  createdBy: MemberRef;
  type: CareLogType;
  content: string;
  occurredAt: string;
  /** 僅異常：家屬確認的時間 */
  handledAt: string | null;
  /** 怎麼處理的 */
  handledNote: string | null;
}
export interface Incident extends CareLog {
  elder: ContactElder;
}

export interface Task {
  id: string;
  elderId: string;
  elder: Named;
  assigneeId: string | null;
  assignee: MemberRef | null;
  title: string;
  dueAt: string;
  /** 採買任務連結的耗材 */
  supplyId: string | null;
  supply: (Named & { unit: string }) | null;
  /** 完成時加入存量的數量 */
  restocked: number | null;
  /** SKIPPED 沒有做，也不會再做 */
  status: 'PENDING' | 'SKIPPED' | 'DONE';
  /** 完成或沒有做時的說明 */
  note: string | null;
}

export type DoseResult = 'TAKEN' | 'REFUSED' | 'HELD' | 'NOT_TAKEN';

/** 一劑藥。狀態由後端統一判斷，前端不另外計算 */
export interface DoseEntry {
  medicationId: string;
  name: string;
  dosage: string;
  instructions: string | null;
  date: string;
  time: string;
  scheduledFor: string;
  /** RESPITE 喘息期間由機構照顧；DUE 時間到了；MISSED 過了緩衝時間仍沒有登記 */
  status: DoseResult | 'RESPITE' | 'UPCOMING' | 'DUE' | 'MISSED';
  isStopped: boolean;
  inRespite: boolean;
  record: { reason: string | null; takenAt: string | null; recordedAt: string; by: Named & { role: Role } } | null;
}
export interface Dose extends DoseEntry {
  elder: Named;
}

export interface DoseHistory {
  from: string;
  to: string;
  items: DoseEntry[];
}

export interface Supply extends Named {
  elderId: string;
  elder: Named;
  specification: string | null;
  unit: string;
  quantity: number;
  reorderThreshold: number;
  /** 居服員回報快沒了 */
  lowReportedAt: string | null;
}

export interface Today {
  alerts: UrgentRecord[];
  incidents: Incident[];
  /** 只有居服員有 */
  briefs: Brief[] | null;
  doses: Dose[];
  tasks: Task[];
  overdueTasks: Task[];
  appointments: Appointment[];
  /** 家屬：需要補貨的；居服員：全部 */
  supplies: Supply[];
  recentLogs: CareLog[];
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageCount: number;
}

export interface Resource extends Named {
  category: ResourceCategory;
  city: string;
  district: string;
  address: string;
  phone: string | null;
  serviceArea: string | null;
  serviceItem: string | null;
  isActive: boolean;
  isFavorite: boolean;
  source: { title: string; provider: string; pageUrl: string; lastSyncedAt: string | null };
}

export interface Answer {
  kind: 'info' | 'medical' | 'urgent' | 'unknown';
  paragraphs: string[];
  steps?: string[];
  source?: { name: string; url: string; verifiedAt: string };
}
