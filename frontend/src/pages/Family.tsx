import { UserPlus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Dialog, Form, FormDialog, inputClass, SelectField, TextField, type Values } from '../components/form';
import { type Column, DataTable } from '../components/Table';
import { Button, Card, Loaded, PageHeader } from '../components/ui';
import { api } from '../lib/api';
import { dayLabel, momentLabel, toDate } from '../lib/date';
import { useElders, useFamily, useGet, useMembers } from '../lib/hooks';
import { roleLabels } from '../lib/labels';
import { showToast } from '../lib/toast';
import type { Member, Role, Task } from '../types';
import { TaskDialog } from './Calendar';

/** 邀請與修改共用的欄位 */
function MemberFields({ member }: { member?: Member }) {
  const elders = useElders().data ?? [];
  const [role, setRole] = useState<Role>(member?.role ?? 'MEMBER');
  return (
    <>
      <SelectField
        name="role"
        label="角色"
        options={[
          ['MEMBER', '協助照顧的家人（可查看所有長輩）'],
          ['CAREGIVER', '居服員（只能查看指定的長輩）'],
        ]}
        defaultValue={role}
        onChange={(v) => setRole(v as Role)}
      />
      <TextField
        name="relationship"
        label="和長輩的關係"
        defaultValue={member?.relationship ?? ''}
        placeholder="例如：兒子、居服員"
      />
      {role === 'CAREGIVER' && (
        <fieldset>
          <legend className="font-semibold">可以查看的長輩</legend>
          {elders.map((e) => (
            <label key={e.id} className="flex min-h-12 items-center gap-3">
              <input
                type="checkbox"
                name="elderIds"
                value={e.id}
                defaultChecked={member?.elderIds.includes(e.id)}
                className="size-6 accent-brand"
              />
              {e.name}
            </label>
          ))}
          {elders.length === 0 && <p>請先新增長輩。</p>}
        </fieldset>
      )}
    </>
  );
}

const settings = ({ role, relationship, all }: Values) => ({ role, relationship, elderIds: all('elderIds') });

function InviteDialog({ onClose }: { onClose: () => void }) {
  const { base } = useFamily();
  const [invite, setInvite] = useState<{ token: string; expiresAt: string } | null>(null);
  const link = invite && `${window.location.origin}/join#${invite.token}`;
  return (
    <Dialog title={invite ? '把連結傳給對方' : '新增照顧成員'} onClose={onClose}>
      {link ? (
        <div className="space-y-4">
          <p>對方開啟連結並登入後就會加入。連結只能使用一次，{momentLabel(invite.expiresAt)} 前有效。</p>
          <label className="block font-semibold">
            邀請連結
            <input readOnly className={inputClass} value={link} onFocus={(e) => e.target.select()} />
          </label>
          <p className="text-sm text-soft">關閉後就無法再看到這個連結。拿到連結的人都能加入，請只傳給本人。</p>
          <div className="flex gap-3">
            <Button
              variant="primary"
              onClick={() =>
                navigator.clipboard.writeText(link).then(
                  () => showToast('連結已複製'),
                  () => showToast('無法自動複製，請手動選取連結', true),
                )
              }
            >
              複製連結
            </Button>
            <Button onClick={onClose}>完成</Button>
          </div>
        </div>
      ) : (
        <Form
          submitLabel="產生邀請連結"
          onCancel={onClose}
          onSubmit={async (values) => setInvite(await api(`${base}/invitations`, 'POST', settings(values)))}
        >
          <MemberFields />
        </Form>
      )}
    </Dialog>
  );
}

type OpenDialog = { kind: 'invite' | 'task' } | { kind: 'edit' | 'remove'; member: Member };

const unassignedColumns: Column<Task>[] = [
  { label: '日期', cell: (t) => dayLabel(toDate(t.dueAt)), className: 'whitespace-nowrap' },
  { label: '任務', cell: (t) => <strong>{t.title}</strong>, phone: 'title', className: 'w-full' },
  { label: '長輩', cell: (t) => t.elder.name, className: 'whitespace-nowrap' },
];

export function FamilyPage() {
  const { base, role, memberId } = useFamily();
  const members = useMembers();
  const elders = useElders().data ?? [];
  const tasks = useGet<Task[]>(`${base}/tasks`).data ?? [];
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const close = () => setDialog(null);
  const isPrimary = role === 'PRIMARY';
  const elderNames = (ids: string[]) =>
    elders
      .filter((e) => ids.includes(e.id))
      .map((e) => e.name)
      .join('、');

  const unassigned = tasks.filter((t) => !t.assigneeId);

  return (
    <>
      <PageHeader title="照顧成員">
        <Button onClick={() => setDialog({ kind: 'task' })}>新增任務</Button>
        {isPrimary && (
          <Button variant="primary" onClick={() => setDialog({ kind: 'invite' })}>
            <UserPlus size={20} aria-hidden />
            新增照顧成員
          </Button>
        )}
      </PageHeader>
      <Loaded query={members}>
        {(list) => (
          <>
            {unassigned.length > 0 && (
              <Card title={<span className="marked !font-semibold">還沒有人負責的任務</span>}>
                <DataTable
                  columns={unassignedColumns}
                  rows={unassigned}
                  rowKey={(t) => t.id}
                  label="還沒有人負責的任務"
                />
              </Card>
            )}
            <DataTable
              rows={list}
              rowKey={(m) => m.id}
              label="照顧成員"
              columns={[
                {
                  label: '姓名',
                  cell: (m) => (
                    <strong>
                      {m.name}
                      {m.id === memberId && '（你）'}
                    </strong>
                  ),
                  phone: 'title',
                  className: 'whitespace-nowrap',
                },
                { label: '身分', cell: (m) => roleLabels[m.role], className: 'whitespace-nowrap' },
                { label: '關係', cell: (m) => m.relationship, className: 'whitespace-nowrap' },
                {
                  label: '可以查看',
                  cell: (m) => (m.role === 'CAREGIVER' ? elderNames(m.elderIds) || '尚未指定' : '所有長輩'),
                },
                {
                  label: '待完成的任務',
                  cell: (m) => {
                    const mine = tasks.filter((t) => t.assigneeId === m.id);
                    if (mine.length === 0) return '沒有';
                    return (
                      <ul>
                        {mine.slice(0, 5).map((t) => (
                          <li key={t.id}>
                            <span className="text-soft">{dayLabel(toDate(t.dueAt))}</span>　{t.title}
                          </li>
                        ))}
                        {mine.length > 5 && (
                          <li>
                            <Link to="/calendar" className="font-semibold underline">
                              還有 {mine.length - 5} 件，到行事曆看
                            </Link>
                          </li>
                        )}
                      </ul>
                    );
                  },
                },
                isPrimary && {
                  label: '處理',
                  cell: (m) =>
                    m.role !== 'PRIMARY' && (
                      <span className="flex">
                        <Button
                          variant="quiet"
                          aria-label={`修改${m.name}`}
                          onClick={() => setDialog({ kind: 'edit', member: m })}
                        >
                          修改
                        </Button>
                        <Button
                          variant="danger"
                          aria-label={`移除${m.name}`}
                          onClick={() => setDialog({ kind: 'remove', member: m })}
                        >
                          移除
                        </Button>
                      </span>
                    ),
                },
              ]}
            />
          </>
        )}
      </Loaded>
      {dialog?.kind === 'invite' && <InviteDialog onClose={close} />}
      {dialog?.kind === 'task' && <TaskDialog onClose={close} />}
      {dialog?.kind === 'edit' && (
        <FormDialog
          title={`修改${dialog.member.name}`}
          submitLabel="儲存變更"
          done="成員資料已更新"
          onClose={close}
          onSubmit={(values) => api(`${base}/members/${dialog.member.id}`, 'PATCH', settings(values))}
        >
          <MemberFields member={dialog.member} />
        </FormDialog>
      )}
      {dialog?.kind === 'remove' && (
        <FormDialog
          title={`移除${dialog.member.name}？`}
          submitLabel="移除成員"
          done="成員已移除"
          danger
          onClose={close}
          onSubmit={() => api(`${base}/members/${dialog.member.id}`, 'DELETE')}
        >
          <p>對方會立刻無法查看這個家庭的資料。寫過的日誌會保留，未完成的任務會改為未指派。</p>
        </FormDialog>
      )}
    </>
  );
}
