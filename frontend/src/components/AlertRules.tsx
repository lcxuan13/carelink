import { Phone, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api';
import { momentLabel } from '../lib/date';
import { useAction, useFamily } from '../lib/hooks';
import { healthOrder, healthTypes, healthValue } from '../lib/labels';
import type { AlertRule, Elder, ElderDetail, HealthType, Incident, UrgentRecord } from '../types';
import { FormDialog, TextArea, TextField } from './form';
import { DataTable } from './Table';
import { Button, Card } from './ui';

const types = healthOrder.filter((t) => t !== 'WEIGHT');

/** 例如「180 以上或 90 以下」，含界線本身 */
const boundText = (low: number | null, high: number | null) =>
  [high !== null && `${high} 以上`, low !== null && `${low} 以下`].filter(Boolean).join('或');

function ruleText(r: AlertRule) {
  if (r.type !== 'BLOOD_PRESSURE') return boundText(r.low, r.high);
  const [upper, lower] = [boundText(r.low, r.high), boundText(r.secondaryLow, r.secondaryHigh)];
  return [upper && `收縮壓 ${upper}`, lower && `舒張壓 ${lower}`].filter(Boolean).join('；');
}

function RuleDialog({ elder, type, onClose }: { elder: ElderDetail; type: HealthType; onClose: () => void }) {
  const { base } = useFamily();
  const action = useAction();
  const rule = elder.alertRules.find((r) => r.type === type);
  const url = `${base}/elders/${elder.id}/alert-rules/${type}`;
  const { label, unit } = healthTypes[type];
  const isPressure = type === 'BLOOD_PRESSURE';
  const number = (v: string | undefined) => (v ? Number(v) : null);
  const field = (name: 'low' | 'high' | 'secondaryLow' | 'secondaryHigh', text: string) => (
    <TextField
      name={name}
      label={text}
      type="number"
      step="any"
      inputMode="decimal"
      defaultValue={rule?.[name] ?? ''}
    />
  );
  return (
    <FormDialog
      title={`${label}：需立即處理的標準`}
      submitLabel="儲存標準"
      done="標準已儲存"
      onClose={onClose}
      onSubmit={({ low, high, secondaryLow, secondaryHigh, orderedBy }) =>
        api(url, 'PUT', {
          low: number(low),
          high: number(high),
          secondaryLow: number(secondaryLow),
          secondaryHigh: number(secondaryHigh),
          orderedBy,
        })
      }
    >
      <p>
        請填寫醫師交代的數字（{unit}），沒有交代的欄位留空。系統不提供建議值。儲存之後新增的數值才會依這個標準判斷。
      </p>
      <div className="grid gap-3 min-[420px]:grid-cols-2">
        {field('high', `${isPressure ? '收縮壓' : ''}多少以上`)}
        {field('low', `${isPressure ? '收縮壓' : ''}多少以下`)}
        {isPressure && field('secondaryHigh', '舒張壓多少以上')}
        {isPressure && field('secondaryLow', '舒張壓多少以下')}
      </div>
      <TextField
        name="orderedBy"
        label="由哪位醫師或院所交代"
        maxLength={50}
        defaultValue={rule?.orderedBy}
        placeholder="例如：○○診所 林醫師"
      />
      {rule && (
        <Button
          variant="danger"
          disabled={action.isPending}
          onClick={() => action.mutate({ run: () => api(url, 'DELETE'), done: '標準已清除' }, { onSuccess: onClose })}
        >
          清除這項標準
        </Button>
      )}
    </FormDialog>
  );
}

/** 長輩頁：每個項目「需立即處理」的標準 */
export function AlertRules({ elder }: { elder: ElderDetail }) {
  const isPrimary = useFamily().role === 'PRIMARY';
  const [editing, setEditing] = useState<HealthType | null>(null);
  return (
    <Card title="需立即處理的標準">
      <p className="mb-3 text-sm text-soft">
        請依醫師的交代填寫。新數值達到標準時，會顯示在「今天」最上方；沒有填寫的項目不會提醒。
      </p>
      <DataTable
        rows={types.map((type) => ({ type, rule: elder.alertRules.find((r) => r.type === type) }))}
        rowKey={(r) => r.type}
        label="需立即處理的標準"
        columns={[
          {
            label: '項目',
            cell: (r) => <strong>{healthTypes[r.type].label}</strong>,
            phone: 'title',
            className: 'w-24 whitespace-nowrap',
          },
          {
            label: '達到多少要處理',
            cell: ({ type, rule }) =>
              rule ? `${ruleText(rule)} ${healthTypes[type].unit}` : <span className="text-soft">尚未設定</span>,
          },
          { label: '由誰交代', cell: (r) => r.rule?.orderedBy },
          isPrimary && {
            label: '處理',
            cell: ({ type, rule }) => (
              <Button
                variant="quiet"
                aria-label={`${rule ? '修改' : '設定'}${healthTypes[type].label}的標準`}
                onClick={() => setEditing(type)}
              >
                {rule ? '修改' : '設定'}
              </Button>
            ),
            className: 'w-24',
          },
        ]}
      />
      {editing && <RuleDialog elder={elder} type={editing} onClose={() => setEditing(null)} />}
    </Card>
  );
}

const callClass =
  'inline-flex min-h-12 items-center gap-2 rounded-xs border border-danger bg-white px-4 font-semibold text-danger';

/** 聯絡家屬與 119 的按鈕 */
export function CallLinks({ elder }: { elder: Pick<Elder, 'emergencyContactName' | 'emergencyContactPhone'> }) {
  return (
    <>
      {elder.emergencyContactPhone && (
        <a className={callClass} href={`tel:${elder.emergencyContactPhone}`}>
          <Phone size={20} aria-hidden />
          <span>
            聯絡{elder.emergencyContactName ?? '緊急聯絡人'}{' '}
            <span className="whitespace-nowrap">{elder.emergencyContactPhone}</span>
          </span>
        </a>
      )}
      <a className={callClass} href="tel:119">
        <Phone size={20} aria-hidden />
        撥打 119
      </a>
    </>
  );
}

/** 寫下怎麼處理的，其他家人與居服員都看得到 */
function HandledDialog({ title, path, onClose }: { title: string; path: string; onClose: () => void }) {
  return (
    <FormDialog
      title="標示為已處理"
      submitLabel="已處理"
      done="已標示為處理完成"
      onClose={onClose}
      onSubmit={({ note }) => api(path, 'POST', { note })}
    >
      <p className="break-words">{title}</p>
      <TextArea
        name="note"
        label="怎麼處理的（選填）"
        maxLength={200}
        rows={2}
        placeholder="例如：已打電話問診所，明天帶去看"
      />
      <p className="text-sm text-soft">其他家人和居服員都看得到，下一個人就知道要接著做什麼。</p>
    </FormDialog>
  );
}

/** 居服員回報的異常，直到家屬按下已處理 */
export function Incidents({ incidents }: { incidents: Incident[] }) {
  const { base, role } = useFamily();
  const [handling, setHandling] = useState<Incident | null>(null);
  if (incidents.length === 0) return null;
  const isCaregiver = role === 'CAREGIVER';
  return (
    <section role="alert" className="mb-6 border border-danger bg-danger-tint p-4 sm:p-5">
      <h2 className="flex items-center gap-2 text-danger">
        <TriangleAlert size={24} aria-hidden />
        {isCaregiver ? '已回報的異常，等家屬處理' : '居服員回報異常'}
      </h2>
      <ul className="divide-y divide-danger/30">
        {incidents.map((r) => (
          <li key={r.id} className="space-y-2 py-3">
            <p className="text-lg font-bold break-words whitespace-pre-wrap">
              {r.elder.name}　{r.content}
            </p>
            <p>
              {momentLabel(r.occurredAt)}・{r.createdBy.user.displayName}回報
            </p>
            <div className="flex flex-wrap gap-3">
              <CallLinks elder={r.elder} />
              {!isCaregiver && (
                <Button aria-label={`已處理：${r.elder.name}的異常`} onClick={() => setHandling(r)}>
                  已處理
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {handling && (
        <HandledDialog
          title={`${handling.elder.name}　${handling.content}`}
          path={`${base}/care-logs/${handling.id}/handled`}
          onClose={() => setHandling(null)}
        />
      )}
    </section>
  );
}

/** 「今天」最上方的提醒，直到家屬按下已處理 */
export function UrgentAlerts({ alerts }: { alerts: UrgentRecord[] }) {
  const { base, role } = useFamily();
  const [handling, setHandling] = useState<UrgentRecord | null>(null);
  if (alerts.length === 0) return null;
  return (
    <section role="alert" className="mb-6 border border-danger bg-danger-tint p-4 sm:p-5">
      <h2 className="flex items-center gap-2 text-danger">
        <TriangleAlert size={24} aria-hidden />
        需立即處理
      </h2>
      <ul className="divide-y divide-danger/30">
        {alerts.map((r) => (
          <li key={r.id} className="space-y-2 py-3">
            <p className="text-lg font-bold">
              {r.elder.name}　{healthTypes[r.type].label} {healthValue(r)}
            </p>
            <p>
              {momentLabel(r.measuredAt)}・{r.createdByName}記錄
            </p>
            <div className="flex flex-wrap gap-3">
              <CallLinks elder={r.elder} />
              {role !== 'CAREGIVER' && (
                <Button
                  aria-label={`已處理：${r.elder.name}${healthTypes[r.type].label}`}
                  onClick={() => setHandling(r)}
                >
                  已處理
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      <p className="text-sm">數值達到家屬依醫師交代設定的標準。這不是診斷；情況緊急時請直接撥打 119。</p>
      {handling && (
        <HandledDialog
          title={`${handling.elder.name}　${healthTypes[handling.type].label} ${healthValue(handling)}`}
          path={`${base}/health-records/${handling.id}/handled`}
          onClose={() => setHandling(null)}
        />
      )}
    </section>
  );
}
