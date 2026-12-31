import {
  BookHeart,
  CalendarDays,
  Coffee,
  Ellipsis,
  HeartHandshake,
  type LucideIcon,
  MapPinned,
  MessageCircleQuestion,
  Package,
  Settings,
  Sun,
  Users,
} from 'lucide-react';
import { Link, NavLink, Outlet } from 'react-router';
import { useFamily, useIsDemo, useSession } from '../lib/hooks';
import { roleLabels } from '../lib/labels';
import { Avatar, Logo } from './visuals';

type NavItem = [to: string, label: string, icon: LucideIcon];

export const navItems: NavItem[] = [
  ['/dashboard', '今天', Sun],
  ['/care-logs', '照護日誌', BookHeart],
  ['/calendar', '行事曆', CalendarDays],
  ['/elders', '長輩', HeartHandshake],
  ['/respite', '安排喘息', Coffee],
  ['/supplies', '耗材', Package],
  ['/resources', '長照資源', MapPinned],
  ['/family', '照顧成員', Users],
  ['/assistant', '助理', MessageCircleQuestion],
  ['/settings', '設定', Settings],
];

const mobileItems: NavItem[] = [
  ['/dashboard', '今天', Sun],
  ['/care-logs', '日誌', BookHeart],
  ['/calendar', '行事曆', CalendarDays],
  ['/elders', '長輩', HeartHandshake],
  ['/more', '更多', Ellipsis],
];

/** 居服員只需要三頁，設定放在右上角 */
const caregiverItems: NavItem[] = [
  ['/dashboard', '今天', Sun],
  ['/care-logs', '照護日誌', BookHeart],
  ['/elders', '長輩', HeartHandshake],
];

const demoNote = '模擬系統，資料 24 小時後自動刪除，請勿輸入真實個資。';

export function Layout() {
  const family = useFamily();
  const session = useSession().data;
  const isCaregiver = family.role === 'CAREGIVER';
  const isDemo = useIsDemo();
  return (
    <div className="min-h-dvh print:min-h-0 md:grid md:grid-cols-[206px_minmax(0,1fr)] 2xl:grid-cols-[236px_minmax(0,1fr)] print:block">
      <div className="no-print sticky top-0 hidden h-dvh flex-col overflow-y-auto border-r border-line bg-white py-7 md:flex">
        <div className="px-4 2xl:px-5">
          <Logo />
          <p className="mt-3 mb-6 text-sm text-soft">
            {family.familyName}・{roleLabels[family.role]}
          </p>
        </div>
        <nav aria-label="主選單">
          {(isCaregiver ? caregiverItems : navItems).map(([to, label]) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `flex min-h-12 items-center px-5 transition-colors ${isActive ? 'nav-here' : 'hover:bg-brand-tint'}`
              }
            >
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        {isCaregiver && (
          <NavLink to="/settings" className="flex min-h-12 items-center px-5 hover:bg-brand-tint">
            設定
          </NavLink>
        )}
        {isDemo && <p className="mt-auto px-5 pt-8 text-sm text-soft">{demoNote}</p>}
      </div>
      <main className="mx-auto w-full max-w-[1760px] px-4 pt-5 pb-28 md:px-6 md:pt-9 md:pb-14 2xl:px-10 print:p-0">
        {isCaregiver && (
          <div className="no-print mb-3 flex justify-end md:hidden">
            <Link
              to="/settings"
              className="flex min-h-12 items-center gap-2 px-2 font-semibold text-brand hover:bg-brand-tint"
            >
              <Avatar name={session?.displayName ?? ''} />
              設定
            </Link>
          </div>
        )}
        {isDemo && <p className="no-print mb-5 border-b border-line pb-3 text-sm text-soft md:hidden">{demoNote}</p>}
        <Outlet />
      </main>
      <nav
        aria-label="手機選單"
        className="no-print fixed inset-x-0 bottom-0 z-10 grid auto-cols-fr grid-flow-col border-t border-rule bg-white pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {(isCaregiver ? caregiverItems : mobileItems).map(([to, label, Icon]) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              `flex min-h-15 flex-col items-center justify-center text-sm leading-tight ${
                isActive ? 'nav-here' : 'text-soft'
              }`
            }
          >
            <Icon size={24} aria-hidden />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
