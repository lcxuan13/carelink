import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, LogOut } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { FilterSelect, FormDialog, TextField } from '../components/form';
import { navItems } from '../components/Layout';
import { Facts } from '../components/Table';
import { Button, Card, PageHeader } from '../components/ui';
import { api } from '../lib/api';
import { sessionKey, useFamily, useSession } from '../lib/hooks';
import { roleLabels } from '../lib/labels';
import { showToast } from '../lib/toast';

const FAMILY_KEY = 'carelink-family';
export const storedFamilyId = () => localStorage.getItem(FAMILY_KEY);
export const storeFamilyId = (id: string) => localStorage.setItem(FAMILY_KEY, id);

export async function signOut(client: QueryClient) {
  try {
    await api('/auth/logout', 'POST');
  } catch (err) {
    showToast((err as Error).message, true);
    return;
  }
  localStorage.removeItem(FAMILY_KEY);
  client.removeQueries({ queryKey: ['data'] }); // 不讓下一位使用者看到前一位的資料
  client.setQueryData(sessionKey, null);
}

export function Settings() {
  const client = useQueryClient();
  const session = useSession().data;
  const family = useFamily();
  const [dialog, setDialog] = useState<'name' | 'password' | null>(null);
  if (!session) return null;
  return (
    <>
      <PageHeader title="設定" />
      <Card className="max-w-3xl">
        <div className="mb-4">
          <Facts
            items={[
              ['姓名', session.displayName, true],
              ['Email', session.email, true],
              ['身分', roleLabels[family.role], true],
            ]}
          />
        </div>
        <div className="flex flex-wrap gap-3">
          <Button onClick={() => setDialog('name')}>修改姓名</Button>
          <Button onClick={() => setDialog('password')}>更換密碼</Button>
        </div>
      </Card>
      {session.memberships.length > 1 && (
        <Card className="mb-5">
          <FilterSelect
            label="目前查看的家庭"
            value={family.familyId}
            options={session.memberships.map((m) => [m.familyId, m.familyName])}
            onChange={(id) => {
              storeFamilyId(id);
              void client.invalidateQueries({ queryKey: sessionKey });
            }}
          />
        </Card>
      )}
      <Button variant="danger" className="-ml-3" onClick={() => signOut(client)}>
        <LogOut size={20} aria-hidden />
        登出
      </Button>

      {dialog === 'name' && (
        <FormDialog
          title="修改姓名"
          submitLabel="儲存姓名"
          done="姓名已更新"
          onClose={() => setDialog(null)}
          onSubmit={async ({ displayName }) => {
            await api('/auth/me', 'PATCH', { displayName });
            await client.invalidateQueries({ queryKey: sessionKey });
          }}
        >
          <TextField name="displayName" label="姓名" defaultValue={session.displayName} />
        </FormDialog>
      )}
      {dialog === 'password' && (
        <FormDialog
          title="更換密碼"
          submitLabel="更換密碼"
          done="密碼已更換，其他裝置需要重新登入"
          onClose={() => setDialog(null)}
          onSubmit={({ currentPassword, newPassword }) =>
            api('/auth/password', 'POST', { currentPassword, newPassword })
          }
        >
          <TextField name="currentPassword" label="目前的密碼" type="password" autoComplete="current-password" />
          <TextField name="newPassword" label="新密碼（至少 8 個字）" type="password" autoComplete="new-password" />
        </FormDialog>
      )}
    </>
  );
}

/** 手機版「更多」 */
export const More = () => (
  <>
    <PageHeader title="更多" />
    <Card>
      <ul className="divide-y divide-grid border border-rule bg-white px-4">
        {navItems.slice(4).map(([to, label, Icon]) => (
          <li key={to}>
            <Link to={to} className="flex min-h-15 items-center gap-4 font-semibold">
              <Icon className="text-brand" aria-hidden />
              {label}
              <ChevronRight size={20} className="ml-auto text-soft" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  </>
);
