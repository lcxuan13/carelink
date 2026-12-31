import { useState } from 'react';
import { query } from '../lib/api';
import { dayLabel, momentLabel } from '../lib/date';
import { useFamily, useGet } from '../lib/hooks';
import type { DoseHistory } from '../types';
import { doseResultText } from './DoseDialog';
import { FilterSelect } from './form';
import { type Column, DataTable } from './Table';
import { Card, Loaded, Tag } from './ui';

const useDoses = (elderId: string, days: string) =>
  useGet<DoseHistory>(`${useFamily().base}/elders/${elderId}/doses${query({ days })}`);

type Item = DoseHistory['items'][number];

function groupBy(items: Item[], key: (d: Item) => string) {
  const groups = new Map<string, Item[]>();
  for (const d of items) groups.set(key(d), [...(groups.get(key(d)) ?? []), d]);
  return [...groups];
}

const missed = (items: Item[]) => items.filter((d) => d.status === 'MISSED');

/** 沒有服用的結果逐次列出，最多 10 次 */
const exceptions: [Item['status'], string][] = [
  ['REFUSED', '拒服'],
  ['HELD', '暫停'],
  ['NOT_TAKEN', '未服'],
  ['MISSED', '沒有登記'],
  ['RESPITE', '喘息期間（由機構照顧，沒有登記）'],
];

function Exceptions({ label, items }: { label: string; items: Item[] }) {
  if (items.length === 0) return null;
  return (
    <span className="block">
      {label} {items.length} 次：
      {[...items]
        .reverse()
        .slice(-10)
        .map((d, i, list) => (
          <span key={`${d.date} ${d.time}`} className="inline-block">
            {dayLabel(d.date)} {d.time}
            {d.record?.reason && `（${d.record.reason}）`}
            {i < list.length - 1 && '、'}
          </span>
        ))}
      {items.length > 10 && `，以及更早的 ${items.length - 10} 次`}
    </span>
  );
}

/** 劑量改過就分開列。每種藥服用了幾次，以及哪些時間沒有服用或沒有登記。沒有登記不代表沒吃，所以不寫「漏服」 */
const summaryColumns: Column<Item[]>[] = [
  { label: '藥品', cell: (doses) => <strong>{doses[0]!.name}</strong>, phone: 'title', className: 'sheet-name' },
  { label: '每次用量', cell: (doses) => doses[0]!.dosage, className: 'whitespace-nowrap' },
  {
    label: '排定',
    cell: (doses) => `${doses.filter((d) => d.status !== 'RESPITE').length} 次`,
    className: 'whitespace-nowrap tabular-nums',
  },
  {
    label: '已服用',
    cell: (doses) => `${doses.filter((d) => d.status === 'TAKEN').length} 次`,
    className: 'whitespace-nowrap tabular-nums',
  },
  {
    label: '沒有服用或沒有登記',
    cell: (doses) =>
      exceptions.some(([status]) => doses.some((d) => d.status === status)) &&
      exceptions.map(([status, label]) => (
        <Exceptions key={status} label={label} items={doses.filter((d) => d.status === status)} />
      )),
  },
];

function Summary({ data }: { data: DoseHistory }) {
  if (data.items.length === 0) return <p>這段期間沒有服藥紀錄。</p>;
  const groups = groupBy(data.items, (d) => `${d.medicationId} ${d.name} ${d.dosage}`).map(([, doses]) => doses);
  return (
    <DataTable
      columns={summaryColumns}
      rows={groups.sort((a, b) => a[0]!.name.localeCompare(b[0]!.name, 'zh-Hant'))}
      rowKey={(doses) => `${doses[0]!.medicationId} ${doses[0]!.name} ${doses[0]!.dosage}`}
      label="服藥情況"
    />
  );
}

const recordColumns: Column<Item>[] = [
  {
    label: '排定時間',
    cell: (d) => `${dayLabel(d.date)} ${d.time}`,
    phone: 'title',
    className: 'whitespace-nowrap tabular-nums',
  },
  { label: '藥品', cell: (d) => d.name },
  { label: '每次用量', cell: (d) => d.dosage, className: 'whitespace-nowrap' },
  {
    label: '結果',
    cell: (d) => (
      <>
        {d.status === 'TAKEN' ? doseResultText(d) : <Tag tone="notice">{doseResultText(d)}</Tag>}
        {d.record && d.inRespite && '　喘息期間'}
        {d.status === 'TAKEN' && !d.record?.takenAt && (
          <span className="block text-sm text-soft">沒有記錄實際服用時間</span>
        )}
      </>
    ),
  },
  {
    label: '登記者與時間',
    cell: (d) =>
      d.record && (
        <>
          {d.record.by.name}
          <span className="block text-sm text-soft">{momentLabel(d.record.recordedAt)}</span>
        </>
      ),
    className: 'whitespace-nowrap',
  },
];

const Note = () => <p className="mt-2 text-sm text-soft">「沒有登記」可能是忘了按，不一定是沒有服藥。</p>;

/** 回診摘要用：最近 14 天 */
export const DoseSummary = ({ elderId }: { elderId: string }) => (
  <Loaded query={useDoses(elderId, '14')}>
    {(data) => (
      <>
        <Summary data={data} />
        {missed(data.items).length > 0 && <Note />}
      </>
    )}
  </Loaded>
);

/** 長輩頁用：可選期間，並展開看每一次由誰登記 */
export function DosePanel({ elderId }: { elderId: string }) {
  const [days, setDays] = useState('14');
  return (
    <Card
      title="服藥紀錄"
      action={
        <FilterSelect
          label="顯示期間"
          value={days}
          options={[
            ['7', '最近 7 天'],
            ['14', '最近 14 天'],
            ['30', '最近 30 天'],
            ['90', '最近 90 天'],
          ]}
          onChange={setDays}
        />
      }
    >
      <Loaded query={useDoses(elderId, days)}>
        {(data) => (
          <>
            <Summary data={data} />
            {missed(data.items).length > 0 && <Note />}
            {data.items.length > 0 && (
              <details className="mt-3">
                <summary className="min-h-11 font-semibold text-brand">查看每一次紀錄</summary>
                <DataTable
                  columns={recordColumns}
                  rows={data.items}
                  rowKey={(d) => `${d.medicationId} ${d.date} ${d.time}`}
                  label="每一次服藥紀錄"
                />
              </details>
            )}
          </>
        )}
      </Loaded>
    </Card>
  );
}
