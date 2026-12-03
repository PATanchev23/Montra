/* eslint-disable react-refresh/only-export-components -- a test helper, never hot-reloaded */
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { createMemoryRouter, Outlet, useLocation } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { useLogout } from '../api/auth';
import { restoreSession } from '../api/session';
import { ClientsAlone } from '../app/ClientsFrame';
import { Providers } from '../app/Providers';
import { AuthLayout } from '../features/auth/AuthLayout';
import { ForgotPasswordPage } from '../features/auth/ForgotPasswordPage';
import { ResetPasswordPage } from '../features/auth/ResetPasswordPage';
import { VerifyEmailPage } from '../features/auth/VerifyEmailPage';
import { hasBusinessAccess } from '../features/auth/access';
import { useSignedInUser } from '../features/auth/currentUser';
import { GuestOnly, RequireAuth, RequireBusiness } from '../features/auth/guards';
import { LoginPage } from '../features/auth/LoginPage';
import { RegisterPage } from '../features/auth/RegisterPage';
import { ClientsPage } from '../features/members/ClientsPage';
import { OnboardingPage } from '../features/onboarding/OnboardingPage';

/** Stands in for the financial app: shows where we are and who is signed in. */
function AppPage() {
  const { user } = useSignedInUser();
  const location = useLocation();
  const logout = useLogout();
  return (
    <div>
      <h1>App {location.pathname}</h1>
      <p>Signed in as {user.name}</p>
      <button onClick={() => logout.mutate()}>Sign out</button>
    </div>
  );
}

/** As ClientsFrame, with the shell left out as everywhere here. */
function ClientsFrame() {
  return hasBusinessAccess(useSignedInUser()) ? <Outlet /> : <ClientsAlone />;
}

/** The real guards and pages, with the shell replaced by AppPage (or `page`). */
export function renderApp(path: string, page: ReactElement = <AppPage />) {
  const router = createMemoryRouter(
    [
      {
        children: [
          {
            element: <GuestOnly />,
            children: [
              {
                element: <AuthLayout />,
                children: [
                  { path: 'login', element: <LoginPage /> },
                  { path: 'register', element: <RegisterPage /> },
                  { path: 'forgot-password', element: <ForgotPasswordPage /> },
                ],
              },
            ],
          },
          {
            element: <AuthLayout />,
            children: [
              { path: 'reset-password/:token', element: <ResetPasswordPage /> },
              { path: 'verify-email/:token', element: <VerifyEmailPage /> },
            ],
          },
          {
            element: <RequireAuth />,
            children: [
              { path: 'onboarding', element: <OnboardingPage /> },
              {
                path: 'clients',
                element: <ClientsFrame />,
                children: [{ index: true, element: <ClientsPage /> }],
              },
              {
                element: <RequireBusiness />,
                children: [{ element: <Outlet />, children: [{ path: '*', element: page }] }],
              },
            ],
          },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  restoreSession();
  render(
    <Providers>
      <RouterProvider router={router} />
    </Providers>,
  );
  return router;
}
