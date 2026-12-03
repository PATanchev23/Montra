import { createBrowserRouter, type RouteObject } from 'react-router';
import { AuthLayout } from '../features/auth/AuthLayout';
import { GuestOnly, RequireAuth, RequireBusiness } from '../features/auth/guards';
import { LoginPage } from '../features/auth/LoginPage';
import { RegisterPage } from '../features/auth/RegisterPage';
import { DashboardPage } from '../features/dashboard/DashboardPage';
import { AppLoading } from './AppLoading';
import { AppShell } from './AppShell';
import { ClientsFrame, HomePage } from './ClientsFrame';
import { NotFoundPage } from './NotFoundPage';
import { RouteError } from './RouteError';

/** The financial app's pages, inside the shell (sidebar and top bar). */
const appRoutes: RouteObject[] = [
  { index: true, element: <HomePage /> },
  // The same overview, where an accountant opens a client's (their / is the clients page).
  { path: 'dashboard', element: <DashboardPage /> },
  {
    // What to check in each client's books: an accountant's work list.
    path: 'review',
    lazy: async () => ({
      Component: (await import('../features/members/ReviewPage')).ReviewPage,
    }),
  },
  {
    path: 'transactions',
    lazy: async () => ({
      Component: (await import('../features/transactions/TransactionsPage')).TransactionsPage,
    }),
  },
  {
    path: 'budgets',
    lazy: async () => ({
      Component: (await import('../features/budgets/BudgetsPage')).BudgetsPage,
    }),
  },
  {
    path: 'cash-flow',
    lazy: async () => ({
      Component: (await import('../features/cashflow/CashFlowPage')).CashFlowPage,
    }),
  },
  {
    path: 'simulations',
    lazy: async () => ({
      Component: (await import('../features/simulations/SimulationsPage')).SimulationsPage,
    }),
  },
  {
    path: 'reports',
    lazy: async () => ({
      Component: (await import('../features/reports/ReportsPage')).ReportsPage,
    }),
  },
  {
    path: 'settings',
    lazy: async () => ({
      Component: (await import('../features/settings/SettingsPage')).SettingsPage,
    }),
  },
  {
    path: 'plans',
    lazy: async () => ({
      Component: (await import('../features/plans/PlansPage')).PlansPage,
    }),
  },
  {
    path: 'businesses/new',
    lazy: async () => ({
      Component: (await import('../features/businesses/NewBusinessPage')).NewBusinessPage,
    }),
  },
  {
    path: 'status',
    lazy: async () => ({
      Component: (await import('../features/status/SystemStatusPage')).SystemStatusPage,
    }),
  },
  { path: '*', element: <NotFoundPage /> },
];

/*
 * Sign-in, registration and the dashboard ship in the main bundle; every other
 * page loads on demand. The financial app needs a signed-in user with a
 * business; users without one set it up at /onboarding.
 */
export const router = createBrowserRouter([
  {
    errorElement: <RouteError />,
    HydrateFallback: AppLoading,
    children: [
      {
        element: <GuestOnly />,
        children: [
          {
            element: <AuthLayout />,
            children: [
              { path: 'login', element: <LoginPage /> },
              { path: 'register', element: <RegisterPage /> },
              {
                path: 'forgot-password',
                lazy: async () => ({
                  Component: (await import('../features/auth/ForgotPasswordPage'))
                    .ForgotPasswordPage,
                }),
              },
            ],
          },
        ],
      },
      {
        // A reset link works signed in or not: it ends every session either way.
        element: <AuthLayout />,
        children: [
          {
            path: 'reset-password/:token',
            lazy: async () => ({
              Component: (await import('../features/auth/ResetPasswordPage')).ResetPasswordPage,
            }),
          },
          {
            path: 'verify-email/:token',
            lazy: async () => ({
              Component: (await import('../features/auth/VerifyEmailPage')).VerifyEmailPage,
            }),
          },
        ],
      },
      {
        element: <RequireAuth />,
        children: [
          {
            path: 'onboarding',
            lazy: async () => ({
              Component: (await import('../features/onboarding/OnboardingPage')).OnboardingPage,
            }),
          },
          {
            // An accountant's firms and invitations: their home. Inside the app's
            // frame once they have a client; on its own before that.
            path: 'clients',
            element: <ClientsFrame />,
            children: [
              {
                index: true,
                lazy: async () => ({
                  Component: (await import('../features/members/ClientsPage')).ClientsPage,
                }),
              },
            ],
          },
          {
            // An invitation link: signed in, but not yet (or not only) in that business.
            path: 'invite/:token',
            lazy: async () => ({
              Component: (await import('../features/members/InvitePage')).InvitePage,
            }),
          },
          {
            element: <RequireBusiness />,
            children: [{ element: <AppShell />, children: appRoutes }],
          },
        ],
      },
    ],
  },
]);
