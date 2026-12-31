import type { ReactNode } from 'react';
import { dayLabel, momentLabel, toDate } from '../lib/date';
import { healthTypes, healthValue, isFlagged, regimenText } from '../lib/labels';
import type { Changes } from '../types';
import { type Column, DataTable } from './Table';

const fieldLabels: Record<Changes['profile'][number]['field'], string> = {
  allergies: '過敏',
  notes: '注意事項',
  chronicConditions: '慢性病史',
  emergencyContactName: '緊急聯絡人',
  emergencyContactPhone: '聯絡電話',
};
const medicationLabels = { ADDED: '新增用藥', CHANGED: '用藥修改', STOPPED: '停用', RESUMED: '恢復使用' };

export function sinceLabel({ basis, since }: Changes) {
  if (basis === 'LAST_RECORD') return `從你上次記錄算起：${momentLabel(since)}`;
  if (basis === 'RESPITE') return `從上次喘息結束算起：${momentLabel(since)}`;
  return `${basis === 'RECENT' ? '最近 7 天，' : ''}從 ${dayLabel(toDate(since))} 算起`;
}

interface Row {
  key: string;
  label: string;
  now: ReactNode;
  before: ReactNode;
}
/** 藥名、服用方式、時間各自成一段，換行時不會從中間切開 */
const Regimen = ({ regimen: r }: { regimen: Changes['medications'][number]['after'] }) =>
  regimenText(r)
    .split('・')
    .map((part, i, parts) => (
      <span key={part} className="inline-block">
        {part}
        {i < parts.length - 1 && '・'}
      </span>
    ));

const columns: Column<Row>[] = [
  { label: '項目', cell: (r) => r.label, phone: 'title', className: 'w-28 whitespace-nowrap' },
  { label: '現在', cell: (r) => <strong>{r.now}</strong> },
  { label: '原本或前一次', cell: (r) => r.before },
];

/** 只列出有改變的項目，現在的內容在前，原本的內容在後 */
export function ChangeList({ changes: { profile, medications, health } }: { changes: Changes }) {
  const rows: Row[] = [
    ...profile.map((c) => ({
      key: c.field,
      label: fieldLabels[c.field],
      now: c.after ?? '已清空，請向家屬確認',
      before: c.before ?? '未填寫',
    })),
    ...medications.map((c) => ({
      key: c.medicationId,
      label: medicationLabels[c.kind],
      now: (
        <>
          {c.kind === 'STOPPED' ? `${c.after.name}，${c.after.dosage}` : <Regimen regimen={c.after} />}
          {c.from && `（${dayLabel(toDate(c.from))}起）`}
        </>
      ),
      before: c.before && <Regimen regimen={c.before} />,
    })),
    ...health.map(({ before, after }) => ({
      key: after.type,
      label: healthTypes[after.type].label,
      now: (
        <>
          <span className={isFlagged(after) ? 'text-danger' : ''}>{healthValue(after)}</span>
          <span className="inline-block text-sm font-normal text-soft">　{momentLabel(after.measuredAt)}</span>
        </>
      ),
      before: before && (
        <>
          {healthValue(before)}
          <span className="inline-block text-sm text-soft">　{momentLabel(before.measuredAt)}</span>
        </>
      ),
    })),
  ];
  if (rows.length === 0) return <p>沒有新的健康數值，用藥、過敏與注意事項也沒有修改。</p>;
  return <DataTable columns={columns} rows={rows} rowKey={(r) => r.key} label="上次到現在的變化" />;
}
