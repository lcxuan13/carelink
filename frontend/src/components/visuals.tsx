import { Activity, Check, Droplet, HeartPulse, type LucideIcon, Scale, Thermometer, Wind } from 'lucide-react';
import type { ReactNode } from 'react';
import type { HealthType } from '../types';

export const healthIcons: Record<HealthType, LucideIcon> = {
  BLOOD_PRESSURE: HeartPulse,
  BLOOD_OXYGEN: Wind,
  BLOOD_SUGAR: Droplet,
  HEART_RATE: Activity,
  TEMPERATURE: Thermometer,
  WEIGHT: Scale,
};

/** 像簽章一樣的方框，以名字最後一個字代表 */
export const Avatar = ({ name, large }: { name: string; large?: boolean }) => (
  <span
    aria-hidden
    className={`grid shrink-0 place-items-center border border-ink bg-white font-serif font-semibold ${large ? 'size-14 text-2xl' : 'size-11 text-lg'}`}
  >
    {[...name.trim()].at(-1)}
  </span>
);

/** 標誌是分成四格的藥盒，一格代表一個時段 */
export const Logo = () => (
  <span className="flex items-center gap-2.5 text-2xl font-bold tracking-tight">
    <svg viewBox="0 0 32 32" className="size-8 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M2 2h14v14H2z" className="fill-accent" stroke="none" />
      <path d="M2 2h28v28H2zM16 2v28M2 16h28" />
    </svg>
    CareLink
  </span>
);

interface Count {
  total: number;
  /** 還沒完成的數量 */
  left: number;
}
export interface Slot {
  key: string;
  label: string;
  /** allTaken：全部都是已服用，沒有拒服等其他結果 */
  doses: Count & { allTaken: boolean };
  tasks: Count;
  visits: number;
  /** 喘息期間、由機構照顧的用藥次數 */
  respiteDoses?: number;
  isNow: boolean;
}

/** 一格裡的一行，例如「吃藥 2 次」；做完後加上打勾 */
const SlotLine = ({ isDone, children }: { isDone?: boolean; children: ReactNode }) => (
  <span className="flex items-center gap-1 leading-snug">
    {isDone && <Check size={18} strokeWidth={2.4} className="shrink-0" aria-hidden />}
    {children}
  </span>
);

/** 分格藥盒：一天分四格，用文字寫出每個時段還要做什麼。link 為真時可點格子跳到該時段 */
export function PillBox({ slots, link }: { slots: Slot[]; link?: boolean }) {
  return (
    <div className="@container">
      <ol className="grid grid-cols-2 border-t border-l border-ink @2xl:grid-cols-4">
        {slots.map(({ key, label, doses, tasks, visits, respiteDoses = 0, isNow }) => {
          const isEmpty = doses.total + tasks.total + visits + respiteDoses === 0;
          const body = (
            <>
              <span className="mb-2 flex items-center justify-between gap-1">
                <span className="font-serif text-xl font-semibold whitespace-nowrap">{label}</span>
                {isNow && <span className="marked text-sm whitespace-nowrap">現在</span>}
              </span>
              <span className="block space-y-1">
                {doses.total > 0 && (
                  <SlotLine isDone={doses.left === 0}>
                    {doses.left ? `吃藥 ${doses.left} 次` : doses.allTaken ? '藥都吃了' : '用藥都登記了'}
                  </SlotLine>
                )}
                {tasks.total > 0 && (
                  <SlotLine isDone={tasks.left === 0}>{tasks.left ? `任務 ${tasks.left} 件` : '任務都完成'}</SlotLine>
                )}
                {visits > 0 && <SlotLine>行程 {visits} 個</SlotLine>}
                {respiteDoses > 0 && <SlotLine>喘息期間用藥 {respiteDoses} 次</SlotLine>}
                {isEmpty && <span className={isNow ? '' : 'text-soft'}>沒有安排</span>}
              </span>
            </>
          );
          const style = `block h-full min-h-30 px-3 py-3.5 sm:px-4 bg-white`;
          return (
            <li key={key} className="border-r border-b border-ink">
              {link && !isEmpty ? (
                <a href={`#${key}`} className={`${style} transition-colors hover:bg-brand-tint`}>
                  {body}
                </a>
              ) : (
                <div className={style}>{body}</div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
