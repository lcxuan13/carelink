import { CalendarPlus, PhoneCall, Printer } from 'lucide-react';
import { useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { ChangeList, sinceLabel } from '../components/Changes';
import { doseResultText } from '../components/DoseDialog';
import { FilterSelect, FormDialog, TextField } from '../components/form';
import { type Column, DataTable, PaperForm, PaperRow } from '../components/Table';
import { Button, ButtonLink, Card, Empty, Loaded, Notice, PageHeader, Pager } from '../components/ui';
import { api, query } from '../lib/api';
import { addDays, age, dayLabel, momentLabel, toDate, today, toTime, toTimestamp } from '../lib/date';
import { useElders, useFamily, useGet } from '../lib/hooks';
import { cities, healthOrder, healthTypes, healthValue, isFlagged } from '../lib/labels';
import type {
  Appointment,
  CareLog,
  Changes,
  DoseHistory,
  Elder,
  HealthRecord,
  Medication,
  Paged,
  Resource,
} from '../types';
import { EndFields } from './Calendar';
import { LogTable } from './CareLogs';
import { isCurrent, UpcomingChange, useElder } from './ElderDetail';
import { Allergies } from './Elders';
import { providerColumns } from './Resources';

const useRespites = () => useGet<Appointment[]>(`${useFamily().base}/respites`);
const period = (a: Appointment) => `${momentLabel(a.startsAt)} 到 ${momentLabel(a.endsAt!)}`;

const Call1966 = () => (
  <a
    href="tel:1966"
    className="inline-flex min-h-12 items-center gap-2 rounded-xs bg-brand px-4 font-semibold text-white hover:bg-brand-deep"
  >
    <PhoneCall size={20} aria-hidden />
    撥打 1966
  </a>
);

/** 只把時間記在家庭行事曆，不會向機構預約 */
function RespiteDialog({ elder, resource, onClose }: { elder: Elder; resource?: Resource; onClose: () => void }) {
  const { base } = useFamily();
  const start = addDays(today(), 7);
  return (
    <FormDialog
      title={`安排${elder.name}的喘息`}
      submitLabel="排進行事曆"
      done="已排進家庭行事曆"
      onClose={onClose}
      onSubmit={({ title, location, date = '', time = '', endDate = '', endTime = '', confirm }) =>
        api(`${base}/appointments`, 'POST', {
          elderId: elder.id,
          type: 'RESPITE',
          title,
          location,
          startsAt: toTimestamp(date, time),
          endsAt: toTimestamp(endDate, endTime),
          resourceId: resource?.id ?? null,
          confirmOverlap: confirm === 'on',
        })
      }
    >
      <Notice>這裡只會讓家人看到時間，不會向機構預約。請先打電話和機構確認。</Notice>
      <TextField name="title" label="名稱" defaultValue="喘息服務" />
      <TextField name="location" label="機構或地點" maxLength={100} defaultValue={resource?.name.slice(0, 100)} />
      <div className="grid gap-3 min-[420px]:grid-cols-2">
        <TextField name="date" errorName="startsAt" label="開始日期" type="date" defaultValue={start} />
        <TextField name="time" label="開始時間" type="time" defaultValue="09:00" />
      </div>
      <EndFields date={start} />
    </FormDialog>
  );
}

const plannedColumns: Column<Appointment>[] = [
  { label: '長輩', cell: (a) => <strong>{a.elder.name}</strong>, phone: 'title', className: 'whitespace-nowrap' },
  { label: '開始', cell: (a) => momentLabel(a.startsAt), className: 'whitespace-nowrap' },
  { label: '結束', cell: (a) => momentLabel(a.endsAt!), className: 'whitespace-nowrap' },
  { label: '機構或地點', cell: (a) => a.location ?? a.title },
  {
    label: '處理',
    cell: (a) => <ButtonLink to={`/elders/${a.elderId}/handover?respite=${a.id}`}>準備交接單</ButtonLink>,
    className: 'whitespace-nowrap',
  },
];

const Planned = ({ respites }: { respites: Appointment[] }) =>
  respites.length > 0 && (
    <Card title="已排定的喘息">
      <DataTable columns={plannedColumns} rows={respites} rowKey={(a) => a.id} label="已排定的喘息" />
    </Card>
  );

/** 依機構種類判斷，對應後端的 way */
const ways: [string, string][] = [
  ['', '全部方式'],
  ['住宿', '住進機構，過夜照顧'],
  ['社區', '送到日照等社區機構'],
  ['到家', '照顧人員到家裡'],
  ['其他', '診所、巷弄長照站等'],
];

function Providers({ city, onPick }: { city: string; onPick: (r: Resource) => void }) {
  const [page, setPage] = useState(1);
  const [district, setDistrict] = useState('');
  const [way, setWay] = useState('');
  const districts = useGet<Record<string, string[]>>('/resources/areas').data?.[city] ?? [];
  const list = useGet<Paged<Resource>>(`/resources${query({ category: 'RESPITE', city, district, way, page })}`);
  const change = (set: (value: string) => void) => (value: string) => {
    set(value);
    setPage(1);
  };
  const filter = (
    <div className="mb-4 grid gap-4 sm:grid-cols-2">
      <FilterSelect label="照顧方式" value={way} options={ways} onChange={change(setWay)} />
      <FilterSelect
        label="行政區"
        value={district}
        options={[['', '全部行政區'], ...districts.map((d): [string, string] => [d, d])]}
        onChange={change(setDistrict)}
      />
    </div>
  );
  return (
    <Loaded query={list}>
      {(data) =>
        data.items.length === 0 && (district || way) ? (
          <>
            {filter}
            <Empty action={<Call1966 />}>名單上沒有符合的單位，可以改選其他行政區或照顧方式，或撥打 1966 詢問。</Empty>
          </>
        ) : data.items.length === 0 ? (
          <Empty action={<Call1966 />}>目前沒有收錄{city}的喘息機構名單。請撥打 1966，或詢問負責的個案管理員。</Empty>
        ) : (
          <>
            {filter}
            <p className="mb-3 text-soft">
              {city}
              {district}有 {data.total}{' '}
              個政府特約的喘息單位。能提供的服務和名額會變動，請先打電話確認；特約期限已過的，也要問有沒有續約。
            </p>
            <DataTable
              rows={data.items}
              rowKey={(r) => r.id}
              label="喘息機構"
              columns={[
                ...providerColumns,
                {
                  label: '處理',
                  cell: (r) => (
                    <Button onClick={() => onPick(r)} aria-label={`把${r.name}排進行事曆`}>
                      <CalendarPlus size={20} aria-hidden />
                      排進行事曆
                    </Button>
                  ),
                  className: 'whitespace-nowrap',
                },
              ]}
            />
            <Pager page={data.page} pageCount={data.pageCount} onChange={setPage} />
          </>
        )
      }
    </Loaded>
  );
}

function Planner({ elders }: { elders: Elder[] }) {
  const [elderId, setElderId] = useState(elders[0]!.id);
  const elder = elders.find((e) => e.id === elderId) ?? elders[0]!;
  const [chosenCity, setCity] = useState<string | null>(null);
  const city = chosenCity ?? elder.city ?? '';
  const [picking, setPicking] = useState<Resource | 'none' | null>(null);
  return (
    <>
      <Card
        title="找喘息機構"
        action={
          <Button onClick={() => setPicking('none')}>
            <CalendarPlus size={20} aria-hidden />
            已經找好了，直接排時間
          </Button>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <FilterSelect
            label="要讓誰接受照顧"
            value={elder.id}
            options={elders.map((e) => [e.id, e.name])}
            onChange={(id) => {
              setElderId(id);
              setCity(null);
            }}
          />
          <FilterSelect
            label="縣市"
            value={city}
            options={[['', '請選擇'], ...cities.map((c): [string, string] => [c, c])]}
            onChange={setCity}
          />
        </div>
        <p className="mt-4 text-sm text-soft">政府補助的喘息要先經過長照需要等級評估，還沒評估請先撥打 1966。</p>
      </Card>
      {city ? (
        <Providers key={city} city={city} onPick={setPicking} />
      ) : (
        <Empty>選擇縣市後，會列出當地的喘息機構。可以在長輩資料裡填寫居住縣市，下次就不用再選。</Empty>
      )}
      {picking && (
        <RespiteDialog
          elder={elder}
          resource={picking === 'none' ? undefined : picking}
          onClose={() => setPicking(null)}
        />
      )}
    </>
  );
}

export function Respite() {
  const elders = useElders();
  const respites = useRespites();
  return (
    <>
      <PageHeader title="安排喘息" />
      <Planned respites={respites.data ?? []} />
      <Loaded query={elders}>
        {(list) => (list.length ? <Planner elders={list} /> : <Empty>還沒有長輩資料，請先新增長輩。</Empty>)}
      </Loaded>
    </>
  );
}

/** 接手的人上次照顧之後，改了哪些用藥、數值與注意事項 */
function SinceLastTime() {
  const { id } = useParams();
  const [since, setSince] = useState('');
  const changes = useGet<Changes>(`${useFamily().base}/elders/${id}/changes${query({ since })}`);
  return (
    <PaperRow title="上次到現在的變化" note={changes.data && sinceLabel(changes.data)}>
      <label className="no-print flex flex-wrap items-center gap-x-3 border-b border-grid text-sm font-semibold">
        改從哪一天算起
        <input
          type="date"
          max={today()}
          value={since}
          onChange={(e) => setSince(e.target.value <= today() ? e.target.value : '')}
          className="min-h-10 rounded-xs border border-rule bg-white px-3 text-base font-normal"
        />
      </label>
      <Loaded query={changes}>{(data) => <ChangeList changes={data} />}</Loaded>
    </PaperRow>
  );
}

const latestColumns: Column<HealthRecord>[] = [
  {
    label: '項目',
    cell: (r) => healthTypes[r.type].label,
    phone: 'title',
    className: 'w-28 whitespace-nowrap',
  },
  {
    label: '數值',
    cell: (r) => <strong className={isFlagged(r) ? 'text-danger' : ''}>{healthValue(r)}</strong>,
  },
  { label: '測量時間', cell: (r) => momentLabel(r.measuredAt), className: 'whitespace-nowrap' },
];

/** 用藥依時間排成一列一次，接手的人照著時間做。doses 是今天的登記，草稿時不顯示 */
function MedicationSchedule({ medications, doses }: { medications: Medication[]; doses?: DoseHistory }) {
  const now = toTime(new Date());
  const rows = medications
    .flatMap((m) => m.times.map((time) => ({ m, time })))
    .sort((a, b) => a.time.localeCompare(b.time));
  const find = (id: string, time: string) => doses?.items.find((d) => d.medicationId === id && d.time === time);
  // 今天登記過、但不在上面的（例如今天停用或改了時間），另外列出，避免重複給藥
  const others = (doses?.items ?? []).filter(
    (d) => d.record && !rows.some(({ m, time }) => m.id === d.medicationId && time === d.time),
  );
  return (
    <>
      <DataTable
        rows={rows}
        rowKey={({ m, time }) => `${m.id} ${time}`}
        label="用藥"
        columns={[
          { label: '時間', cell: (r) => r.time, phone: 'title', className: 'w-20 tabular-nums' },
          {
            label: '藥品',
            cell: ({ m }) => (
              <>
                <strong>{m.name}</strong>
                <UpcomingChange medication={m} />
              </>
            ),
            phone: 'title',
          },
          { label: '每次用量', cell: ({ m }) => m.dosage, className: 'whitespace-nowrap' },
          { label: '服用方式', cell: ({ m }) => m.instructions },
          doses !== undefined && {
            label: '今天的登記',
            cell: ({ m, time }) => {
              const dose = find(m.id, time);
              return dose ? doseResultText(dose) : time > now ? '未到時間' : '';
            },
          },
        ]}
      />
      {others.length > 0 && (
        <p className="border-t border-grid">
          今天另外登記過：{others.map((d) => `${d.time} ${d.name}，${d.dosage} ${doseResultText(d)}`).join('、')}
        </p>
      )}
    </>
  );
}

/** 給接手的人看的交接單，可列印。respite 為空時是沒有排定喘息的一般交接 */
function HandoverSheet({
  respite,
  planned,
  onSelect,
}: {
  respite: Appointment | null;
  planned: Appointment[];
  onSelect: (respiteId: string) => void;
}) {
  const { id } = useParams();
  const { base } = useFamily();
  const from = addDays(today(), -6);
  const elder = useElder();
  const logs = useGet<Paged<CareLog>>(`${base}/care-logs${query({ elderId: id, from })}`);
  const doses = useGet<DoseHistory>(`${base}/elders/${id}/doses?days=1`);
  const startDate = respite && toDate(respite.startsAt);
  const isDraft = startDate !== null && today() < startDate;
  const preparedAt = new Date(elder.dataUpdatedAt).toISOString();
  return (
    <Loaded query={elder}>
      {(e) => {
        const latest = healthOrder.flatMap((t) => e.health.find((r) => r.type === t) ?? []);
        const medications = e.medications.filter(isCurrent);
        return (
          <>
            <PageHeader
              title={
                <>
                  {e.name}的交接單{isDraft && <span className="inline-block">（草稿）</span>}
                </>
              }
              note={`給接手的人看。整理時間：${momentLabel(preparedAt)}。由家屬與照顧人員記錄`}
            >
              <ButtonLink to={`/elders/${e.id}`}>返回</ButtonLink>
              <Button variant="primary" onClick={() => window.print()}>
                <Printer size={20} aria-hidden />
                列印
              </Button>
            </PageHeader>
            {planned.length > 1 && (
              <div className="no-print mb-5 max-w-md">
                <FilterSelect
                  label="哪一段喘息"
                  value={respite?.id ?? ''}
                  options={planned.map((a) => [a.id, period(a)])}
                  onChange={onSelect}
                />
              </div>
            )}
            {isDraft && (
              <div className="mb-5">
                <Notice lead="這是草稿">
                  喘息從 {dayLabel(startDate!)} 開始，請在交接當天重新打開並列印，內容才會是最新的。
                </Notice>
              </div>
            )}
            <PaperForm>
              {respite && (
                <PaperRow title="接手時間">
                  <p>
                    <strong>{period(respite)}</strong>
                    <span className="block">
                      {[respite.location ?? respite.title, respite.resource?.phone].filter(Boolean).join('　')}
                    </span>
                  </p>
                </PaperRow>
              )}
              <PaperRow title="過敏">
                <p>
                  <Allergies value={e.allergies} ask />
                </p>
              </PaperRow>
              <PaperRow title="注意事項">
                <p className="whitespace-pre-wrap">{e.notes ?? '未填寫'}</p>
              </PaperRow>
              <PaperRow title="病史">
                <p>
                  {age(e.birthDate)} 歲，{e.chronicConditions ?? '未填寫病史'}
                </p>
              </PaperRow>
              <PaperRow title="緊急聯絡">
                <p>{[e.emergencyContactName, e.emergencyContactPhone].filter(Boolean).join('　') || '未填寫'}</p>
              </PaperRow>
              <SinceLastTime />
              <PaperRow title="用藥">
                {medications.length === 0 ? (
                  <p>沒有記錄用藥。</p>
                ) : isDraft ? (
                  <MedicationSchedule medications={medications} />
                ) : (
                  <Loaded query={doses}>
                    {(data) => <MedicationSchedule medications={medications} doses={data} />}
                  </Loaded>
                )}
              </PaperRow>
              {latest.length > 0 && (
                <PaperRow title="最近一次數值">
                  <DataTable columns={latestColumns} rows={latest} rowKey={(r) => r.id} label="最近一次健康數值" />
                </PaperRow>
              )}
              <PaperRow title="最近 7 天的日誌" note={`${dayLabel(from)} 到 ${dayLabel(today())}`}>
                <Loaded query={logs}>
                  {(data) => (
                    <>
                      {data.items.length === 0 ? <p>沒有日誌。</p> : <LogTable logs={data.items} hideElder />}
                      {data.pageCount > 1 && <p className="text-sm text-soft">只顯示最近 {data.items.length} 筆。</p>}
                    </>
                  )}
                </Loaded>
              </PaperRow>
              <PaperRow title="交接時補充" note="列印後手寫">
                <div className="h-28" />
              </PaperRow>
            </PaperForm>
          </>
        );
      }}
    </Loaded>
  );
}

function SelectedHandover({
  respiteId,
  ...props
}: {
  respiteId: string;
  planned: Appointment[];
  onSelect: (id: string) => void;
}) {
  const respite = useGet<Appointment>(`${useFamily().base}/appointments/${respiteId}`);
  return <Loaded query={respite}>{(data) => <HandoverSheet respite={data} {...props} />}</Loaded>;
}

/** 網址的 respite 指定哪一段喘息；從長輩頁打開時沒有指定，用最近的一段 */
export function Handover() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const respites = useRespites();
  return (
    <Loaded query={respites}>
      {(list) => {
        const planned = list.filter((a) => a.elderId === id);
        const respiteId = params.get('respite') ?? planned[0]?.id;
        const onSelect = (next: string) => setParams({ respite: next }, { replace: true });
        if (!respiteId) return <HandoverSheet respite={null} planned={planned} onSelect={onSelect} />;
        return <SelectedHandover respiteId={respiteId} planned={planned} onSelect={onSelect} />;
      }}
    </Loaded>
  );
}
