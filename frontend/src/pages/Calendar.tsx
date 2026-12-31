import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { useRef, useState } from 'react';
import { FormDialog, type Options, SelectField, TextArea, TextField } from '../components/form';
import { DataTable } from '../components/Table';
import { Button, ButtonLink, Card, Loaded, PageHeader } from '../components/ui';
import { api, query } from '../lib/api';
import { dayLabel, isOnDay, momentLabel, monthDays, shiftMonth, today, toDate, toTime, toTimestamp } from '../lib/date';
import { useElders, useFamily, useGet, useMembers } from '../lib/hooks';
import { appointmentLabels } from '../lib/labels';
import type { Appointment, Supply, Task } from '../types';
import { taskResultText, TaskToggle } from './Dashboard';

function DeleteDialog({ title, path, onClose }: { title: string; path: string; onClose: () => void }) {
  return (
    <FormDialog
      title={`刪除「${title}」？`}
      submitLabel="刪除"
      done="已刪除"
      danger
      onClose={onClose}
      onSubmit={() => api(path, 'DELETE')}
    >
      <p>刪除後無法復原。</p>
    </FormDialog>
  );
}

export function TaskDialog({ task, date, onClose }: { task?: Task; date?: string; onClose: () => void }) {
  const { base, memberId } = useFamily();
  const elders = useElders().data ?? [];
  const members = useMembers().data ?? [];
  const [elderId, setElderId] = useState(task?.elderId ?? elders[0]?.id ?? '');
  const supplies = (useGet<Supply[]>(`${base}/supplies`).data ?? []).filter((s) => s.elderId === elderId);
  // 只列出看得到這位長輩的人
  const assignable = members.filter((m) => m.role !== 'CAREGIVER' || m.elderIds.includes(elderId));
  return (
    <FormDialog
      title={task ? '編輯任務' : '新增任務'}
      submitLabel="儲存任務"
      done="任務已儲存"
      onClose={onClose}
      onSubmit={({ title, assigneeId, supplyId, date: d = '', time = '', confirm }) =>
        api(`${base}/tasks${task ? `/${task.id}` : ''}`, task ? 'PUT' : 'POST', {
          title,
          elderId,
          assigneeId: assigneeId || null,
          supplyId: supplyId || null,
          dueAt: toTimestamp(d, time),
          confirmOverlap: confirm === 'on',
        })
      }
    >
      <TextField name="title" label="任務內容" defaultValue={task?.title} placeholder="例如：採買看護墊" />
      <SelectField
        name="elderId"
        label="長輩"
        options={elders.map((e) => [e.id, e.name])}
        defaultValue={elderId}
        onChange={setElderId}
      />
      <SelectField
        key={`${elderId}-${members.length}`}
        name="assigneeId"
        label="負責人"
        options={[['', '未指派'], ...assignable.map((m): [string, string] => [m.id, m.name])]}
        defaultValue={task ? (task.assigneeId ?? '') : memberId}
      />
      {supplies.length > 0 && (
        <SelectField
          key={`${elderId}-supplies`}
          name="supplyId"
          label="要採買的耗材（選填，完成時可更新存量）"
          options={[['', '沒有連結'], ...supplies.map((s): [string, string] => [s.id, s.name])]}
          defaultValue={task?.supplyId ?? ''}
        />
      )}
      <div className="grid gap-3 min-[420px]:grid-cols-2">
        <TextField
          name="date"
          errorName="dueAt"
          label="日期"
          type="date"
          defaultValue={task ? toDate(task.dueAt) : (date ?? today())}
        />
        <TextField
          name="time"
          errorName="dueAt"
          label="時間"
          type="time"
          defaultValue={task ? toTime(task.dueAt) : '10:00'}
        />
      </div>
    </FormDialog>
  );
}

/** 喘息的結束日期與時間 */
export const EndFields = ({ endsAt, date }: { endsAt?: string | null; date?: string }) => (
  <div className="grid gap-3 min-[420px]:grid-cols-2">
    <TextField
      name="endDate"
      errorName="endsAt"
      label="結束日期"
      type="date"
      defaultValue={endsAt ? toDate(endsAt) : date}
    />
    <TextField name="endTime" label="結束時間" type="time" defaultValue={endsAt ? toTime(endsAt) : '17:00'} />
  </div>
);

export function AppointmentDialog({
  appointment: a,
  date,
  onClose,
}: {
  appointment?: Appointment;
  date?: string;
  onClose: () => void;
}) {
  const { base } = useFamily();
  const elders = useElders().data ?? [];
  const [type, setType] = useState<string>(a?.type ?? 'CLINIC_VISIT');
  const isRespite = type === 'RESPITE';
  return (
    <FormDialog
      title={a ? '行程內容' : '新增行程'}
      submitLabel="儲存行程"
      done="行程已儲存"
      onClose={onClose}
      onSubmit={({ all: _all, date: d = '', time = '', endDate = '', endTime = '', confirm, ...values }) =>
        api(`${base}/appointments${a ? `/${a.id}` : ''}`, a ? 'PUT' : 'POST', {
          ...values,
          startsAt: toTimestamp(d, time),
          confirmOverlap: confirm === 'on',
          ...(isRespite && { endsAt: toTimestamp(endDate, endTime), resourceId: a?.resourceId ?? null }),
        })
      }
    >
      <TextField name="title" label="名稱" defaultValue={a?.title} placeholder="例如：家庭醫師回診" />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          name="type"
          label="類型"
          options={Object.entries(appointmentLabels) as Options}
          defaultValue={type}
          onChange={setType}
        />
        <SelectField
          name="elderId"
          label="長輩"
          options={elders.map((e) => [e.id, e.name])}
          defaultValue={a?.elderId}
        />
      </div>
      <div className="grid gap-3 min-[420px]:grid-cols-2">
        <TextField name="date" label="日期" type="date" defaultValue={a ? toDate(a.startsAt) : date} />
        <TextField name="time" label="時間" type="time" defaultValue={a ? toTime(a.startsAt) : '09:00'} />
      </div>
      {isRespite && <EndFields endsAt={a?.endsAt} date={a ? toDate(a.startsAt) : date} />}
      <TextField name="location" label="地點" defaultValue={a?.location ?? ''} />
      {type === 'CLINIC_VISIT' && (
        <TextArea name="questionsToAsk" label="想問的問題（會出現在回診摘要）" defaultValue={a?.questionsToAsk ?? ''} />
      )}
      {a && !isRespite && <TextArea name="visitSummary" label="看診後的醫囑" defaultValue={a.visitSummary ?? ''} />}
    </FormDialog>
  );
}

type Dialog =
  | { kind: 'task'; task?: Task }
  | { kind: 'appointment'; appointment?: Appointment }
  | { kind: 'delete'; title: string; path: string };

export function Calendar() {
  const { base } = useFamily();
  const [selected, setSelected] = useState(today());
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const month = selected.slice(0, 7);
  const { blanks, days } = monthDays(month);
  const data = useGet<{ tasks: Task[]; appointments: Appointment[] }>(
    `${base}/calendar${query({ from: days[0], to: days.at(-1) })}`,
  );
  const move = (delta: number) => {
    const next = shiftMonth(month, delta);
    setSelected(next === today().slice(0, 7) ? today() : `${next}-01`);
  };
  const close = () => setDialog(null);
  const dayRef = useRef<HTMLDivElement>(null);
  const select = (d: string) => {
    setSelected(d);
    dayRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };

  return (
    <>
      <PageHeader title="行事曆">
        <Button onClick={() => setDialog({ kind: 'task' })}>新增任務</Button>
        <Button variant="primary" onClick={() => setDialog({ kind: 'appointment' })}>
          <Plus size={20} aria-hidden />
          新增行程
        </Button>
      </PageHeader>
      <Loaded query={data}>
        {({ tasks, appointments }) => {
          const items = [
            ...appointments.map((a) => ({ span: { startsAt: a.startsAt, endsAt: a.endsAt }, id: a.id, a, t: null })),
            ...tasks.map((t) => ({ span: { startsAt: t.dueAt, endsAt: null }, id: t.id, a: null, t })),
          ].sort((x, y) => x.span.startsAt.localeCompare(y.span.startsAt));
          const onDay = (d: string) => items.filter((i) => isOnDay(i.span, d));
          const ofDay = onDay(selected);
          return (
            <>
              <div className="mb-3 flex items-center gap-2">
                <Button aria-label="上個月" onClick={() => move(-1)}>
                  <ChevronLeft aria-hidden />
                </Button>
                <h2 aria-live="polite" className="min-w-40 text-center">
                  {month.slice(0, 4)} 年 {Number(month.slice(5))} 月
                </h2>
                <Button aria-label="下個月" onClick={() => move(1)}>
                  <ChevronRight aria-hidden />
                </Button>
              </div>
              <div className="mb-9 grid grid-cols-7 border-t border-l border-rule bg-white">
                {[...'日一二三四五六'].map((d) => (
                  <span
                    key={d}
                    className="border-r border-b border-r-grid border-b-rule bg-brand-tint py-1.5 text-center text-sm font-semibold last:border-r-rule"
                  >
                    {d}
                  </span>
                ))}
                {Array.from({ length: blanks }, (_, i) => (
                  <span key={i} className="border-r border-b border-grid bg-page" />
                ))}
                {days.map((d) => {
                  const list = onDay(d);
                  return (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={d === selected}
                      aria-label={`${dayLabel(d)}${d === today() ? '，今天' : ''}，${list.length} 項`}
                      onClick={() => select(d)}
                      className={`flex min-h-16 min-w-0 flex-col items-stretch border-r border-b border-grid px-1.5 py-1.5 text-left leading-snug transition-colors hover:bg-brand-tint focus-visible:relative focus-visible:z-10 lg:min-h-24 ${
                        d === selected ? 'shadow-[inset_0_0_0_2.5px_var(--color-ink)]' : ''
                      }`}
                    >
                      <span>
                        <span className={d === today() ? 'marked px-0.5' : ''}>{Number(d.slice(8))}</span>
                      </span>
                      {list.length > 0 && <span className="text-sm font-semibold lg:hidden">{list.length} 項</span>}
                      {list.slice(0, list.length > 3 ? 2 : 3).map(({ id, span, a, t }) => (
                        <span
                          key={id}
                          className={`hidden truncate text-[0.8rem] lg:block ${t && t.status !== 'PENDING' ? 'text-soft line-through' : ''}`}
                        >
                          {toDate(span.startsAt) < d ? '' : `${toTime(span.startsAt)} `}
                          {(a ?? t)!.title}
                        </span>
                      ))}
                      {list.length > 3 && (
                        <span className="hidden text-[0.8rem] text-soft lg:block">還有 {list.length - 2} 項</span>
                      )}
                    </button>
                  );
                })}
                {Array.from({ length: (7 - ((blanks + days.length) % 7)) % 7 }, (_, i) => (
                  <span key={i} className="border-r border-b border-grid bg-page" />
                ))}
              </div>
              <div ref={dayRef} className="scroll-mb-24">
                <Card title={dayLabel(selected)}>
                  {ofDay.length === 0 ? (
                    <p>這天沒有安排。</p>
                  ) : (
                    <DataTable
                      rows={ofDay}
                      rowKey={(r) => r.id}
                      label={`${dayLabel(selected)}的安排`}
                      columns={[
                        {
                          label: '時間',
                          cell: ({ span }) => (toDate(span.startsAt) < selected ? '喘息期間' : toTime(span.startsAt)),
                          phone: 'title',
                          className: 'whitespace-nowrap tabular-nums',
                        },
                        {
                          label: '類別',
                          cell: ({ a }) => (a ? appointmentLabels[a.type] : '任務'),
                          phone: 'inline',
                          className: 'whitespace-nowrap',
                        },
                        { label: '事項', cell: ({ a, t }) => <strong>{(a ?? t)!.title}</strong>, phone: 'title' },
                        {
                          label: '長輩',
                          cell: ({ a, t }) => (a ?? t)!.elder.name,
                          phone: 'inline',
                          className: 'whitespace-nowrap',
                        },
                        {
                          label: '說明',
                          cell: ({ a, t }) => {
                            const lines = a
                              ? [
                                  a.location,
                                  a.endsAt && `${momentLabel(a.startsAt)} 到 ${momentLabel(a.endsAt)}`,
                                  a.visitSummary && `醫囑：${a.visitSummary}`,
                                ]
                              : [
                                  `負責人：${t!.assignee?.user.displayName ?? '未指派'}`,
                                  t!.supply && `採買${t!.supply.name}`,
                                ];
                            return (
                              lines.some(Boolean) &&
                              lines.filter(Boolean).map((line) => (
                                <span key={line} className="block whitespace-pre-wrap">
                                  {line}
                                </span>
                              ))
                            );
                          },
                        },
                        {
                          label: '狀態',
                          cell: ({ t }) => t && (t.status === 'PENDING' ? '未完成' : taskResultText(t)),
                          phone: 'inline',
                        },
                        {
                          label: '處理',
                          cell: ({ id, a, t }) => (
                            <span className="flex flex-wrap items-center gap-x-1">
                              {t && <TaskToggle task={t} />}
                              {a?.type === 'RESPITE' && (
                                <ButtonLink to={`/elders/${a.elderId}/handover?respite=${a.id}`}>交接單</ButtonLink>
                              )}
                              <Button
                                variant="quiet"
                                aria-label={`編輯：${(a ?? t)!.title}`}
                                onClick={() =>
                                  setDialog(a ? { kind: 'appointment', appointment: a } : { kind: 'task', task: t! })
                                }
                              >
                                編輯
                              </Button>
                              <Button
                                variant="danger"
                                aria-label={`刪除：${(a ?? t)!.title}`}
                                onClick={() =>
                                  setDialog({
                                    kind: 'delete',
                                    title: (a ?? t)!.title,
                                    path: `${base}/${a ? 'appointments' : 'tasks'}/${id}`,
                                  })
                                }
                              >
                                刪除
                              </Button>
                            </span>
                          ),
                        },
                      ]}
                    />
                  )}
                </Card>
              </div>
            </>
          );
        }}
      </Loaded>
      {dialog?.kind === 'task' && <TaskDialog task={dialog.task} date={selected} onClose={close} />}
      {dialog?.kind === 'appointment' && (
        <AppointmentDialog appointment={dialog.appointment} date={selected} onClose={close} />
      )}
      {dialog?.kind === 'delete' && <DeleteDialog title={dialog.title} path={dialog.path} onClose={close} />}
    </>
  );
}
