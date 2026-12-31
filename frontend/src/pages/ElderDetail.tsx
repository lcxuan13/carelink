import { Phone, Plus, Printer } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { FormDialog, SelectField, TextField } from '../components/form';
import { AlertRules } from '../components/AlertRules';
import { DosePanel, DoseSummary } from '../components/DoseHistory';
import { HealthPanel, HealthTable } from '../components/HealthPanel';
import { Revisions } from '../components/Revisions';
import { type Column, DataTable, Facts, PaperForm, PaperRow } from '../components/Table';
import { Button, ButtonLink, Card, Loaded, PageHeader, Tag } from '../components/ui';
import { api, query } from '../lib/api';
import { addDays, age, dayLabel, momentLabel, today, toDate, toTime } from '../lib/date';
import { useFamily, useGet } from '../lib/hooks';
import { regimenText } from '../lib/labels';
import type { CareLog, ElderDetail, Medication, Paged } from '../types';
import { LogTable, notableLogs } from './CareLogs';
import { Allergies, ElderDialog } from './Elders';

export const useElder = () => {
  const { id } = useParams();
  return useGet<ElderDetail>(`${useFamily().base}/elders/${id}`);
};
export const isCurrent = (m: Medication) => !m.endDate || m.endDate.slice(0, 10) >= today();

/** 今天還沒生效的修改 */
export function UpcomingChange({ medication: m }: { medication: Medication }) {
  if (!m.upcoming) return null;
  const { name, dosage, instructions, times, from } = m.upcoming;
  return (
    <p className="mt-1 text-sm font-medium text-notice-ink">
      {dayLabel(toDate(from))}起改為：{regimenText({ name, dosage, instructions, times })}
    </p>
  );
}

/** 新增或修改藥品 */
function MedicationDialog({
  elderId,
  medication,
  onClose,
}: {
  elderId: string;
  medication?: Medication;
  onClose: () => void;
}) {
  const current = medication?.upcoming ?? medication;
  const { base } = useFamily();
  const [times, setTimes] = useState(current?.times ?? ['08:00']);
  const [startDate, setStartDate] = useState(today());
  const now = toTime(new Date());
  const sorted = [...new Set(times.filter(Boolean))].sort();
  const next = sorted.find((t) => t > now);
  return (
    <FormDialog
      title={medication ? '修改藥品' : '新增藥品'}
      submitLabel={medication ? '儲存修改' : '新增藥品'}
      done={medication ? '藥品已修改' : '藥品已新增'}
      onClose={onClose}
      onSubmit={({ name, dosage, instructions, firstTime, startsFrom, confirm }) => {
        const fields = { name, dosage, instructions, times: sorted, confirmAllergy: confirm === 'on' };
        return medication
          ? api(`${base}/medications/${medication.id}`, 'PUT', { ...fields, startsTomorrow: startsFrom === 'tomorrow' })
          : api(`${base}/medications`, 'POST', { ...fields, elderId, startDate, firstTime: firstTime || null });
      }}
    >
      <p>
        請依藥袋上的內容填寫。
        {medication && '過去的服藥紀錄會保留當時的內容，不會跟著改變。'}
      </p>
      <TextField name="name" label="藥品名稱" defaultValue={current?.name} />
      <TextField name="dosage" label="每次用量" placeholder="例如：1 顆" defaultValue={current?.dosage} />
      <TextField
        name="instructions"
        label="服用方式"
        placeholder="例如：飯後"
        defaultValue={current?.instructions ?? ''}
      />
      {!medication && (
        <TextField
          name="startDate"
          label="開始日期"
          type="date"
          value={startDate}
          onChange={(e) => setStartDate(e.target.value)}
        />
      )}
      {times.map((time, i) => (
        <TextField
          key={i}
          name="times"
          label={`每天第 ${i + 1} 次`}
          type="time"
          value={time}
          onChange={(e) => setTimes(times.map((t, k) => (k === i ? e.target.value : t)))}
        />
      ))}
      {times.length < 4 && (
        <Button onClick={() => setTimes([...times, ['08:00', '12:00', '18:00', '21:00'][times.length]!])}>
          再加一個時間
        </Button>
      )}
      {medication && (
        <SelectField
          name="startsFrom"
          label="從什麼時候開始（今天已經吃過就選明天）"
          options={[
            ['now', '現在起'],
            ['tomorrow', '明天起'],
          ]}
          defaultValue={medication.upcoming ? 'tomorrow' : 'now'}
        />
      )}
      {!medication && startDate <= today() && sorted.length > 0 && (
        <SelectField
          key={sorted.join()}
          name="firstTime"
          label="從哪一次開始登記"
          options={[
            ['', `下一次（${next ? `今天 ${next}` : `明天 ${sorted[0]}`}）`],
            ...sorted.filter((t) => t !== next).map((t): [string, string] => [t, `今天 ${t}`]),
          ]}
        />
      )}
    </FormDialog>
  );
}

/** 用藥表格共用的欄位。修改紀錄只給家屬看，回診摘要與居服員的頁面不放 */
export const medicationColumns = (withRevisions = false): Column<Medication>[] => [
  {
    label: '藥品',
    cell: (m) => (
      <>
        <strong className={isCurrent(m) ? '' : 'text-soft'}>{m.name}</strong>{' '}
        {!isCurrent(m) && <Tag tone="notice">已停用</Tag>}
        <UpcomingChange medication={m} />
        {withRevisions && <Revisions revisions={m.revisions ?? []} describe={regimenText} />}
      </>
    ),
    phone: 'title',
    className: 'sheet-name',
  },
  { label: '每次用量', cell: (m) => m.dosage, className: 'whitespace-nowrap' },
  { label: '服用方式', cell: (m) => m.instructions },
  { label: '每天', cell: (m) => m.times.join('、'), className: 'tabular-nums' },
];

type Dialog =
  { kind: 'edit' | 'medication' | 'archive' } | { kind: 'change' | 'stop' | 'resume'; medication: Medication };

export function ElderPage() {
  const { base, role } = useFamily();
  const navigate = useNavigate();
  const elder = useElder();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const close = () => setDialog(null);
  const isPrimary = role === 'PRIMARY';

  return (
    <Loaded query={elder}>
      {(e) => (
        <>
          <PageHeader title={e.name}>
            <ButtonLink to={`/elders/${e.id}/summary`}>回診摘要</ButtonLink>
            <ButtonLink to={`/elders/${e.id}/handover`}>交接單</ButtonLink>
            {isPrimary && <Button onClick={() => setDialog({ kind: 'edit' })}>編輯資料</Button>}
          </PageHeader>
          <Card title="基本資料">
            <Facts
              items={[
                ['生日', `${e.birthDate.slice(0, 10)}（${age(e.birthDate)} 歲）`],
                ['居住縣市', e.city ?? '未填寫'],
                ['慢性病史', e.chronicConditions ?? '未填寫'],
                ['過敏', <Allergies key="allergies" value={e.allergies} />],
                [
                  '緊急聯絡',
                  <>
                    {e.emergencyContactName ?? '未填寫'}{' '}
                    {e.emergencyContactPhone && (
                      <a
                        className="ml-2 font-semibold whitespace-nowrap underline"
                        href={`tel:${e.emergencyContactPhone}`}
                      >
                        <Phone size={16} className="mr-1 inline align-[-2px]" aria-hidden />
                        {e.emergencyContactPhone}
                      </a>
                    )}
                  </>,
                ],
                ['注意事項', e.notes ?? '無'],
              ]}
            />
          </Card>
          <HealthPanel elder={e} />
          <AlertRules elder={e} />
          <Card
            title="用藥"
            action={
              isPrimary && (
                <Button onClick={() => setDialog({ kind: 'medication' })}>
                  <Plus size={20} aria-hidden />
                  新增藥品
                </Button>
              )
            }
          >
            {e.medications.length === 0 ? (
              <p>還沒有用藥資料。</p>
            ) : (
              <DataTable
                rows={e.medications}
                rowKey={(m) => m.id}
                label="用藥"
                columns={[
                  ...medicationColumns(true),
                  isPrimary && {
                    label: '處理',
                    cell: (m) =>
                      m.endDate ? (
                        <Button
                          variant="quiet"
                          aria-label={`恢復${m.name}`}
                          onClick={() => setDialog({ kind: 'resume', medication: m })}
                        >
                          恢復
                        </Button>
                      ) : (
                        <span className="flex">
                          <Button
                            variant="quiet"
                            aria-label={`修改${m.name}`}
                            onClick={() => setDialog({ kind: 'change', medication: m })}
                          >
                            修改
                          </Button>
                          <Button variant="danger" onClick={() => setDialog({ kind: 'stop', medication: m })}>
                            停用
                          </Button>
                        </span>
                      ),
                    className: 'w-36',
                  },
                ]}
              />
            )}
          </Card>
          {e.medications.length > 0 && <DosePanel elderId={e.id} />}
          {isPrimary && (
            <Button variant="danger" className="-ml-3" onClick={() => setDialog({ kind: 'archive' })}>
              移除這位長輩
            </Button>
          )}

          {dialog?.kind === 'edit' && <ElderDialog elder={e} onClose={close} />}
          {dialog?.kind === 'medication' && <MedicationDialog elderId={e.id} onClose={close} />}
          {dialog?.kind === 'change' && (
            <MedicationDialog elderId={e.id} medication={dialog.medication} onClose={close} />
          )}
          {dialog?.kind === 'resume' && (
            <FormDialog
              title={`恢復${dialog.medication.name}？`}
              submitLabel="恢復用藥"
              done="藥品已恢復"
              onClose={close}
              onSubmit={({ confirm }) =>
                api(`${base}/medications/${dialog.medication.id}/resume`, 'POST', { confirmAllergy: confirm === 'on' })
              }
            >
              <p>會依原本的用量與時間繼續提醒，停用期間不會列為「沒有登記」。是否恢復用藥請先詢問醫師。</p>
            </FormDialog>
          )}
          {dialog?.kind === 'stop' && (
            <FormDialog
              title={`停用${dialog.medication.name}？`}
              submitLabel="停用藥品"
              done="藥品已停用"
              danger
              onClose={close}
              onSubmit={() => api(`${base}/medications/${dialog.medication.id}/stop`, 'POST')}
            >
              <p>今天起不再提醒，過去的服藥紀錄會保留，今天已登記的仍可以更正。是否停藥請先詢問醫師。</p>
            </FormDialog>
          )}
          {dialog?.kind === 'archive' && (
            <FormDialog
              title={`移除${e.name}？`}
              submitLabel="移除長輩"
              done="長輩已移除"
              danger
              onClose={close}
              onSubmit={async () => {
                await api(`${base}/elders/${e.id}`, 'DELETE');
                navigate('/elders', { replace: true });
              }}
            >
              <p>所有成員都不會再看到這位長輩的日誌、用藥、任務與行程。目前無法從畫面上復原。</p>
            </FormDialog>
          )}
        </>
      )}
    </Loaded>
  );
}

/** 給醫師看的摘要：最近 14 天 */
export function VisitSummary() {
  const { id } = useParams();
  const { base } = useFamily();
  const from = addDays(today(), -13); // 含今天共 14 天，與服藥情況一致
  const elder = useElder();
  const logs = useGet<Paged<CareLog>>(
    `${base}/care-logs${query({ elderId: id, type: 'CONDITION,HANDOVER,INCIDENT', from, size: 100 })}`,
  );
  return (
    <Loaded query={elder}>
      {(e) => (
        <>
          <PageHeader
            title={`${e.name}的回診摘要`}
            note={`給醫師看。${dayLabel(from)} 到 ${dayLabel(today())}，由家屬與照顧人員記錄`}
          >
            <ButtonLink to={`/elders/${e.id}`}>返回</ButtonLink>
            <Button variant="primary" onClick={() => window.print()}>
              <Printer size={20} aria-hidden />
              列印
            </Button>
          </PageHeader>
          <PaperForm>
            <PaperRow title="想問的問題">
              {e.visits.map((v) => (
                <p key={v.id} className="whitespace-pre-wrap">
                  <span className="block text-sm text-soft">
                    {v.title}，{momentLabel(v.startsAt)}
                  </span>
                  {v.questionsToAsk ?? '尚未填寫。可以在行事曆的回診行程中加入。'}
                </p>
              ))}
              {e.visits.length === 0 && <p>沒有排定的回診。可以在行事曆新增回診並寫下問題。</p>}
            </PaperRow>
            <PaperRow title="過敏">
              <p>
                <Allergies value={e.allergies} />
              </p>
            </PaperRow>
            <PaperRow title="病史">
              <p>
                {age(e.birthDate)} 歲，{e.chronicConditions ?? '未填寫病史'}
              </p>
            </PaperRow>
            <PaperRow title="目前用藥">
              {e.medications.some(isCurrent) ? (
                <DataTable
                  columns={medicationColumns()}
                  rows={e.medications.filter(isCurrent)}
                  rowKey={(m) => m.id}
                  label="目前用藥"
                />
              ) : (
                <p>沒有記錄用藥。</p>
              )}
            </PaperRow>
            <PaperRow title="服藥情況" note="最近 14 天">
              <DoseSummary elderId={e.id} />
            </PaperRow>
            <PaperRow title="健康數值">
              <HealthTable records={e.health.filter((r) => toDate(r.measuredAt) >= from)} />
            </PaperRow>
            <PaperRow title="身體狀況" note="含異常與交接">
              <Loaded query={logs}>
                {(data) => {
                  const items = notableLogs(data.items);
                  return items.length === 0 ? <p>最近 14 天沒有紀錄。</p> : <LogTable logs={items} hideElder />;
                }}
              </Loaded>
            </PaperRow>
          </PaperForm>
        </>
      )}
    </Loaded>
  );
}
