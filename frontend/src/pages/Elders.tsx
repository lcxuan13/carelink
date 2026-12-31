import { Plus } from 'lucide-react';
import { useState } from 'react';
import { FormDialog, SelectField, TextArea, TextField } from '../components/form';
import { type Column, DataTable } from '../components/Table';
import { Button, ButtonLink, Empty, Loaded, PageHeader } from '../components/ui';
import { api } from '../lib/api';
import { age, today } from '../lib/date';
import { useElders, useFamily } from '../lib/hooks';
import { cities } from '../lib/labels';
import type { Elder } from '../types';

export function ElderDialog({ elder, onClose }: { elder?: Elder; onClose: () => void }) {
  const { base } = useFamily();
  return (
    <FormDialog
      title={elder ? '編輯長輩資料' : '新增長輩'}
      submitLabel="儲存資料"
      done="長輩資料已儲存"
      onClose={onClose}
      onSubmit={({ all: _all, ...values }) =>
        api(`${base}/elders${elder ? `/${elder.id}` : ''}`, elder ? 'PUT' : 'POST', values)
      }
    >
      <TextField name="name" label="姓名或暱稱" defaultValue={elder?.name} />
      <TextField name="birthDate" label="生日" type="date" max={today()} defaultValue={elder?.birthDate.slice(0, 10)} />
      <SelectField
        name="city"
        label="居住縣市（用來找附近的喘息機構）"
        options={[['', '未填寫'], ...cities.map((c): [string, string] => [c, c])]}
        defaultValue={elder?.city ?? ''}
      />
      <TextField name="chronicConditions" label="慢性病史" defaultValue={elder?.chronicConditions ?? ''} />
      <TextField name="allergies" label="過敏" defaultValue={elder?.allergies ?? ''} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField name="emergencyContactName" label="緊急聯絡人" defaultValue={elder?.emergencyContactName ?? ''} />
        <TextField
          name="emergencyContactPhone"
          label="聯絡電話"
          type="tel"
          defaultValue={elder?.emergencyContactPhone ?? ''}
        />
      </div>
      <TextArea name="notes" label="照護注意事項" defaultValue={elder?.notes ?? ''} />
    </FormDialog>
  );
}

/** 過敏一律用螢光筆標出來，沒有填寫也要看得到 */
export const Allergies = ({ value, ask }: { value: string | null; ask?: boolean }) => (
  <span className="marked">{value ?? (ask ? '未填寫，請向家屬確認' : '未填寫')}</span>
);

const elderColumns: Column<Elder>[] = [
  { label: '姓名', cell: (e) => <strong>{e.name}</strong>, phone: 'title', className: 'whitespace-nowrap' },
  { label: '年齡', cell: (e) => `${age(e.birthDate)} 歲`, className: 'whitespace-nowrap' },
  { label: '慢性病史', cell: (e) => e.chronicConditions ?? '未填寫' },
  { label: '過敏', cell: (e) => <Allergies value={e.allergies} />, className: 'min-w-24' },
  { label: '注意事項', cell: (e) => e.notes ?? '無' },
  {
    label: '緊急聯絡',
    cell: (e) => [e.emergencyContactName, e.emergencyContactPhone].filter(Boolean).join(' ') || '未填寫',
  },
  {
    label: '處理',
    cell: (e) => (
      <ButtonLink to={`/elders/${e.id}`}>
        查看資料<span className="sr-only">{e.name}</span>
      </ButtonLink>
    ),
    className: 'whitespace-nowrap',
  },
];

export function Elders() {
  const { role } = useFamily();
  const elders = useElders();
  const [isAdding, setAdding] = useState(false);
  const addButton = role === 'PRIMARY' && (
    <Button variant="primary" onClick={() => setAdding(true)}>
      <Plus size={20} aria-hidden />
      新增長輩
    </Button>
  );
  return (
    <>
      <PageHeader title="長輩">{addButton}</PageHeader>
      <Loaded query={elders}>
        {(list) =>
          list.length === 0 ? (
            <Empty>還沒有長輩資料。</Empty>
          ) : (
            <DataTable columns={elderColumns} rows={list} rowKey={(e) => e.id} label="長輩" />
          )
        }
      </Loaded>
      {isAdding && <ElderDialog onClose={() => setAdding(false)} />}
    </>
  );
}
