import { PenLine } from 'lucide-react';
import { useState } from 'react';
import {
  FilterSelect,
  FormDialog,
  inputClass,
  type Options,
  SelectField,
  TextArea,
  TextField,
} from '../components/form';
import { type Column, DataTable, Facts } from '../components/Table';
import { Button, Empty, Loaded, PageHeader, Pager, Tag } from '../components/ui';
import { api, query } from '../lib/api';
import { momentLabel, today, toDate, toTime, toTimestamp } from '../lib/date';
import { useElders, useFamily, useGet } from '../lib/hooks';
import { logTypeLabels } from '../lib/labels';
import type { CareLog, Paged } from '../types';

const typeOptions = Object.entries(logTypeLabels) as Options;
/** 異常由居服員用「回報異常」建立，不在寫日誌的選單 */
const writableTypes = typeOptions.filter(([type]) => type !== 'INCIDENT');

const logColumns: Record<'at' | 'elder' | 'type' | 'content' | 'by', Column<CareLog>> = {
  at: { label: '時間', cell: (l) => momentLabel(l.occurredAt), phone: 'title', className: 'whitespace-nowrap' },
  elder: { label: '長輩', cell: (l) => l.elder.name, phone: 'inline', className: 'whitespace-nowrap' },
  type: {
    label: '類型',
    cell: (l) => <span className={l.type === 'INCIDENT' ? 'font-bold text-danger' : ''}>{logTypeLabels[l.type]}</span>,
    phone: 'inline',
    className: 'whitespace-nowrap',
  },
  content: {
    label: '內容',
    cell: (l) => (
      <>
        <span className="whitespace-pre-wrap">{l.content}</span>
        {l.type === 'INCIDENT' && (
          <span className="mt-1 block">
            {l.handledAt ? (
              <>
                <Tag tone="done">家屬已於 {momentLabel(l.handledAt)} 處理</Tag>
                {l.handledNote && <span className="mt-1 block">處理方式：{l.handledNote}</span>}
              </>
            ) : (
              <Tag tone="danger">等家屬處理</Tag>
            )}
          </span>
        )}
      </>
    ),
    phone: 'full',
    className: 'w-full',
  },
  by: { label: '記錄者', cell: (l) => l.createdBy.user.displayName, phone: 'inline', className: 'whitespace-nowrap' },
};

/** 日誌表格。只有一位長輩的頁面用 hideElder，不重複寫名字 */
export const LogTable = ({
  logs,
  hideElder,
  action,
}: {
  logs: CareLog[];
  hideElder?: boolean;
  action?: (log: CareLog) => React.ReactNode;
}) => (
  <DataTable
    columns={[
      logColumns.at,
      !hideElder && logColumns.elder,
      logColumns.type,
      logColumns.content,
      logColumns.by,
      action !== undefined && { label: '處理', cell: action },
    ]}
    rows={logs}
    rowKey={(l) => l.id}
    label="日誌"
  />
);

/** 給醫師看的內容：離開前紀錄只留下和平常不同的項目與補充 */
export function notableLogs(logs: CareLog[]) {
  return logs.flatMap((l) => {
    if (l.type !== 'HANDOVER') return l;
    const content = l.content
      .split('\n')
      .filter((line) => !line.endsWith('：和平常一樣'))
      .join('\n');
    return content ? { ...l, content } : [];
  });
}

export function LogDialog({ log, onClose }: { log?: CareLog; onClose: () => void }) {
  const { base } = useFamily();
  const elders = useElders().data ?? [];
  const at = log?.occurredAt ?? new Date();
  return (
    <FormDialog
      title={log ? '編輯日誌' : '寫日誌'}
      submitLabel="儲存日誌"
      done="日誌已儲存"
      onClose={onClose}
      onSubmit={({ elderId, type = log?.type, content, date = '', time = '' }) =>
        api(`${base}/care-logs${log ? `/${log.id}` : ''}`, log ? 'PUT' : 'POST', {
          elderId,
          type,
          content,
          occurredAt: toTimestamp(date, time),
        })
      }
    >
      <SelectField
        name="elderId"
        label="長輩"
        options={elders.map((e) => [e.id, e.name])}
        defaultValue={log?.elderId}
      />
      {log?.type !== 'INCIDENT' && (
        <SelectField name="type" label="類型" options={writableTypes} defaultValue={log?.type} />
      )}
      <TextArea name="content" label="內容" defaultValue={log?.content} maxLength={1000} />
      <div className="grid gap-3 min-[420px]:grid-cols-2">
        <TextField
          name="date"
          errorName="occurredAt"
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

const noFilter = { elderId: '', type: '', from: '', to: '' };

export function CareLogs() {
  const { base, role, memberId } = useFamily();
  const elders = useElders().data ?? [];
  const [filter, setFilter] = useState(noFilter);
  const [page, setPage] = useState(1);
  const [isFiltering, setFiltering] = useState(false);
  const [editing, setEditing] = useState<CareLog | 'new' | null>(null);
  const [deleting, setDeleting] = useState<CareLog | null>(null);
  const logs = useGet<Paged<CareLog>>(`${base}/care-logs${query({ ...filter, page })}`);

  const change = (patch: Partial<typeof noFilter>) => {
    setFilter({ ...filter, ...patch });
    setPage(1);
  };
  return (
    <>
      <PageHeader title="照護日誌" note={logs.data && `符合條件 ${logs.data.total} 筆`}>
        <Button variant="primary" onClick={() => setEditing('new')}>
          <PenLine size={20} aria-hidden />
          寫日誌
        </Button>
      </PageHeader>
      <Button className="mb-4 sm:hidden" aria-expanded={isFiltering} onClick={() => setFiltering(!isFiltering)}>
        {isFiltering ? '收起篩選' : Object.values(filter).some(Boolean) ? '篩選（已套用）' : '篩選'}
      </Button>
      <div className={`mb-6 gap-4 sm:grid sm:grid-cols-2 lg:grid-cols-4 ${isFiltering ? 'grid' : 'hidden'}`}>
        <FilterSelect
          label="長輩"
          value={filter.elderId}
          options={[['', '全部長輩'], ...elders.map((e): [string, string] => [e.id, e.name])]}
          onChange={(elderId) => change({ elderId })}
        />
        <FilterSelect
          label="類型"
          value={filter.type}
          options={[['', '全部類型'], ...typeOptions]}
          onChange={(type) => change({ type })}
        />
        {(['from', 'to'] as const).map((key) => (
          <label key={key} className="block text-sm font-semibold">
            {key === 'from' ? '開始日期' : '結束日期'}
            <input
              type="date"
              className={`${inputClass} text-base`}
              value={filter[key]}
              onChange={(e) => change({ [key]: e.target.value })}
            />
          </label>
        ))}
      </div>
      <Loaded query={logs}>
        {(data) =>
          data.items.length === 0 ? (
            <Empty action={<Button onClick={() => change(noFilter)}>清除篩選</Button>}>沒有符合條件的日誌。</Empty>
          ) : (
            <>
              <LogTable
                logs={data.items}
                action={(log) =>
                  (role === 'PRIMARY' || (log.createdBy.id === memberId && !log.handledAt)) && (
                    <span className="flex">
                      <Button variant="quiet" onClick={() => setEditing(log)}>
                        編輯
                      </Button>
                      <Button variant="danger" onClick={() => setDeleting(log)}>
                        刪除
                      </Button>
                    </span>
                  )
                }
              />
              <Pager page={data.page} pageCount={data.pageCount} onChange={setPage} />
            </>
          )
        }
      </Loaded>
      {editing && <LogDialog log={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {deleting && (
        <FormDialog
          title="刪除這則日誌？"
          submitLabel="刪除日誌"
          done="日誌已刪除"
          danger
          onClose={() => setDeleting(null)}
          onSubmit={() => api(`${base}/care-logs/${deleting.id}`, 'DELETE')}
        >
          <Facts
            items={[
              ['時間', momentLabel(deleting.occurredAt)],
              ['長輩', deleting.elder.name],
              ['類型', logTypeLabels[deleting.type]],
              ['內容', deleting.content],
            ]}
          />
          <p>刪除後無法復原。</p>
        </FormDialog>
      )}
    </>
  );
}
