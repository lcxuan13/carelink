import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Link } from 'react-router';

/** primary 每頁最多一個；quiet 用於編輯等次要動作；danger 用於刪除，滑過才變紅，讓紅色保留給異常；delete 只用在確認視窗 */
type Variant = 'primary' | 'secondary' | 'quiet' | 'danger' | 'delete';

const buttonClass = (variant: Variant) =>
  `inline-flex min-h-12 items-center justify-center gap-2 rounded-xs py-2 font-semibold whitespace-nowrap transition-colors disabled:opacity-60 ${
    {
      primary: 'px-4 bg-brand text-white hover:bg-brand-deep',
      secondary: 'border px-4 border-rule bg-white text-brand hover:bg-brand-tint',
      quiet: 'px-3 text-brand underline underline-offset-4 hover:bg-brand-tint',
      danger: 'px-3 text-soft underline underline-offset-4 hover:bg-danger-tint hover:text-danger',
      delete: 'px-4 bg-danger text-white hover:bg-[#8a1c16]',
    }[variant]
  }`;

export function Button({
  variant = 'secondary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button type="button" className={`${buttonClass(variant)} ${className}`} {...props} />;
}

export const ButtonLink = ({
  to,
  variant = 'secondary',
  children,
}: {
  to: string;
  variant?: Variant;
  children: ReactNode;
}) => (
  <Link to={to} className={buttonClass(variant)}>
    {children}
  </Link>
);

export function PageHeader({
  title,
  note,
  avatar,
  children,
}: {
  title: ReactNode;
  note?: ReactNode;
  avatar?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
      <div className="flex min-w-0 items-center gap-4">
        {avatar}
        <div className="min-w-0">
          <h1>{title}</h1>
          {note && <p className="mt-1 text-soft">{note}</p>}
        </div>
      </div>
      <div className="no-print flex flex-wrap gap-3">{children}</div>
    </header>
  );
}

/** 頁面中的一段：標題、右側的操作與內容 */
export const Card = ({
  title,
  action,
  className = '',
  children,
}: {
  title?: ReactNode;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) => (
  <section className={`mb-9 ${className}`}>
    {title && (
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <h2>{title}</h2>
        {action}
      </div>
    )}
    {children}
  </section>
);

/** 需要先看的說明，用框線與螢光筆標出來，不用整塊底色 */
export const Notice = ({ lead, children }: { lead?: string; children: ReactNode }) => (
  <p className="border border-ink bg-white px-4 py-3">
    {lead && <span className="marked mr-2">{lead}</span>}
    {children}
  </p>
);

const tones = {
  brand: 'border border-line text-soft',
  notice: 'border border-notice-ink text-notice-ink',
  done: 'border border-line text-soft',
  danger: 'bg-danger-tint text-danger',
};
export const Tag = ({ tone = 'brand', children }: { tone?: keyof typeof tones; children: ReactNode }) => (
  <span className={`inline-block px-2 py-px text-sm font-medium ${tones[tone]}`}>{children}</span>
);

export const Empty = ({ children, action }: { children: ReactNode; action?: ReactNode }) => (
  <section className="mb-9 border border-rule bg-white px-5 py-5">
    <div className={action ? 'mb-4' : ''}>{children}</div>
    {action}
  </section>
);

interface QueryState<T> {
  data: T | undefined;
  error: Error | null;
  refetch: () => unknown;
}

/** 統一處理載入中與錯誤，讓每個頁面只需要寫有資料時的畫面 */
export function Loaded<T>({ query, children }: { query: QueryState<T>; children: (data: T) => ReactNode }) {
  if (query.data !== undefined) return children(query.data);
  if (query.error) {
    return <Empty action={<Button onClick={() => query.refetch()}>重試</Button>}>{query.error.message}</Empty>;
  }
  return (
    <div role="status" className="space-y-5">
      <span className="sr-only">載入中…</span>
      {[1, 2].map((i) => (
        <div key={i} className="h-36 border-t border-line bg-page motion-safe:animate-pulse" />
      ))}
    </div>
  );
}

export function Pager({
  page,
  pageCount,
  onChange,
}: {
  page: number;
  pageCount: number;
  onChange: (page: number) => void;
}) {
  if (pageCount <= 1) return null;
  const go = (next: number) => {
    onChange(next);
    window.scrollTo({ top: 0 });
  };
  return (
    <nav className="mt-6 flex items-center justify-center gap-4" aria-label="分頁">
      <Button disabled={page <= 1} onClick={() => go(page - 1)}>
        <ChevronLeft size={20} aria-hidden />
        上一頁
      </Button>
      <span>
        第 {page} / {pageCount} 頁
      </span>
      <Button disabled={page >= pageCount} onClick={() => go(page + 1)}>
        下一頁
        <ChevronRight size={20} aria-hidden />
      </Button>
    </nav>
  );
}
