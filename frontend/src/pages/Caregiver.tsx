import { DoorOpen, Phone, Plus, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { CallLinks, Incidents, UrgentAlerts } from '../components/AlertRules';
import { ChangeList, sinceLabel } from '../components/Changes';
import { isOpen } from '../components/DoseDialog';
import { FormDialog, SelectField, TextArea, TextField } from '../components/form';
import { DeleteHealthDialog, HealthDialog, HealthTable } from '../components/HealthPanel';
import { type Column, DataTable, Facts } from '../components/Table';
import { Button, ButtonLink, Card, Empty, Loaded, PageHeader } from '../components/ui';
import { api, ApiError } from '../lib/api';
import { dayLabel, momentLabel, today, toDate, toTime, toTimestamp } from '../lib/date';
import { useAction, useFamily, useGet } from '../lib/hooks';
import type { Brief, CareElder, CareElderDetail, HealthRecord, Supply, Today } from '../types';
import { Agenda, OverdueTasks } from './Dashboard';
import { LogTable } from './CareLogs';
import { medicationColumns } from './ElderDetail';
import { Allergies } from './Elders';

const useCareElders = () => useGet<CareElder[]>(`${useFamily().base}/elders`);

function Contact({ elder }: { elder: CareElder }) {
  if (!elder.emergencyContactPhone) return <>{elder.emergencyContactName ?? '未填寫'}</>;
  return (
    <a className="inline-block font-semibold underline" href={`tel:${elder.emergencyContactPhone}`}>
      <Phone size={16} className="mr-1 inline align-[-2px]" aria-hidden />
      {elder.emergencyContactName ?? '緊急聯絡人'}{' '}
      <span className="whitespace-nowrap">{elder.emergencyContactPhone}</span>
    </a>
  );
}

const careFacts = (e: CareElder): [string, React.ReactNode, boolean?][] => [
  ['過敏', <Allergies key="allergies" value={e.allergies} />],
  ['緊急聯絡', <Contact key="contact" elder={e} />],
  ['注意事項', e.notes ?? '沒有填寫', true],
];

const Briefs = ({ briefs }: { briefs: Brief[] }) =>
  briefs.map((e) => (
    <Card key={e.id} title={`到班重點：${e.name}`}>
      <Facts
        items={[
          ...careFacts(e),
          [
            '最近的交接',
            e.handover ? (
              <>
                {e.handover.content}
                <span className="block text-sm text-soft">
                  {momentLabel(e.handover.occurredAt)}，{e.handover.createdBy.user.displayName}
                </span>
              </>
            ) : (
              '還沒有交接紀錄'
            ),
            true,
          ],
        ]}
      />
      {e.logs.items.length > 0 && (
        <>
          <h3 className="mt-5 mb-2 font-semibold">
            {e.changes ? '你上次來之後，其他人寫的日誌' : '最近 7 天的日誌'}
            {e.changes && <span className="ml-3 text-sm font-normal text-soft">{sinceLabel(e.changes)}</span>}
          </h3>
          <LogTable logs={e.logs.items} hideElder />
          {e.logs.hasMore && (
            <p className="mt-2">
              <Link to="/care-logs" className="font-semibold underline">
                還有更早的，到照護日誌看
              </Link>
            </p>
          )}
        </>
      )}
      {e.changes && (
        <>
          <h3 className="mt-5 mb-2 font-semibold">
            你上次來之後的變化
            {e.logs.items.length === 0 && (
              <span className="ml-3 text-sm font-normal text-soft">{sinceLabel(e.changes)}</span>
            )}
          </h3>
          <ChangeList changes={e.changes} />
        </>
      )}
    </Card>
  ));

/** 只有一位長輩時直接帶入，不用再選 */
function ElderField({ elders, value, onChange }: { elders: Brief[]; value: string; onChange: (id: string) => void }) {
  if (elders.length === 1) return <p className="font-semibold">長輩：{elders[0]!.name}</p>;
  return (
    <SelectField
      name="elderId"
      label="長輩"
      options={elders.map((e) => [e.id, e.name])}
      defaultValue={value}
      onChange={onChange}
    />
  );
}

function IncidentDialog({ elders, onClose }: { elders: Brief[]; onClose: () => void }) {
  const { base } = useFamily();
  const [elderId, setElderId] = useState(elders[0]!.id);
  const now = new Date();
  return (
    <FormDialog
      title="回報異常"
      submitLabel="送出回報"
      done="已回報，會顯示在家屬的「今天」"
      onClose={onClose}
      onSubmit={({ content, date = '', time = '' }) =>
        api(`${base}/care-logs`, 'POST', { elderId, type: 'INCIDENT', content, occurredAt: toTimestamp(date, time) })
      }
    >
      <p>回報會顯示在家屬的「今天」最上方，不會發簡訊或打電話通知。緊急時請先直接聯絡：</p>
      <div className="flex flex-wrap gap-3">
        <CallLinks elder={elders.find((e) => e.id === elderId)!} />
      </div>
      <ElderField elders={elders} value={elderId} onChange={setElderId} />
      <TextArea name="content" label="發生什麼事" maxLength={1000} placeholder="例如：起身時差點跌倒，沒有受傷" />
      <div className="grid gap-3 min-[420px]:grid-cols-2">
        <TextField
          name="date"
          errorName="occurredAt"
          label="日期"
          type="date"
          defaultValue={toDate(now)}
          max={today()}
        />
        <TextField name="time" label="時間" type="time" defaultValue={toTime(now)} />
      </div>
    </FormDialog>
  );
}

const checks = ['飲食', '排泄', '活動', '精神狀況'];

/** 離開前勾選，整理成一則「交接」日誌，下一班會在到班重點看到 */
function LeaveDialog({ elders, onClose }: { elders: Brief[]; onClose: () => void }) {
  const { base } = useFamily();
  const [elderId, setElderId] = useState(elders[0]!.id);
  return (
    <FormDialog
      title="離開前紀錄"
      submitLabel="儲存紀錄"
      done="紀錄已儲存"
      onClose={onClose}
      onSubmit={async (values) => {
        const lines = checks
          .filter((name) => values[name])
          .map((name) => {
            const note = values[`${name}說明`]?.trim();
            return `${name}：${values[name]}${note ? `，${note}` : ''}`;
          });
        if (lines.length === 0) throw new ApiError(400, '請至少勾選一項。');
        const extra = values.extra?.trim();
        await api(`${base}/care-logs`, 'POST', {
          elderId,
          type: 'HANDOVER',
          content: [...lines, extra].filter(Boolean).join('\n'),
          occurredAt: new Date().toISOString(),
        });
      }}
    >
      <p>沒有觀察到的項目可以不勾。文字都是選填。</p>
      <ElderField elders={elders} value={elderId} onChange={setElderId} />
      {checks.map((name) => (
        <fieldset key={name} className="group rounded-xs bg-page px-4 py-3">
          <legend className="float-left mb-1 w-full font-semibold">{name}</legend>
          <div className="clear-both flex flex-wrap gap-x-6">
            {['和平常一樣', '和平常不同'].map((option) => (
              <label key={option} className="flex min-h-12 items-center gap-2">
                <input
                  type="radio"
                  name={name}
                  value={option}
                  data-differs={option === '和平常不同' || undefined}
                  className="size-6 accent-brand"
                />
                {option}
              </label>
            ))}
          </div>
          <div className="hidden pb-1 group-has-[[data-differs]:checked]:block">
            <TextField name={`${name}說明`} label="說明（選填）" maxLength={100} />
          </div>
        </fieldset>
      ))}
      <TextArea name="extra" label="其他要交接的事（選填）" maxLength={300} rows={2} />
      <p className="text-sm text-soft">需要家屬盡快知道的事，請改用「回報異常」。</p>
    </FormDialog>
  );
}

function SupplyCard({ supplies }: { supplies: Supply[] }) {
  const { base } = useFamily();
  const action = useAction();
  if (supplies.length === 0) return null;
  return (
    <Card title="耗材">
      <DataTable
        rows={supplies}
        rowKey={(s) => s.id}
        label="耗材"
        columns={[
          { label: '品名', cell: (s) => <strong>{s.name}</strong>, phone: 'title' },
          {
            label: '剩餘',
            cell: (s) => (
              <strong>
                {s.quantity} {s.unit}
              </strong>
            ),
            className: 'whitespace-nowrap tabular-nums',
          },
          { label: '長輩', cell: (s) => s.elder.name, className: 'whitespace-nowrap' },
          {
            label: '處理',
            cell: (s) => (
              <span className="flex flex-wrap items-center gap-2">
                <Button
                  disabled={s.quantity === 0 || action.isPending}
                  aria-label={`${s.name}用掉 1 ${s.unit}`}
                  onClick={() =>
                    action.mutate({
                      run: () => api(`${base}/supplies/${s.id}/adjust`, 'POST', { delta: -1 }),
                      done: `已登記用掉 1 ${s.unit}`,
                    })
                  }
                >
                  用掉 1
                </Button>
                {s.lowReportedAt ? (
                  '已回報快沒了'
                ) : (
                  <Button
                    variant="quiet"
                    disabled={action.isPending}
                    aria-label={`回報快沒了：${s.name}`}
                    onClick={() =>
                      action.mutate({
                        run: () => api(`${base}/supplies/${s.id}/report-low`, 'POST'),
                        done: '已回報給家屬',
                      })
                    }
                  >
                    回報快沒了
                  </Button>
                )}
              </span>
            ),
          },
        ]}
      />
    </Card>
  );
}

export function CaregiverToday() {
  const { base } = useFamily();
  const date = today();
  const query = useGet<Today>(`${base}/today?date=${date}`, { refetchInterval: 60_000 });
  const [dialog, setDialog] = useState<'incident' | 'leave' | null>(null);
  const close = () => setDialog(null);
  return (
    <Loaded query={query}>
      {(data) => {
        const briefs = data.briefs ?? [];
        if (briefs.length === 0) {
          return (
            <>
              <PageHeader title={dayLabel(date)} />
              <Empty>目前沒有你可以查看的長輩，請聯絡主要照顧者。</Empty>
            </>
          );
        }
        // 只算現在做得到的。還沒到時間的，以及過了時間還沒登記的（可能是到班前的），另外寫
        const open = data.doses.filter(isOpen);
        const later = open.filter((d) => d.status === 'UPCOMING').length;
        const missed = open.filter((d) => d.status === 'MISSED').length;
        const left =
          open.length -
          later -
          missed +
          data.overdueTasks.length +
          data.tasks.filter((t) => t.status === 'PENDING').length;
        return (
          <>
            <UrgentAlerts alerts={data.alerts} />
            <Incidents incidents={data.incidents} />
            <PageHeader
              title={dayLabel(date)}
              note={
                <>
                  {left ? `你還有 ${left} 件事要完成` : '你的事都完成了'}
                  {missed > 0 && `，另有 ${missed} 次用藥過了時間還沒登記`}
                  {later > 0 && `，${later} 次用藥還沒到時間`}
                </>
              }
            >
              <Button variant="delete" onClick={() => setDialog('incident')}>
                <TriangleAlert size={20} aria-hidden />
                回報異常
              </Button>
              <Button onClick={() => setDialog('leave')}>
                <DoorOpen size={20} aria-hidden />
                離開前紀錄
              </Button>
            </PageHeader>
            <Briefs briefs={briefs} />
            <OverdueTasks tasks={data.overdueTasks} />
            <Agenda data={data} date={date} />
            <SupplyCard supplies={data.supplies} />
            {dialog === 'incident' && <IncidentDialog elders={briefs} onClose={close} />}
            {dialog === 'leave' && <LeaveDialog elders={briefs} onClose={close} />}
          </>
        );
      }}
    </Loaded>
  );
}

const careElderColumns: Column<CareElder>[] = [
  { label: '姓名', cell: (e) => <strong>{e.name}</strong>, phone: 'title', className: 'whitespace-nowrap' },
  { label: '過敏', cell: (e) => <Allergies value={e.allergies} /> },
  { label: '注意事項', cell: (e) => e.notes ?? '沒有填寫' },
  { label: '緊急聯絡', cell: (e) => <Contact elder={e} /> },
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

export function CaregiverElders() {
  return (
    <>
      <PageHeader title="長輩" />
      <Loaded query={useCareElders()}>
        {(list) =>
          list.length === 0 ? (
            <Empty>目前沒有你可以查看的長輩，請聯絡主要照顧者。</Empty>
          ) : (
            <DataTable columns={careElderColumns} rows={list} rowKey={(e) => e.id} label="長輩" />
          )
        }
      </Loaded>
    </>
  );
}

export function CaregiverElderPage() {
  const { id } = useParams();
  const elder = useGet<CareElderDetail>(`${useFamily().base}/elders/${id}`);
  const [isAdding, setAdding] = useState(false);
  const [editing, setEditing] = useState<HealthRecord | null>(null);
  const [deleting, setDeleting] = useState<HealthRecord | null>(null);
  return (
    <Loaded query={elder}>
      {(e) => (
        <>
          <PageHeader title={e.name} />
          <Card title="照顧須知">
            <Facts items={careFacts(e)} />
          </Card>
          <Card title="目前用藥">
            {e.medications.length === 0 ? (
              <p>沒有記錄用藥。</p>
            ) : (
              <DataTable columns={medicationColumns()} rows={e.medications} rowKey={(m) => m.id} label="目前用藥" />
            )}
          </Card>
          <Card
            title="最近數值"
            action={
              <Button variant="primary" onClick={() => setAdding(true)}>
                <Plus size={20} aria-hidden />
                新增數值
              </Button>
            }
          >
            <HealthTable records={e.health} onEdit={setEditing} onDelete={setDeleting} />
          </Card>
          {isAdding && (
            <HealthDialog
              elderId={e.id}
              initialType={e.health[0]?.type ?? 'BLOOD_PRESSURE'}
              onClose={() => setAdding(false)}
            />
          )}
          {editing && <HealthDialog elderId={e.id} record={editing} onClose={() => setEditing(null)} />}
          {deleting && <DeleteHealthDialog record={deleting} onClose={() => setDeleting(null)} />}
        </>
      )}
    </Loaded>
  );
}
