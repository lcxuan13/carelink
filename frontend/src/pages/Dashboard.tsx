import { Check, PenLine } from 'lucide-react';
import { Fragment, type ReactNode, useState } from 'react';
import { Incidents, UrgentAlerts } from '../components/AlertRules';
import { DoseDialog, doseResultText, isOpen } from '../components/DoseDialog';
import { FormDialog, type Options, SelectField, TextField } from '../components/form';
import { type Column, DataTable, Sheet, SheetBand, SheetRow } from '../components/Table';
import { Button, ButtonLink, Card, Empty, Loaded, PageHeader, Tag } from '../components/ui';
import { PillBox } from '../components/visuals';
import { api } from '../lib/api';
import { dayLabel, momentLabel, timeOnDay, today, toTime } from '../lib/date';
import { useAction, useElders, useFamily, useGet } from '../lib/hooks';
import { appointmentLabels, remindedLabel } from '../lib/labels';
import type { Dose, Supply, Task, Today } from '../types';
import { AppointmentDialog } from './Calendar';
import { LogDialog, LogTable } from './CareLogs';

const NEAR_MS = 60 * 60_000;

/** 一天分成四格，和常見的分格藥盒一樣 */
const periods = [
  { key: 'morning', label: '早上', from: '00:00', to: '11:00' },
  { key: 'noon', label: '中午', from: '11:00', to: '14:00' },
  { key: 'afternoon', label: '下午', from: '14:00', to: '18:00' },
  { key: 'evening', label: '晚上', from: '18:00', to: '24:00' },
];
type Period = (typeof periods)[number];
const isIn = (p: Period, time: string) => time >= p.from && time < p.to;

interface Row {
  key: string;
  time: string;
  kind: string;
  title: ReactNode;
  elder: string;
  note: string;
  status: ReactNode;
  action?: ReactNode;
}

/** 已登記或已完成的結果；isGood 為否時不顯示打勾，例如拒服 */
const Result = ({ text, by, isGood }: { text: string; by?: string; isGood: boolean }) => (
  <>
    <span className={`font-bold ${isGood ? 'text-done' : 'text-notice-ink'}`}>
      {isGood && <Check size={18} strokeWidth={2.4} className="mr-1 inline align-[-3px]" aria-hidden />}
      {text}
    </span>
    {by && <span className="block text-sm text-soft">{by}登記</span>}
  </>
);
const Late = () => (
  <span className="whitespace-nowrap">
    <Tag tone="danger">已過時間</Tag>
  </span>
);
const NotYet = () => <span className="whitespace-nowrap text-soft">未到時間</span>;

const agendaColumns: Column<Row>[] = [
  { label: '時間', cell: (r) => r.time, phone: 'title', className: 'w-18 tabular-nums' },
  { label: '類別', cell: (r) => r.kind, phone: 'hide', className: 'whitespace-nowrap' },
  { label: '事項', cell: (r) => <strong>{r.title}</strong>, phone: 'title', className: 'sheet-name' },
  { label: '長輩', cell: (r) => r.elder, phone: 'inline', className: 'whitespace-nowrap' },
  { label: '說明', cell: (r) => r.note, phone: 'inline', className: 'min-w-20' },
  { label: '狀態', cell: (r) => r.status, phone: 'inline', className: 'min-w-24' },
  { label: '處理', cell: (r) => r.action },
];

function PurchaseDialog({ task, onClose }: { task: Task; onClose: () => void }) {
  const { base } = useFamily();
  const { name, unit } = task.supply!;
  return (
    <FormDialog
      title={`完成：${task.title}`}
      submitLabel="完成任務"
      done="任務已完成"
      onClose={onClose}
      onSubmit={({ purchased }) =>
        api(`${base}/tasks/${task.id}/status`, 'PUT', { done: true, purchased: purchased ? Number(purchased) : null })
      }
    >
      <TextField name="purchased" label={`${name}買了幾${unit}？`} type="number" min={1} inputMode="numeric" />
      <p className="text-sm text-soft">填寫後會加進存量。沒有買到就留空，存量不會變。</p>
    </FormDialog>
  );
}

/** 沒有做，或完成時想補充說明 */
function TaskResultDialog({ task, onClose }: { task: Task; onClose: () => void }) {
  const { base } = useFamily();
  // 採買任務完成時要填數量，走另一個視窗
  const options: Options = [['SKIPPED', '沒有做']];
  if (!task.supply) options.push(['DONE', '完成，補充說明']);
  return (
    <FormDialog
      title={`任務結果：${task.title}`}
      submitLabel="儲存"
      done="已記下任務結果"
      onClose={onClose}
      onSubmit={({ result, note }) =>
        api(`${base}/tasks/${task.id}/status`, 'PUT', { done: result === 'DONE', skipped: result === 'SKIPPED', note })
      }
    >
      <SelectField name="result" label="結果" options={options} />
      <TextField name="note" label="說明（選填）" maxLength={200} placeholder="例如：膝蓋痛，改成擦澡" />
    </FormDialog>
  );
}

/** 例如「沒有做（膝蓋痛，改成擦澡）」 */
export function taskResultText(t: Task) {
  const stock = t.restocked && t.supply && `${t.supply.name}加入 ${t.restocked} ${t.supply.unit}`;
  const detail = [stock, t.note].filter(Boolean).join('，');
  const label = t.status === 'DONE' ? '已完成' : '沒有做';
  return detail ? `${label}（${detail}）` : label;
}

export function TaskToggle({ task }: { task: Task }) {
  const { base } = useFamily();
  const action = useAction();
  const [isBuying, setBuying] = useState(false);
  const [isExplaining, setExplaining] = useState(false);
  const done = task.status === 'PENDING';
  return (
    <>
      <Button
        variant={done ? 'secondary' : 'quiet'}
        disabled={action.isPending}
        aria-label={`${done ? '完成' : '改為未完成'}：${task.title}`}
        onClick={() =>
          done && task.supply
            ? setBuying(true)
            : action.mutate({
                run: () => api(`${base}/tasks/${task.id}/status`, 'PUT', { done }),
                done: done ? '任務已完成' : task.restocked ? '已改為未完成，存量已扣回' : '已改為未完成',
              })
        }
      >
        {done ? '完成' : '改為未完成'}
      </Button>
      {done && (
        <Button variant="quiet" aria-label={`其他結果：${task.title}`} onClick={() => setExplaining(true)}>
          其他
        </Button>
      )}
      {isExplaining && <TaskResultDialog task={task} onClose={() => setExplaining(false)} />}
      {isBuying && <PurchaseDialog task={task} onClose={() => setBuying(false)} />}
    </>
  );
}

/** 今天的用藥、任務與行程。家屬與居服員共用，後端已依角色篩選內容 */
export function Agenda({ data, date }: { data: Today; date: string }) {
  const { base, role, memberId } = useFamily();
  const isCaregiver = role === 'CAREGIVER';
  const takenLabel = isCaregiver ? remindedLabel : '已服用';
  const action = useAction();
  const [openVisit, setOpenVisit] = useState<string | null>(null);
  const [dose, setDose] = useState<Dose | null>(null);
  const now = toTime(new Date());

  const rows: Row[] = [
    ...data.doses.map((d): Row => {
      const canEdit = !d.record || role === 'PRIMARY' || d.record.by.id === memberId;
      // 時間接近就直接登記；提早或已過一段時間，要在視窗裡確認實際時間
      const isNear = Math.abs(Date.parse(d.scheduledFor) - Date.now()) <= NEAR_MS;
      const label = `${d.elder.name} ${d.time} ${d.name}`;
      return {
        key: `${d.medicationId}-${d.time}`,
        time: d.time,
        kind: '用藥',
        title: (
          <>
            {d.name}
            <span className="whitespace-nowrap">，{d.dosage}</span>
          </>
        ),
        elder: d.elder.name,
        note: [d.instructions, d.isStopped && '已停用', d.record && d.inRespite && '喘息期間']
          .filter(Boolean)
          .join('，'),
        status: d.record ? (
          <Result text={doseResultText(d)} by={d.record.by.name} isGood={d.status === 'TAKEN'} />
        ) : d.status === 'MISSED' ? (
          // 居服員可能還沒到班，不標成居服員逾時
          isCaregiver ? (
            '還沒有人登記'
          ) : (
            <Late />
          )
        ) : d.status === 'RESPITE' ? (
          '喘息期間由機構照顧，不用登記'
        ) : d.status === 'UPCOMING' ? (
          <NotYet />
        ) : (
          '時間到了'
        ),
        action: canEdit && (
          <span className="flex flex-wrap items-center gap-1">
            {d.record ? (
              <Button variant="quiet" aria-label={`更正：${label}`} onClick={() => setDose(d)}>
                更正
              </Button>
            ) : d.status === 'RESPITE' ? (
              <Button variant="quiet" aria-label={`登記：${label}`} onClick={() => setDose(d)}>
                登記
              </Button>
            ) : (
              <>
                <Button
                  disabled={action.isPending}
                  aria-label={`登記${takenLabel}：${label}`}
                  onClick={() =>
                    isNear
                      ? action.mutate({
                          run: () =>
                            api(`${base}/medications/${d.medicationId}/doses`, 'POST', { date: d.date, time: d.time }),
                          done: '已登記服藥',
                        })
                      : setDose(d)
                  }
                >
                  {takenLabel}
                </Button>
                <Button variant="quiet" aria-label={`登記其他結果：${label}`} onClick={() => setDose(d)}>
                  其他
                </Button>
              </>
            )}
          </span>
        ),
      };
    }),
    ...data.tasks.map((t): Row => ({
      key: t.id,
      time: toTime(t.dueAt),
      kind: '任務',
      title: t.title,
      elder: t.elder.name,
      note: isCaregiver ? '' : `負責人：${t.assignee?.user.displayName ?? '未指派'}`,
      status:
        t.status !== 'PENDING' ? (
          <Result text={taskResultText(t)} isGood={t.status === 'DONE'} />
        ) : toTime(t.dueAt) < now ? (
          <Late />
        ) : (
          <NotYet />
        ),
      action: (
        <span className="flex flex-wrap items-center gap-1">
          <TaskToggle task={t} />
        </span>
      ),
    })),
    ...data.appointments.map((a): Row => ({
      key: a.id,
      time: timeOnDay(a, date),
      kind: appointmentLabels[a.type],
      title: a.title,
      elder: a.elder.name,
      note: [a.location, a.endsAt && `到 ${momentLabel(a.endsAt)}`].filter(Boolean).join('，'),
      status: timeOnDay(a, date) > now && <NotYet />,
      action: !isCaregiver && (
        <Button variant="quiet" aria-label={`查看：${a.title}`} onClick={() => setOpenVisit(a.id)}>
          查看
        </Button>
      ),
    })),
  ].sort((a, b) => a.time.localeCompare(b.time));

  const visit = data.appointments.find((a) => a.id === openVisit);
  // 「現在」畫在下一件事之前；下一件事在別的時段時，畫在那個時段的標題之前，不會排進還沒到的時段裡
  const next = rows.find((r) => r.time > now);
  const nowLine = (
    <SheetBand key="now" span={agendaColumns.length} isNow>
      <span className="marked">現在 {now}</span>
    </SheetBand>
  );

  return (
    <Card title="今天的安排">
      {rows.length === 0 ? (
        <p>{isCaregiver ? '今天沒有安排。' : '今天沒有安排。可以到行事曆新增任務或行程。'}</p>
      ) : (
        <Sheet columns={agendaColumns} label="今天的安排">
          {periods.map((p) => {
            const inPeriod = rows.filter((r) => isIn(p, r.time));
            if (inPeriod.length === 0) return null;
            const isNextHere = next !== undefined && isIn(p, next.time);
            return (
              <Fragment key={p.key}>
                {isNextHere && !isIn(p, now) && nowLine}
                <SheetBand span={agendaColumns.length} id={p.key}>
                  {p.label}
                </SheetBand>
                {inPeriod.map((row) => (
                  <Fragment key={row.key}>
                    {row === next && isIn(p, now) && nowLine}
                    <SheetRow columns={agendaColumns} row={row} />
                  </Fragment>
                ))}
              </Fragment>
            );
          })}
          {!next && nowLine}
        </Sheet>
      )}
      {dose && <DoseDialog dose={dose} onClose={() => setDose(null)} />}
      {visit && <AppointmentDialog appointment={visit} onClose={() => setOpenVisit(null)} />}
    </Card>
  );
}

const overdueColumns: Column<Task>[] = [
  { label: '到期時間', cell: (t) => momentLabel(t.dueAt), className: 'whitespace-nowrap' },
  { label: '任務', cell: (t) => <strong>{t.title}</strong>, phone: 'title' },
  { label: '長輩', cell: (t) => t.elder.name, className: 'whitespace-nowrap' },
  { label: '處理', cell: (t) => <TaskToggle task={t} />, className: 'whitespace-nowrap' },
];

export function OverdueTasks({ tasks }: { tasks: Task[] }) {
  if (tasks.length === 0) return null;
  return (
    <Card title={<span className="text-danger">之前未完成</span>}>
      <DataTable columns={overdueColumns} rows={tasks} rowKey={(t) => t.id} label="之前未完成的任務" />
    </Card>
  );
}

const lowColumns: Column<Supply>[] = [
  { label: '品名', cell: (s) => <strong>{s.name}</strong>, phone: 'title' },
  {
    label: '剩餘',
    cell: (s) => (
      <strong className="text-danger">
        {s.quantity} {s.unit}
      </strong>
    ),
  },
  { label: '剩多少時提醒', cell: (s) => `${s.reorderThreshold} ${s.unit}` },
  { label: '長輩', cell: (s) => s.elder.name },
  { label: '備註', cell: (s) => s.lowReportedAt && `居服員於 ${momentLabel(s.lowReportedAt)} 回報快沒了` },
];

function toSlots(data: Today, date: string) {
  const now = toTime(new Date());
  const count = (isDone: boolean[]) => ({ total: isDone.length, left: isDone.filter((x) => !x).length });
  return periods.map((p) => ({
    ...p,
    doses: {
      ...count(data.doses.filter((x) => isIn(p, x.time) && (x.record || isOpen(x))).map((x) => !isOpen(x))),
      allTaken: data.doses.every((x) => !isIn(p, x.time) || x.status === 'TAKEN' || x.status === 'RESPITE'),
    },
    respiteDoses: data.doses.filter((x) => isIn(p, x.time) && x.status === 'RESPITE').length,
    tasks: count(data.tasks.filter((x) => isIn(p, toTime(x.dueAt))).map((x) => x.status !== 'PENDING')),
    visits: data.appointments.filter((x) => isIn(p, timeOnDay(x, date))).length,
    isNow: isIn(p, now),
  }));
}

export function Dashboard() {
  const { base, role } = useFamily();
  const date = today();
  // 每分鐘更新，家人在別的裝置登記後這裡也看得到
  const query = useGet<Today>(`${base}/today?date=${date}`, { refetchInterval: 60_000 });
  const elders = useElders();
  const [isWriting, setWriting] = useState(false);

  if (elders.data?.length === 0) {
    return (
      <>
        <PageHeader title={dayLabel(date)} />
        {role === 'PRIMARY' ? (
          <Empty
            action={
              <ButtonLink to="/elders" variant="primary">
                新增長輩
              </ButtonLink>
            }
          >
            先新增你照顧的長輩，就能開始記錄用藥、日誌與行程。
          </Empty>
        ) : (
          <Empty>目前沒有你可以查看的長輩，請聯絡主要照顧者。</Empty>
        )}
      </>
    );
  }
  return (
    <Loaded query={query}>
      {(data) => {
        const left = data.doses.filter(isOpen).length + data.tasks.filter((t) => t.status === 'PENDING').length;
        return (
          <>
            <UrgentAlerts alerts={data.alerts} />
            <Incidents incidents={data.incidents} />
            <PageHeader title={dayLabel(date)} note={left ? `今天還有 ${left} 件事要完成` : '今天的事都完成了'}>
              <Button variant="primary" onClick={() => setWriting(true)}>
                <PenLine size={20} aria-hidden />
                寫日誌
              </Button>
            </PageHeader>
            <div className="mb-9">
              <PillBox link slots={toSlots(data, date)} />
            </div>
            <OverdueTasks tasks={data.overdueTasks} />
            <Card title="最近的日誌" action={<ButtonLink to="/care-logs">查看全部日誌</ButtonLink>}>
              {data.recentLogs.length === 0 ? <p>還沒有日誌。</p> : <LogTable logs={data.recentLogs} />}
            </Card>
            <Agenda data={data} date={date} />
            {data.supplies.length > 0 && (
              <Card
                title={<span className="marked !font-semibold">需要補貨</span>}
                action={<ButtonLink to="/supplies">查看耗材</ButtonLink>}
              >
                <DataTable columns={lowColumns} rows={data.supplies} rowKey={(s) => s.id} label="需要補貨的耗材" />
              </Card>
            )}
            {isWriting && <LogDialog onClose={() => setWriting(false)} />}
          </>
        );
      }}
    </Loaded>
  );
}
