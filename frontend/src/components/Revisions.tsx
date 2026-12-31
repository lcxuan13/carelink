import type { ReactNode } from 'react';
import { momentLabel } from '../lib/date';
import type { Revision } from '../types';

/** 修改紀錄：誰、什麼時候、原本的內容 */
export function Revisions<T>({
  revisions,
  describe,
}: {
  revisions: Revision<T>[];
  describe: (before: T) => ReactNode;
}) {
  if (revisions.length === 0) return null;
  return (
    <details className="no-print text-sm">
      <summary className="min-h-11 w-fit content-center font-semibold text-brand">
        修改紀錄（{revisions.length}）
      </summary>
      <ul className="space-y-1 pb-2">
        {revisions.map((r) => (
          <li key={r.id}>
            {momentLabel(r.changedAt)}　{r.changedByName}
            {r.action === 'RESUME' ? '恢復使用' : <>修改，原本是：{describe(r.before)}</>}
          </li>
        ))}
      </ul>
    </details>
  );
}
