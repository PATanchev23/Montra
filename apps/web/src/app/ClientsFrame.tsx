import { LogOut } from 'lucide-react';
import { Navigate, Outlet } from 'react-router';
import { useLogout } from '../api/auth';
import { Logo } from '../components/Logo';
import { Button } from '../components/ui/Button';
import { hasBusinessAccess } from '../features/auth/access';
import { useIsAccountant, useSignedInUser } from '../features/auth/currentUser';
import { VerifyEmailBanner } from '../features/auth/VerifyEmailBanner';
import { useMessages } from '../i18n';
import { common } from '../i18n/common';
import { DashboardPage } from '../features/dashboard/DashboardPage';
import { AppShell } from './AppShell';

/**
 * Around the clients page: the app's own frame once the account works in at
 * least one business, so the clients page is one of its pages. Before that
 * (an accountant waiting for their first client) there is nothing to navigate
 * to, so the page stands alone with the mark and a way to sign out.
 */
export function ClientsFrame() {
  return hasBusinessAccess(useSignedInUser()) ? <AppShell /> : <ClientsAlone />;
}

/** The clients page on its own: the mark, a way to sign out, and the page. */
export function ClientsAlone() {
  const m = useMessages(common);
  const logout = useLogout();
  return (
    <div className="min-h-dvh bg-canvas">
      <header className="mx-auto flex max-w-3xl items-center justify-between px-6 pt-8">
        <Logo />
        <Button
          variant="ghost"
          size="sm"
          onClick={() => logout.mutate()}
          disabled={logout.isPending}
        >
          <LogOut />
          {m.account.signOut}
        </Button>
      </header>
      <main className="mx-auto flex max-w-3xl flex-col px-6 py-10">
        <VerifyEmailBanner className="mb-6" />
        <Outlet />
      </main>
    </div>
  );
}

/** The app's first page: an accountant's clients, everyone else's dashboard. */
export function HomePage() {
  return useIsAccountant() ? <Navigate to="/clients" replace /> : <DashboardPage />;
}
