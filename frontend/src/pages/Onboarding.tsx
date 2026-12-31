import { useQueryClient } from '@tanstack/react-query';
import { Navigate, useNavigate } from 'react-router';
import { Form, TextField } from '../components/form';
import { Button, Card } from '../components/ui';
import { api } from '../lib/api';
import { sessionKey } from '../lib/hooks';
import { Centered } from './Auth';
import { signOut, storeFamilyId } from './Settings';

const KEY = 'carelink-invite';

/** 未登入就開啟邀請連結時，先記住邀請碼，登入或註冊後再繼續 */
export const pendingInvite = {
  get: () => sessionStorage.getItem(KEY),
  set: (token: string) => sessionStorage.setItem(KEY, token),
  clear: () => sessionStorage.removeItem(KEY),
};

/** 邀請碼放在網址 # 之後，不會送到伺服器，也不會留在存取紀錄 */
export function Join({ signedOut }: { signedOut?: boolean }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const token = window.location.hash.slice(1) || pendingInvite.get();

  if (signedOut) {
    if (token) pendingInvite.set(token);
    return <Navigate to="/login" replace />;
  }
  const leave = async () => {
    pendingInvite.clear();
    await client.invalidateQueries({ queryKey: sessionKey });
    navigate('/dashboard', { replace: true });
  };
  return (
    <Centered
      title="加入家庭"
      note={token ? '加入後可以一起查看紀錄與分擔任務。' : '這個連結沒有邀請碼，請向家人索取新的連結。'}
    >
      <Card>
        {token ? (
          <Form
            submitLabel="加入"
            onSubmit={async () => {
              const { familyId } = await api<{ familyId: string }>('/invitations/accept', 'POST', { token });
              storeFamilyId(familyId);
              await leave();
            }}
            onCancel={leave}
          >
            {null}
          </Form>
        ) : (
          <Button onClick={leave}>回到首頁</Button>
        )}
      </Card>
    </Centered>
  );
}

export function Welcome() {
  const client = useQueryClient();
  return (
    <Centered title="建立你的家庭" note="你會成為主要照顧者，之後可以邀請其他家人或居服員加入。">
      <Card className="mb-4">
        <Form
          submitLabel="建立家庭"
          onSubmit={async ({ name }) => {
            await api('/families', 'POST', { name });
            await client.invalidateQueries({ queryKey: sessionKey });
          }}
        >
          <TextField name="name" label="家庭名稱" placeholder="例如：王家" />
        </Form>
      </Card>
      <p className="mb-4 text-soft">如果家人已經建立家庭，請對方傳邀請連結給你，不需要在這裡建立。</p>
      <Button onClick={() => signOut(client)}>登出</Button>
    </Centered>
  );
}
