import { useState } from 'react';
import { api, ApiError } from '../lib/api';
import { momentLabel, toDate, today, toTime, toTimestamp } from '../lib/date';
import { useAction, useFamily } from '../lib/hooks';
import { doseResultLabels, remindedLabel } from '../lib/labels';
import type { Dose, DoseEntry, DoseResult } from '../types';
import { FormDialog, type Options, SelectField, TextField } from './form';
import { Button } from './ui';

const resultOptions: Options = [
  ['TAKEN', '已服用'],
  ['REFUSED', '拒服'],
  ['HELD', '暫停（依醫師交代）'],
  ['NOT_TAKEN', '未服'],
];

const caregiverOptions: Options = [
  ['TAKEN', remindedLabel],
  ['REFUSED', '拒服'],
  ['NOT_TAKEN', '未服'],
];

/** 還要登記的劑次；喘息期間由機構照顧，不算待辦 */
export const isOpen = (d: DoseEntry) => !d.record && d.status !== 'RESPITE';

/** 例如「已服用（實際 08:10）」「拒服（說會反胃）」 */
export function doseResultText(d: DoseEntry) {
  if (!d.record) return d.status === 'RESPITE' ? '喘息期間' : '沒有登記';
  const { takenAt, reason, by } = d.record;
  const label =
    d.status === 'TAKEN' && by.role === 'CAREGIVER' ? remindedLabel : doseResultLabels[d.status as DoseResult];
  const actual = takenAt && (toDate(takenAt) === d.date ? toTime(takenAt) : momentLabel(takenAt));
  const detail = actual ? `實際 ${actual}` : reason;
  return detail ? `${label}（${detail}）` : label;
}

/** 登記或更正一劑藥的結果 */
export function DoseDialog({ dose: d, onClose }: { dose: Dose; onClose: () => void }) {
  const { base, role } = useFamily();
  const action = useAction();
  const [result, setResult] = useState<string>(d.record ? d.status : 'TAKEN');
  const taken = d.record?.takenAt ?? new Date();
  // 事後補登時不帶入現在的時間，以免記成現在才吃
  const isLate = !d.record && d.status === 'MISSED';
  const url = `${base}/medications/${d.medicationId}/doses`;
  return (
    <FormDialog
      title={d.record ? '更正服藥登記' : '登記服藥結果'}
      submitLabel={d.record ? '儲存更正' : '登記'}
      done={d.record ? '登記已更正' : '已登記'}
      onClose={onClose}
      onSubmit={async ({ reason, takenDate = '', takenTime = '', confirm }) => {
        if (result === 'TAKEN' && !takenTime)
          throw new ApiError(400, '還有欄位沒有填。', { takenTime: '請填寫實際服用的時間' });
        await api(url, d.record ? 'PUT' : 'POST', {
          date: d.date,
          time: d.time,
          result,
          ...(result === 'TAKEN' ? { takenAt: toTimestamp(takenDate, takenTime) } : { reason }),
          confirmEarly: confirm === 'on',
        });
      }}
    >
      <p>
        {d.elder.name}・{d.name}，{d.dosage}
        <br />
        排定時間：<strong>{d.time}</strong>
      </p>
      <SelectField
        name="result"
        label="結果"
        options={role === 'CAREGIVER' ? caregiverOptions : resultOptions}
        defaultValue={result}
        onChange={setResult}
      />
      {result === 'TAKEN' ? (
        <div className="grid gap-3 min-[420px]:grid-cols-2">
          <TextField
            name="takenDate"
            errorName="takenAt"
            label="實際服用日期"
            type="date"
            defaultValue={toDate(taken)}
            max={today()}
          />
          <TextField name="takenTime" label="實際服用時間" type="time" defaultValue={isLate ? '' : toTime(taken)} />
          {isLate && <p className="text-sm text-soft min-[420px]:col-span-2">請填當時吃藥的時間，不是現在的時間。</p>}
        </div>
      ) : (
        <TextField
          name="reason"
          label="原因（選填）"
          maxLength={200}
          defaultValue={d.record?.reason ?? ''}
          placeholder={result === 'HELD' ? '例如：醫師交代檢查前先停' : '例如：說會反胃，不想吃'}
        />
      )}
      {d.record && (
        <Button
          variant="danger"
          disabled={action.isPending}
          onClick={() =>
            action.mutate(
              { run: () => api(`${url}/undo`, 'POST', { date: d.date, time: d.time }), done: '已取消登記' },
              { onSuccess: onClose },
            )
          }
        >
          取消這次登記
        </Button>
      )}
    </FormDialog>
  );
}
