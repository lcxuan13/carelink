import { Plus } from 'lucide-react';
import { useState } from 'react';
import { FormDialog, SelectField, TextField } from '../components/form';
import { DataTable } from '../components/Table';
import { Button, Empty, Loaded, PageHeader, Tag } from '../components/ui';
import { api } from '../lib/api';
import { momentLabel } from '../lib/date';
import { useAction, useElders, useFamily, useGet } from '../lib/hooks';
import type { Supply } from '../types';

function SupplyDialog({ supply, onClose }: { supply?: Supply; onClose: () => void }) {
  const { base } = useFamily();
  const elders = useElders().data ?? [];
  const number = (v: string | undefined) => (v ? Number(v) : undefined);
  return (
    <FormDialog
      title={supply ? '編輯耗材' : '新增耗材'}
      submitLabel="儲存耗材"
      done="耗材已儲存"
      onClose={onClose}
      onSubmit={({ elderId, name, specification, unit, quantity, reorderThreshold }) =>
        api(`${base}/supplies${supply ? `/${supply.id}` : ''}`, supply ? 'PUT' : 'POST', {
          elderId,
          name,
          specification,
          unit,
          ...(!supply
            ? { quantity: number(quantity) }
            : // 沒改數量就不送，避免蓋掉別人剛補的貨
              number(quantity) !== supply.quantity && {
                quantity: number(quantity) ?? null,
                previousQuantity: supply.quantity,
              }),
          reorderThreshold: number(reorderThreshold),
        })
      }
    >
      <TextField name="name" label="名稱" defaultValue={supply?.name} placeholder="例如：造口袋" />
      <SelectField
        name="elderId"
        label="長輩"
        options={elders.map((e) => [e.id, e.name])}
        defaultValue={supply?.elderId}
      />
      <div className="grid gap-3 min-[420px]:grid-cols-2">
        <TextField
          name="specification"
          label="規格"
          defaultValue={supply?.specification ?? ''}
          placeholder="例如：57mm"
        />
        <TextField name="unit" label="單位" defaultValue={supply?.unit ?? '片'} />
        <TextField name="quantity" label="目前數量" type="number" min={0} defaultValue={supply?.quantity ?? 0} />
        <TextField
          name="reorderThreshold"
          label="剩多少要補貨"
          type="number"
          min={0}
          defaultValue={supply?.reorderThreshold ?? 5}
        />
      </div>
    </FormDialog>
  );
}

export const isLow = (s: Supply) => s.quantity <= s.reorderThreshold || s.lowReportedAt !== null;

type Dialog = { kind: 'new' } | { kind: 'edit' | 'restock' | 'delete'; supply: Supply };

export function Supplies() {
  const { base } = useFamily();
  const supplies = useGet<Supply[]>(`${base}/supplies`);
  const action = useAction();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const close = () => setDialog(null);
  return (
    <>
      <PageHeader title="耗材">
        <Button variant="primary" onClick={() => setDialog({ kind: 'new' })}>
          <Plus size={20} aria-hidden />
          新增耗材
        </Button>
      </PageHeader>
      <Loaded query={supplies}>
        {(list) =>
          list.length === 0 ? (
            <Empty>還沒有耗材資料。</Empty>
          ) : (
            <DataTable
              rows={list}
              rowKey={(s) => s.id}
              label="耗材"
              columns={[
                { label: '品名', cell: (s) => <strong>{s.name}</strong>, phone: 'title' },
                { label: '規格', cell: (s) => s.specification },
                { label: '長輩', cell: (s) => s.elder.name, className: 'whitespace-nowrap' },
                {
                  label: '剩餘',
                  cell: (s) => (
                    <strong className={`text-lg tabular-nums ${isLow(s) ? 'text-danger' : ''}`}>
                      {s.quantity} {s.unit}
                    </strong>
                  ),
                  className: 'whitespace-nowrap',
                },
                {
                  label: '剩多少時提醒',
                  cell: (s) => `${s.reorderThreshold} ${s.unit}`,
                  className: 'whitespace-nowrap',
                },
                {
                  label: '狀態',
                  cell: (s) => (
                    <>
                      {isLow(s) ? <Tag tone="danger">需要補貨</Tag> : '存量足夠'}
                      {s.lowReportedAt && (
                        <span className="block text-sm text-soft">
                          居服員於 {momentLabel(s.lowReportedAt)} 回報快沒了
                        </span>
                      )}
                    </>
                  ),
                },
                {
                  label: '處理',
                  cell: (s) => (
                    <span className="flex flex-wrap items-center gap-x-1 gap-y-1">
                      <Button
                        disabled={s.quantity === 0 || action.isPending}
                        aria-label={`${s.name}用掉 1 ${s.unit}`}
                        onClick={() =>
                          action.mutate({ run: () => api(`${base}/supplies/${s.id}/adjust`, 'POST', { delta: -1 }) })
                        }
                      >
                        用掉 1
                      </Button>
                      <Button onClick={() => setDialog({ kind: 'restock', supply: s })}>補貨</Button>
                      <Button variant="quiet" onClick={() => setDialog({ kind: 'edit', supply: s })}>
                        編輯
                      </Button>
                      <Button variant="danger" onClick={() => setDialog({ kind: 'delete', supply: s })}>
                        刪除
                      </Button>
                    </span>
                  ),
                },
              ]}
            />
          )
        }
      </Loaded>
      {dialog?.kind === 'new' && <SupplyDialog onClose={close} />}
      {dialog?.kind === 'edit' && <SupplyDialog supply={dialog.supply} onClose={close} />}
      {dialog?.kind === 'restock' && (
        <FormDialog
          title={`補貨：${dialog.supply.name}`}
          submitLabel="加入存量"
          done="存量已更新"
          onClose={close}
          onSubmit={({ delta }) =>
            api(`${base}/supplies/${dialog.supply.id}/adjust`, 'POST', { delta: Math.abs(Number(delta)) })
          }
        >
          <TextField name="delta" label={`增加數量（${dialog.supply.unit}）`} type="number" min={1} defaultValue={10} />
        </FormDialog>
      )}
      {dialog?.kind === 'delete' && (
        <FormDialog
          title={`刪除${dialog.supply.name}？`}
          submitLabel="刪除耗材"
          done="耗材已刪除"
          danger
          onClose={close}
          onSubmit={() => api(`${base}/supplies/${dialog.supply.id}`, 'DELETE')}
        >
          <p>刪除後無法復原。</p>
        </FormDialog>
      )}
    </>
  );
}
