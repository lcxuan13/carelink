import { CircleAlert, CircleCheck } from 'lucide-react';
import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import { Layout } from './components/Layout';
import { ButtonLink, Empty, Loaded } from './components/ui';
import { type Family, FamilyContext, useSession } from './lib/hooks';
import { useToast } from './lib/toast';
import { Assistant } from './pages/Assistant';
import { Login, Register } from './pages/Auth';
import { Calendar } from './pages/Calendar';
import { CaregiverElderPage, CaregiverElders, CaregiverToday } from './pages/Caregiver';
import { CareLogs } from './pages/CareLogs';
import { Dashboard } from './pages/Dashboard';
import { ElderPage, VisitSummary } from './pages/ElderDetail';
import { Elders } from './pages/Elders';
import { FamilyPage } from './pages/Family';
import { Join, pendingInvite, Welcome } from './pages/Onboarding';
import { Handover, Respite } from './pages/Respite';
import { Resources } from './pages/Resources';
import { More, Settings, storedFamilyId } from './pages/Settings';
import { Supplies } from './pages/Supplies';
import type { Session } from './types';

function pickFamily(session: Session): Family | null {
  const chosen = session.memberships.find((m) => m.familyId === storedFamilyId()) ?? session.memberships[0];
  return chosen ? { ...chosen, base: `/families/${chosen.familyId}` } : null;
}

function SignedIn({ session }: { session: Session }) {
  const { pathname } = useLocation();
  const family = pickFamily(session);
  if (pathname === '/join' || pendingInvite.get()) return <Join />;
  if (!family) return <Welcome />;
  return (
    <FamilyContext value={family}>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/care-logs" element={<CareLogs />} />
          <Route path="/settings" element={<Settings />} />
          {family.role === 'CAREGIVER' ? (
            <>
              <Route path="/dashboard" element={<CaregiverToday />} />
              <Route path="/elders" element={<CaregiverElders />} />
              <Route path="/elders/:id" element={<CaregiverElderPage />} />
            </>
          ) : (
            <>
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/elders" element={<Elders />} />
              <Route path="/elders/:id" element={<ElderPage />} />
              <Route path="/elders/:id/summary" element={<VisitSummary />} />
              <Route path="/elders/:id/handover" element={<Handover />} />
              <Route path="/respite" element={<Respite />} />
              <Route path="/calendar" element={<Calendar />} />
              <Route path="/supplies" element={<Supplies />} />
              <Route path="/resources" element={<Resources />} />
              <Route path="/family" element={<FamilyPage />} />
              <Route path="/assistant" element={<Assistant />} />
              <Route path="/more" element={<More />} />
            </>
          )}
          {['/', '/login', '/register'].map((path) => (
            <Route key={path} path={path} element={<Navigate to="/dashboard" replace />} />
          ))}
          <Route
            path="*"
            element={
              <Empty action={<ButtonLink to="/dashboard">回到今天</ButtonLink>}>
                <h1>找不到這個頁面</h1>
              </Empty>
            }
          />
        </Route>
      </Routes>
    </FamilyContext>
  );
}

function Toaster() {
  const toast = useToast();
  return (
    <div
      role="status"
      className="no-print pointer-events-none fixed inset-x-4 bottom-24 z-20 flex justify-center md:bottom-8"
    >
      {toast && (
        <p
          className={`flex items-center gap-2.5 px-5 py-3 font-medium text-white ${toast.isError ? 'bg-danger' : 'bg-brand-deep'}`}
        >
          {toast.isError ? (
            <CircleAlert size={22} aria-hidden />
          ) : (
            <CircleCheck size={22} className="text-accent" aria-hidden />
          )}
          {toast.text}
        </p>
      )}
    </div>
  );
}

export function App() {
  const session = useSession();
  const { pathname } = useLocation();
  useEffect(() => {
    // 不可直接回傳：新版瀏覽器的 scrollTo 會回傳 Promise，React 會誤當成清理函式
    void window.scrollTo({ top: 0 });
  }, [pathname]);

  return (
    <>
      <Loaded query={session}>
        {(user) =>
          user ? (
            <SignedIn session={user} />
          ) : (
            <Routes>
              <Route path="/register" element={<Register />} />
              <Route path="/join" element={<Join signedOut />} />
              <Route path="/login" element={<Login />} />
              <Route path="*" element={<Navigate to="/login" replace />} />
            </Routes>
          )
        }
      </Loaded>
      <Toaster />
    </>
  );
}
