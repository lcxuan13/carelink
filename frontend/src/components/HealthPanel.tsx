import { Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { api } from '../lib/api';
import { addDays, momentLabel, today, toDate, toTime, toTimestamp } from '../lib/date';
import { useFamily } from '../lib/hooks';
import { healthOrder, healthTypes, healthValue, isFlagged, statusLabels } from '../lib/labels';
import type { ElderDetail, HealthRange, HealthRecord, HealthType } from '../types';
import { FilterSelect, FormDialog, type Options, SelectField, TextField } from './form';
import { Revisions } from './Revisions';
import { DataTable } from './Table';
import { TrendChart } from './TrendChart';
import { Button, Card, Tag } from './ui';
import { healthIcons } from './visuals';

const typeOptions = healthOrder.map((t) => [t, healthTypes[t].label]) as Options;

const rangeLabel = (r: HealthRange, unit: string) =>
  r.max === null ? `${r.min} ${unit}以上` : `${r.min}–${r.max} ${unit}`;

/** 例如「收縮壓偏高、舒張壓偏低」 */
function flagText(r: HealthRecord) {
  if (r.type !== 'BLOOD_PRESSURE') return r.valueStatus && statusLabels[r.valueStatus];
  return [
    r.valueStatus && `收縮壓${statusLabels[r.valueStatus]}`,
    r.secondaryStatus && `舒張壓${statusLabels[r.secondaryStatus]}`,
  ]
    .filter(Boolean)
    .join('、');
}

/** 達到醫師交代的標準，用實心紅底和一般的「超出參考範圍」區別 */
const UrgentTag = () => (
  <span className="my-0.5 inline-block bg-danger px-1.5 text-sm font-bold text-white">需立即處理</span>
);

type Change = (r: HealthRecord) => void;

/** onEdit 與 onDelete 一起提供；列印用的表格不提供 */
export function HealthTable({
  records,
  onEdit,
  onDelete,
}: {
  records: HealthRecord[];
  onEdit?: Change;
  onDelete?: Change;
}) {
  const { role, memberId } = useFamily();
  if (records.length === 0) return <p>還沒有健康數值。</p>;
  return (
    <DataTable
      rows={records}
      rowKey={(r) => r.id}
      label="健康數值"
      columns={[
        { label: '時間', cell: (r) => momentLabel(r.measuredAt), phone: 'title', className: 'whitespace-nowrap' },
        { label: '項目', cell: (r) => healthTypes[r.type].label, phone: 'inline', className: 'whitespace-nowrap' },
        {
          label: '數值',
          phone: 'inline',
          cell: (r) => (
            <>
              <strong className={`whitespace-nowrap ${isFlagged(r) ? 'text-danger' : ''}`}>{healthValue(r)}</strong>
              {onEdit && (
                <Revisions
                  revisions={r.revisions}
                  describe={(b) => `${healthValue({ ...b, type: r.type })}（${momentLabel(b.measuredAt)}）`}
                />
              )}
            </>
          ),
        },
        {
          label: '判讀',
          phone: 'inline',
          cell: (r) =>
            (r.isUrgent || isFlagged(r)) && (
              <>
                {r.isUrgent && <UrgentTag />} {isFlagged(r) && <Tag tone="danger">{flagText(r)}</Tag>}
                {r.handledNote && <span className="mt-1 block">處理方式：{r.handledNote}</span>}
              </>
            ),
        },
        onDelete !== undefined && {
          label: '處理',
          cell: (r) =>
            (role === 'PRIMARY' || r.createdById === memberId) && (
              <span className="flex">
                <Button variant="quiet" onClick={() => onEdit?.(r)}>
                  更正
                </Button>
                <Button variant="danger" onClick={() => onDelete(r)}>
                  刪除
                </Button>
              </span>
            ),
        },
      ]}
    />
  );
}

export function HealthDialog({
  elderId,
  record,
  initialType = record?.type ?? 'BLOOD_PRESSURE',
  onSaved,
  onClose,
}: {
  elderId: string;
  /** 要更正的紀錄；沒有就是新增 */
  record?: HealthRecord;
  initialType?: HealthType;
  onSaved?: (type: HealthType) => void;
  onClose: () => void;
}) {
  const { base } = useFamily();
  const [type, setType] = useState(initialType);
  const isPressure = type === 'BLOOD_PRESSURE';
  const at = record?.measuredAt ?? new Date();
  const number = (v: string | undefined) => (v ? Number(v) : undefined);
  return (
    <FormDialog
      title={record ? '更正健康數值' : '新增健康數值'}
      submitLabel={record ? '儲存更正' : '儲存數值'}
      done={record ? '數值已更正' : '數值已儲存'}
      onClose={onClose}
      onSubmit={({ value, secondaryValue, date = '', time = '' }) =>
        api(`${base}/health-records${record ? `/${record.id}` : ''}`, record ? 'PUT' : 'POST', {
          ...(!record && { elderId, type }),
          value: number(value),
          secondaryValue: number(secondaryValue),
          measuredAt: toTimestamp(date, time),
        }).then(() => onSaved?.(type))
      }
    >
      {record ? (
        <p>原本的內容會留在修改紀錄。項目選錯時，請刪除後重新新增。</p>
      ) : (
        <SelectField
          name="type"
          label="項目"
          options={typeOptions}
          defaultValue={type}
          onChange={(v) => setType(v as HealthType)}
        />
      )}
      <TextField
        name="value"
        label={`${isPressure ? '收縮壓' : healthTypes[type].label}（${healthTypes[type].unit}）`}
        type="number"
        step="any"
        inputMode="decimal"
        defaultValue={record?.value}
      />
      {isPressure && (
        <TextField
          name="secondaryValue"
          label="舒張壓（mmHg）"
          type="number"
          inputMode="decimal"
          defaultValue={record?.secondaryValue ?? undefined}
        />
      )}
      <div className="grid gap-3 min-[420px]:grid-cols-2">
        <TextField
          name="date"
          errorName="measuredAt"
          label="日期"
          type="date"
          defaultValue={toDate(at)}
          max={today()}
        />
        <TextField name="time" label="時間" type="time" defaultValue={toTime(at)} />
      </div>
    </FormDialog>
  );
}

export function DeleteHealthDialog({ record: r, onClose }: { record: HealthRecord; onClose: () => void }) {
  const { base } = useFamily();
  return (
    <FormDialog
      title="刪除這筆數值？"
      submitLabel="刪除數值"
      done="數值已刪除"
      danger
      onClose={onClose}
      onSubmit={() => api(`${base}/health-records/${r.id}`, 'DELETE')}
    >
      <p>
        {momentLabel(r.measuredAt)}　{healthTypes[r.type].label}　{healthValue(r)}
      </p>
      <p>刪除後無法復原。</p>
    </FormDialog>
  );
}

/** 長輩頁的健康數值：各項最新值、趨勢圖與紀錄表 */
export function HealthPanel({ elder }: { elder: ElderDetail }) {
  const latest = (t: HealthType) => elder.health.find((r) => r.type === t);
  const [type, setType] = useState<HealthType>(() => elder.health[0]?.type ?? 'BLOOD_PRESSURE');
  const [days, setDays] = useState('30');
  const [isAdding, setAdding] = useState(false);
  const [editing, setEditing] = useState<HealthRecord | null>(null);
  const [deleting, setDeleting] = useState<HealthRecord | null>(null);

  const { records, value, secondary } = useMemo(() => {
    const from = days && addDays(today(), 1 - Number(days));
    const list = elder.health.filter((r) => r.type === type && toDate(r.measuredAt) >= from);
    const oldestFirst = [...list].reverse();
    return {
      records: list,
      value: oldestFirst.map((r) => ({ id: r.id, at: r.measuredAt, value: r.value, status: r.valueStatus })),
      secondary: oldestFirst.flatMap((r) =>
        r.secondaryValue === null
          ? []
          : [{ id: r.id, at: r.measuredAt, value: r.secondaryValue, status: r.secondaryStatus }],
      ),
    };
  }, [elder.health, type, days]);

  const { label, unit } = healthTypes[type];
  const isPressure = type === 'BLOOD_PRESSURE';
  const reference = elder.healthReference[type];
  const flagged = records.filter(isFlagged).length;

  return (
    <Card
      title="健康數值"
      action={
        <Button variant="primary" onClick={() => setAdding(true)}>
          <Plus size={20} aria-hidden />
          新增數值
        </Button>
      }
    >
      <div
        className="mb-5 grid grid-cols-2 border-t border-l border-rule bg-white sm:grid-cols-3 xl:grid-cols-6"
        role="group"
        aria-label="選擇要查看的項目"
      >
        {healthOrder.map((t) => {
          const r = latest(t);
          const alert = r && isFlagged(r);
          const Icon = healthIcons[t];
          return (
            <button
              key={t}
              type="button"
              aria-pressed={t === type}
              onClick={() => setType(t)}
              className={`flex flex-col items-start border-r border-b border-rule px-3.5 py-3 text-left transition-colors ${
                t === type ? 'bg-white shadow-[inset_0_-4px_0_var(--color-accent)]' : 'hover:bg-brand-tint'
              }`}
            >
              <span className="flex items-center gap-1.5 text-sm text-soft">
                <Icon size={18} aria-hidden />
                {healthTypes[t].label}
              </span>
              <span className={r ? `text-lg font-bold ${alert ? 'text-danger' : ''}` : 'text-soft'}>
                {r ? healthValue(r) : '尚無紀錄'}
              </span>
              {r?.isUrgent && <UrgentTag />}
              {alert && <Tag tone="danger">{flagText(r)}</Tag>}
            </button>
          );
        })}
      </div>

      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold">{label}趨勢</h3>
          <p className={flagged ? 'font-semibold text-danger' : 'text-soft'}>
            {records.length} 筆紀錄
            {reference && (flagged ? `，${flagged} 筆超出參考範圍` : records.length ? '，都在參考範圍內' : '')}
          </p>
        </div>
        <FilterSelect
          label="顯示期間"
          value={days}
          options={[
            ['7', '最近 7 天'],
            ['30', '最近 30 天'],
            ['90', '最近 90 天'],
            ['', '全部'],
          ]}
          onChange={setDays}
        />
      </div>

      {records.length === 0 ? (
        <p className="mb-4">這段期間沒有{label}紀錄。</p>
      ) : (
        <div className="space-y-5">
          <div className={isPressure ? 'grid grid-cols-1 gap-x-8 gap-y-5 xl:grid-cols-2' : ''}>
            <TrendChart title={isPressure ? '收縮壓' : label} unit={unit} points={value} range={reference?.value} />
            {isPressure && <TrendChart title="舒張壓" unit={unit} points={secondary} range={reference?.secondary} />}
          </div>
          {reference && (
            <p className="flex flex-wrap items-center gap-x-5 text-sm text-soft">
              <span>
                <span className="mr-1.5 inline-block size-3 rounded-full bg-chart" />
                參考範圍內
              </span>
              <span>
                <span className="mr-2 inline-block size-2.5 rotate-45 bg-danger" />
                超出參考範圍
              </span>
            </p>
          )}
          <details>
            <summary className="min-h-11 font-semibold text-brand">查看每一筆紀錄</summary>
            <HealthTable records={records} onEdit={setEditing} onDelete={setDeleting} />
          </details>
        </div>
      )}

      {reference ? (
        <p className="mt-4 text-sm text-soft">
          參考範圍：
          {isPressure
            ? `收縮壓 ${rangeLabel(reference.value, unit)}、舒張壓 ${rangeLabel(reference.secondary!, unit)}`
            : rangeLabel(reference.value, unit)}
          。這是成人的一般範圍，紅色只是提醒，不是診斷；醫師有另外交代時，以醫師的目標為準。
        </p>
      ) : (
        <p className="mt-4 text-sm text-soft">體重沒有設定參考範圍。如果短時間內明顯變化，請告訴醫師。</p>
      )}

      {isAdding && (
        <HealthDialog elderId={elder.id} initialType={type} onSaved={setType} onClose={() => setAdding(false)} />
      )}
      {editing && <HealthDialog elderId={elder.id} record={editing} onClose={() => setEditing(null)} />}
      {deleting && <DeleteHealthDialog record={deleting} onClose={() => setDeleting(null)} />}
    </Card>
  );
}
