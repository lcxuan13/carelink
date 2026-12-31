import { useQueryClient } from '@tanstack/react-query';
import { CalendarDays, ChevronRight, ClipboardList, House, type LucideIcon, MapPinned } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Form, TextField, type Values } from '../components/form';
import { HandoverScene, type Side } from '../components/HandoverScene';
import { Button, Card } from '../components/ui';
import { Logo } from '../components/visuals';
import { api } from '../lib/api';
import { sessionKey, useIsDemo } from '../lib/hooks';
import { showToast } from '../lib/toast';
import type { Elder, Session } from '../types';
import { pendingInvite } from './Onboarding';

/** 封面與登入頁共用的版面：左邊是標題與操作，右邊是交接插圖。isForm 時表單較高，標題縮小並從上方排起 */
const Cover = ({
  menu,
  side = null,
  isForm,
  children,
}: {
  menu?: ReactNode;
  side?: Side;
  isForm?: boolean;
  children: ReactNode;
}) => (
  <div className="flex min-h-dvh flex-col overflow-x-clip">
    <header className="mx-auto flex w-full max-w-[1240px] items-center justify-between gap-6 px-5 pt-7 sm:px-10">
      <Logo />
      {menu}
    </header>
    <div
      className={`mx-auto grid w-full max-w-[1240px] flex-1 gap-x-10 gap-y-8 px-5 pt-9 pb-8 sm:px-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] ${
        isForm ? 'content-start items-start lg:pt-14' : 'items-center lg:pt-0 lg:pb-[15vh]'
      }`}
    >
      <div className="relative z-1">
        <h1
          className={`text-[2.6rem] leading-tight whitespace-nowrap ${isForm ? 'lg:text-[3.2rem]' : 'lg:text-[4.3rem]'}`}
        >
          長照交接系統
        </h1>
        <p className={`mt-3 text-xl text-[#454955] ${isForm ? '' : 'lg:mt-4 lg:text-[1.75rem]'}`}>
          換誰照顧，都接得上。
        </p>
        <div className={`mt-5 mb-8 h-1 w-40 bg-accent ${isForm ? '' : 'lg:mb-10'}`} />
        <main>{children}</main>
      </div>
      <HandoverScene side={side} />
    </div>
  </div>
);

export const Centered = ({ title, note, children }: { title: string; note: ReactNode; children: ReactNode }) => (
  <Cover isForm>
    <h2>{title}</h2>
    <p className="mb-5 text-soft">{note}</p>
    {children}
  </Cover>
);

type Role = 'primary' | 'caregiver';

/** 封面選單：點了會以主要照顧者的示範帳號進入，並直接開到那一頁 */
const menuItems: [target: string, label: string, Icon: LucideIcon][] = [
  ['/dashboard', '今天', CalendarDays],
  ['handover', '交接單', ClipboardList],
  ['/resources', '長照資源', MapPinned],
];

/** 展示版：不用註冊，直接用示範帳號進入 */
function DemoCover() {
  const client = useQueryClient();
  const navigate = useNavigate();
  const [pending, setPending] = useState<Role | null>(null);
  const [pointed, setPointed] = useState<Role | null>(null);
  async function enter(role: Role, target = '/dashboard') {
    setPending(role);
    try {
      await api('/auth/demo', 'POST', { role });
      let path = target;
      if (target === 'handover') {
        const { memberships } = await api<Session>('/auth/me');
        const [elder] = await api<Elder[]>(`/families/${memberships[0]?.familyId}/elders`);
        path = elder ? `/elders/${elder.id}/handover` : '/elders';
      }
      await client.invalidateQueries({ queryKey: sessionKey });
      navigate(path);
    } catch (err) {
      showToast((err as Error).message, true);
      setPending(null);
    }
  }
  const shown = pending ?? pointed;
  const entry = (role: Role) => ({
    className: 'group w-full',
    disabled: pending !== null,
    onClick: () => enter(role),
    onPointerEnter: () => setPointed(role),
    onPointerLeave: () => setPointed(null),
    onFocus: () => setPointed(role),
    onBlur: () => setPointed(null),
  });
  const arrow = <ChevronRight size={20} className="transition-transform group-hover:translate-x-1" aria-hidden />;
  const menu = (
    <nav aria-label="封面選單" className="hidden items-center md:flex">
      <span className="nav-here flex min-h-12 items-center gap-2 px-5" aria-current="page">
        <House size={20} aria-hidden />
        <span>首頁</span>
      </span>
      {menuItems.map(([target, label, Icon]) => (
        <button
          key={target}
          type="button"
          disabled={pending !== null}
          onClick={() => enter('primary', target)}
          className="flex items-center gap-2 border-l border-line px-5 py-1 last:pr-0 hover:underline hover:decoration-accent hover:decoration-3 hover:underline-offset-8"
        >
          <Icon size={20} aria-hidden />
          {label}
        </button>
      ))}
    </nav>
  );
  return (
    <Cover menu={menu} side={shown === 'primary' ? 'family' : shown}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Button variant="primary" {...entry('primary')}>
          {pending === 'primary' ? '準備示範資料…' : '以主要照顧者身分體驗'}
          {arrow}
        </Button>
        <Button {...entry('caregiver')}>
          {pending === 'caregiver' ? '準備示範資料…' : '以居服員身分體驗'}
          {arrow}
        </Button>
      </div>
      <p className="mt-4 text-sm text-soft">模擬系統，資料 24 小時後自動刪除，請勿輸入真實個資。</p>
    </Cover>
  );
}

function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const client = useQueryClient();
  const isRegister = mode === 'register';
  const isDemo = useIsDemo();
  async function submit({ email = '', password = '', displayName = '' }: Values) {
    await api(`/auth/${mode}`, 'POST', isRegister ? { email, password, displayName } : { email, password });
    await client.invalidateQueries({ queryKey: sessionKey });
  }
  if (isDemo) return <DemoCover />;
  return (
    <Centered
      title={isRegister ? '建立帳號' : '登入'}
      note={pendingInvite.get() ? '完成後就能加入家人的照顧群組。' : '和家人一起記錄、分工與安排照護。'}
    >
      <Card className="mb-4">
        <Form key={mode} submitLabel={isRegister ? '建立帳號' : '登入'} onSubmit={submit}>
          {isRegister && <TextField name="displayName" label="姓名" autoComplete="name" />}
          <TextField name="email" label="Email" type="email" autoComplete="email" />
          <TextField
            name="password"
            label={isRegister ? '密碼（至少 8 個字）' : '密碼'}
            type="password"
            autoComplete={isRegister ? 'new-password' : 'current-password'}
          />
        </Form>
      </Card>
      <Link
        className="inline-flex min-h-12 items-center font-semibold text-brand underline"
        to={isRegister ? '/login' : '/register'}
      >
        {isRegister ? '已經有帳號，前往登入' : '還沒有帳號，建立一個'}
      </Link>
    </Centered>
  );
}

export const Login = () => <AuthPage mode="login" />;
export const Register = () => <AuthPage mode="register" />;
