import { Heart, PhoneCall, Search } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { FilterSelect, inputClass, type Options } from '../components/form';
import { type Column, DataTable } from '../components/Table';
import { Button, Empty, Loaded, PageHeader, Pager, Tag } from '../components/ui';
import { api, query } from '../lib/api';
import { toDate } from '../lib/date';
import { useAction, useElders, useGet } from '../lib/hooks';
import { categoryLabels } from '../lib/labels';
import type { Paged, Resource } from '../types';

const noFilter = { city: '', district: '', category: '', q: '', favorite: '' };
export const external = { target: '_blank', rel: 'noopener noreferrer', className: 'text-brand underline' };

/** 只取第一支號碼供手機撥打，例如 "03-3243049 03-1234567" 或 "05-2168371*7926" */
export const dialable = (phone: string) =>
  /^[\d()\-\s]*\d/
    .exec(phone)?.[0]
    .split(/\s{1,}(?=0|\()/)[0]
    ?.replace(/[^\d]/g, '');

/** 機構名單共用的欄位，長照資源與安排喘息都用同一組 */
export const providerColumns: Column<Resource>[] = [
  {
    label: '機構名稱',
    cell: (r) => (
      <>
        <strong>{r.name}</strong> {!r.isActive && <Tag tone="danger">已從官方名單移除</Tag>}
        <span className="block text-sm font-normal text-soft">
          來源：
          <a href={r.source.pageUrl} target="_blank" rel="noopener noreferrer" className="underline">
            {r.source.provider}
          </a>
          {r.source.lastSyncedAt && `，${toDate(r.source.lastSyncedAt)} 的名單`}
        </span>
      </>
    ),
    phone: 'title',
  },
  {
    label: '地址',
    className: 'min-w-40',
    cell: (r) => (
      <a
        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(r.address === r.city ? `${r.city} ${r.name}` : r.address)}`}
        {...external}
      >
        {r.address === r.city ? '官方名單沒有地址，用機構名稱找地圖' : r.address}
      </a>
    ),
  },
  {
    label: '電話',
    cell: (r) =>
      r.phone && (
        <a className="text-brand underline" href={`tel:${dialable(r.phone)}`}>
          {r.phone.split(' ').map((n) => (
            <span key={n} className="inline-block whitespace-nowrap">
              {n}{' '}
            </span>
          ))}
        </a>
      ),
    className: 'tabular-nums',
  },
  {
    label: '服務內容',
    className: 'min-w-28',
    cell: (r) => [r.serviceItem, r.serviceArea && `服務區域：${r.serviceArea}`].filter(Boolean).join('；'),
  },
];

export function Resources() {
  // 一開始先看第一位長輩住的縣市
  const homeCity = useElders().data?.[0]?.city ?? '';
  const [chosen, setChosen] = useState<Omit<typeof noFilter, 'city'> & { city?: string }>({
    ...noFilter,
    city: undefined,
  });
  const filter = { ...chosen, city: chosen.city ?? homeCity };
  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState('');
  const areas = useGet<Record<string, string[]>>('/resources/areas').data ?? {};
  const resources = useGet<Paged<Resource>>(`/resources${query({ ...filter, page })}`);
  const action = useAction();

  const change = (patch: Partial<typeof noFilter>) => {
    setChosen({ ...filter, ...patch });
    setPage(1);
  };
  const search = (e: FormEvent) => {
    e.preventDefault();
    change({ q: keyword.trim() });
  };
  const clear = () => {
    setKeyword('');
    change(noFilter);
  };
  const all = (label: string, values: string[]): Options => [
    ['', label],
    ...values.map((v): [string, string] => [v, v]),
  ];

  return (
    <>
      <PageHeader title="長照資源" note={resources.data && `符合條件 ${resources.data.total} 筆`} />
      <section className="mb-6 flex flex-wrap items-center justify-between gap-4 border border-rule bg-white p-4 sm:px-5">
        <div>
          <h2>要申請政府長照服務？</h2>
          <p>
            週一至週五 08:30–17:30（中午休息）。
            <a
              href="https://1966.gov.tw/LTC/cp-6533-70777-207.html"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-brand underline"
            >
              查看申請方式
            </a>
          </p>
        </div>
        <a
          href="tel:1966"
          className="flex min-h-14 items-center gap-3 rounded-xs bg-brand px-5 text-2xl font-bold text-white hover:bg-brand-deep"
        >
          <PhoneCall aria-hidden />
          撥打 1966
        </a>
      </section>
      <div className="mb-6">
        <div className="mb-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <FilterSelect
            label="縣市"
            value={filter.city}
            options={all('全部縣市', Object.keys(areas))}
            onChange={(city) => change({ city, district: '' })}
          />
          <FilterSelect
            label="行政區"
            value={filter.district}
            options={all(filter.city ? '全部行政區' : '請先選縣市', areas[filter.city] ?? [])}
            onChange={(district) => change({ district })}
          />
          <FilterSelect
            label="服務類別"
            value={filter.category}
            options={[['', '全部類別'], ...(Object.entries(categoryLabels) as Options)]}
            onChange={(category) => change({ category })}
          />
          <FilterSelect
            label="顯示範圍"
            value={filter.favorite}
            options={[
              ['', '全部機構'],
              ['1', '只看收藏'],
            ]}
            onChange={(favorite) => change({ favorite })}
          />
        </div>
        <form onSubmit={search} role="search" className="flex items-end gap-3">
          <label className="block min-w-0 flex-1 text-sm font-semibold">
            機構名稱或地址
            <input
              className={`${inputClass} text-base`}
              value={keyword}
              maxLength={50}
              onChange={(e) => setKeyword(e.target.value)}
            />
          </label>
          <Button type="submit" variant="primary">
            <Search size={20} aria-hidden />
            搜尋
          </Button>
        </form>
      </div>
      <Loaded query={resources}>
        {(data) =>
          data.items.length === 0 ? (
            <Empty action={<Button onClick={clear}>清除篩選</Button>}>
              沒有符合條件的機構。喘息服務涵蓋全國，其他類別只收錄有公開名單的縣市。找不到時請撥打 1966 詢問。
            </Empty>
          ) : (
            <>
              <DataTable
                rows={data.items}
                rowKey={(r) => r.id}
                label="機構名單"
                columns={[
                  {
                    label: '類別',
                    cell: (r) => categoryLabels[r.category],
                    phone: 'inline',
                    className: 'whitespace-nowrap',
                  },
                  ...providerColumns,
                  {
                    label: '收藏',
                    phone: 'full',
                    cell: (r) => (
                      <Button
                        variant="quiet"
                        disabled={action.isPending}
                        aria-label={`${r.isFavorite ? '取消收藏' : '收藏'}${r.name}`}
                        onClick={() =>
                          action.mutate({
                            run: () => api(`/resources/${r.id}/favorite`, r.isFavorite ? 'DELETE' : 'PUT'),
                            done: r.isFavorite ? '已取消收藏' : '已收藏',
                          })
                        }
                      >
                        <Heart size={18} fill={r.isFavorite ? 'currentColor' : 'none'} aria-hidden />
                        {r.isFavorite ? '取消' : '收藏'}
                      </Button>
                    ),
                  },
                ]}
              />
              <Pager page={data.page} pageCount={data.pageCount} onChange={setPage} />
            </>
          )
        }
      </Loaded>
      <p className="mt-6 text-sm text-soft">
        喘息服務來自衛生福利部的長照特約單位名單，其他類別來自政府資料開放平臺，依
        <a href="https://data.gov.tw/license" {...external}>
          政府資料開放授權條款第 1 版
        </a>
        使用。服務內容與名額請直接向機構確認。
      </p>
    </>
  );
}
