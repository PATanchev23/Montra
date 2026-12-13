import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resetSessionForTests } from '../../api/session';
import { useToastStore } from '../../stores/toasts';
import {
  apiError,
  authBody,
  jsonResponse,
  mockApi,
  newProgress,
  noBusiness,
  profile,
} from '../../test/authApi';
import { ReviewPage } from '../members/ReviewPage';
import { renderApp } from '../../test/renderApp';

const REFRESH = 'POST /api/v1/auth/refresh';
const LOGIN = 'POST /api/v1/auth/login';
const REGISTER = 'POST /api/v1/auth/register';
const LOGOUT = 'POST /api/v1/auth/logout';
const ME = 'GET /api/v1/auth/me';
const ONBOARDING = 'GET /api/v1/onboarding';
const INVITATIONS = 'GET /api/v1/invitations';
const CLIENTS = 'GET /api/v1/clients';

const noSession = () =>
  apiError(401, 'INVALID_REFRESH_TOKEN', 'Your session has ended. Sign in again.');

const user = () => userEvent.setup();

beforeEach(() => {
  resetSessionForTests();
  useToastStore.setState({ toasts: [] });
});
afterEach(() => resetSessionForTests());

describe('protected navigation', () => {
  it('sends a signed-out visitor to sign-in, then back to the page they asked for', async () => {
    const body = authBody();
    const api = mockApi({
      [REFRESH]: noSession,
      [LOGIN]: () => jsonResponse(body),
      [ME]: () => jsonResponse(profile()),
    });
    const router = renderApp('/reports?year=2026');

    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');

    const u = user();
    await u.type(screen.getByLabelText('Email'), '  Ana@Example.com ');
    await u.type(screen.getByLabelText('Password'), 'correct horse battery');
    await u.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { name: 'App /reports' })).toBeInTheDocument();
    expect(router.state.location.search).toBe('?year=2026');
    expect(screen.getByText('Signed in as Ana Petrova')).toBeInTheDocument();
    expect(await screen.findByText('Welcome back, Ana')).toBeInTheDocument();

    // Credentials are sent normalised; /me decides where the user may go.
    expect(JSON.parse(api.calls(LOGIN)[0]![1]!.body as string)).toEqual({
      email: 'ana@example.com',
      password: 'correct horse battery',
    });
    expect(api.authorizationOf(api.calls(ME)[0]!)).toBe(`Bearer ${body.accessToken}`);
  });

  it('restores the session on page load without asking to sign in', async () => {
    mockApi({
      [REFRESH]: () => jsonResponse(authBody()),
      [ME]: () => jsonResponse(profile()),
    });
    renderApp('/budgets');

    expect(await screen.findByRole('heading', { name: 'App /budgets' })).toBeInTheDocument();
  });

  it('sends users without a business to business setup', async () => {
    mockApi({
      [REFRESH]: () => jsonResponse(authBody(profile(noBusiness()))),
      [ME]: () => jsonResponse(profile(noBusiness())),
      [ONBOARDING]: () => jsonResponse(newProgress()),
    });
    const router = renderApp('/');

    expect(
      await screen.findByRole('heading', { name: 'Tell us about your business' }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/onboarding');
  });

  it('lets a viewer, who never onboards, into the app', async () => {
    const viewer = profile({
      memberships: [{ ...profile().memberships[0]!, role: 'VIEWER' }],
      onboarding: { status: 'NOT_STARTED', currentStep: 'BUSINESS_DETAILS' },
    });
    mockApi({
      [REFRESH]: () => jsonResponse(authBody(viewer)),
      [ME]: () => jsonResponse(viewer),
    });
    renderApp('/');

    expect(await screen.findByRole('heading', { name: 'App /' })).toBeInTheDocument();
  });

  it('signs a viewer in straight to the dashboard, never to business setup', async () => {
    const viewer = profile({
      user: {
        id: 'user-2',
        email: 'judge@example.com',
        name: 'Competition Judge',
        accountType: 'BUSINESS',
        emailVerified: true,
        weeklySummary: false,
      },
      memberships: [{ ...profile().memberships[0]!, role: 'VIEWER' }],
      onboarding: { status: 'NOT_STARTED', currentStep: 'BUSINESS_DETAILS' },
    });
    const api = mockApi({
      [REFRESH]: noSession,
      [LOGIN]: () => jsonResponse(authBody(viewer)),
      [ME]: () => jsonResponse(viewer),
    });
    const router = renderApp('/login');
    const u = user();

    await u.type(await screen.findByLabelText('Email'), 'judge@example.com');
    await u.type(screen.getByLabelText('Password'), 'viewer password');
    await u.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { name: 'App /' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
    expect(screen.getByText('Signed in as Competition Judge')).toBeInTheDocument();
    // mockApi fails any unrouted call, so onboarding was never even fetched.
    expect(api.fetchMock).not.toHaveBeenCalledWith(
      expect.stringContaining('/onboarding'),
      expect.anything(),
    );
  });

  it('keeps signed-in users away from the sign-in page', async () => {
    mockApi({
      [REFRESH]: () => jsonResponse(authBody()),
      [ME]: () => jsonResponse(profile()),
    });
    renderApp('/login');

    expect(await screen.findByRole('heading', { name: 'App /' })).toBeInTheDocument();
  });

  it('signs out and returns to sign-in with a confirmation', async () => {
    const api = mockApi({
      [REFRESH]: () => jsonResponse(authBody()),
      [ME]: () => jsonResponse(profile()),
      [LOGOUT]: () => new Response(null, { status: 204 }),
    });
    const router = renderApp('/settings');

    await user().click(await screen.findByRole('button', { name: 'Sign out' }));

    expect(await screen.findByText('You’ve signed out.')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
    expect(api.calls(LOGOUT)).toHaveLength(1);
  });

  it('returns to sign-in with an explanation when the session cannot be refreshed', async () => {
    const refreshes = [() => jsonResponse(authBody(profile(), 1_000)), noSession];
    mockApi({
      [REFRESH]: () => refreshes.shift()!(),
      [ME]: () => jsonResponse(profile()),
    });
    const router = renderApp('/cash-flow');

    // The first token is already inside the expiry margin, so loading /me must refresh.
    expect(
      await screen.findByText('Your session has ended. Sign in again to continue.'),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
    expect(router.state.location.state).toMatchObject({ from: { pathname: '/cash-flow' } });
  });

  it('offers a retry when the API is unreachable', async () => {
    const refreshes = [
      () => {
        throw new TypeError('Failed to fetch');
      },
      () => jsonResponse(authBody()),
    ];
    mockApi({
      [REFRESH]: () => refreshes.shift()!(),
      [ME]: () => jsonResponse(profile()),
    });
    renderApp('/');

    await user().click(await screen.findByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('heading', { name: 'App /' })).toBeInTheDocument();
  });
});

describe('sign-in form', () => {
  it('validates with the shared rules before contacting the API', async () => {
    const api = mockApi({ [REFRESH]: noSession });
    renderApp('/login');

    await user().click(await screen.findByRole('button', { name: 'Sign in' }));

    expect(screen.getByText('Enter a valid email address.')).toBeInTheDocument();
    expect(screen.getByText('Enter your password.')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveFocus();
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
    expect(api.calls(LOGIN)).toHaveLength(0);
  });

  it('shows the API’s message for wrong credentials and re-enables the form', async () => {
    mockApi({
      [REFRESH]: noSession,
      [LOGIN]: () => apiError(401, 'INVALID_CREDENTIALS', 'Incorrect email or password.'),
    });
    renderApp('/login');
    const u = user();

    await u.type(await screen.findByLabelText('Email'), 'ana@example.com');
    await u.type(screen.getByLabelText('Password'), 'wrong password');
    await u.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect email or password.');
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
  });

  it('disables the button and shows progress while signing in', async () => {
    let finish: (() => void) | undefined;
    mockApi({
      [REFRESH]: noSession,
      [LOGIN]: async () => {
        await new Promise<void>((resolve) => (finish = resolve));
        return apiError(401, 'INVALID_CREDENTIALS', 'Incorrect email or password.');
      },
    });
    renderApp('/login');
    const u = user();

    await u.type(await screen.findByLabelText('Email'), 'ana@example.com');
    await u.type(screen.getByLabelText('Password'), 'whatever');
    await u.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('button', { name: 'Signing in…' })).toBeDisabled();
    finish!();
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeEnabled();
  });

  it('toggles password visibility', async () => {
    mockApi({ [REFRESH]: noSession });
    renderApp('/login');
    const password = await screen.findByLabelText('Password');
    const toggle = screen.getByRole('button', { name: 'Show password' });

    expect(password).toHaveAttribute('type', 'password');
    await user().click(toggle);
    expect(password).toHaveAttribute('type', 'text');
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('registration form', () => {
  async function fillRegistration(email = 'ana@example.com') {
    const u = user();
    await u.type(await screen.findByLabelText('Full name'), 'Ana Petrova');
    await u.type(screen.getByLabelText('Email'), email);
    await u.type(screen.getByLabelText('Password'), 'correct horse battery');
    await u.click(screen.getByRole('button', { name: 'Create account' }));
    return u;
  }

  it('enforces the password policy from the shared schema', async () => {
    mockApi({ [REFRESH]: noSession });
    renderApp('/register');
    const u = user();

    await u.type(await screen.findByLabelText('Password'), 'short');
    expect(screen.getByText('5 more characters to go.')).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Create account' }));

    expect(screen.getByText('Use at least 10 characters.')).toBeInTheDocument();
    expect(screen.getByText('Enter your name.')).toBeInTheDocument();
  });

  it('creates the account and continues to business setup', async () => {
    const created = profile(noBusiness());
    const api = mockApi({
      [REFRESH]: noSession,
      [REGISTER]: () => jsonResponse(authBody(created), 201),
      [ME]: () => jsonResponse(created),
      [ONBOARDING]: () => jsonResponse(newProgress()),
    });
    const router = renderApp('/register');

    await fillRegistration();

    expect(
      await screen.findByRole('heading', { name: 'Tell us about your business' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/^Welcome, Ana\./)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/onboarding');
    expect(await screen.findByText('Account created')).toBeInTheDocument();
    expect(JSON.parse(api.calls(REGISTER)[0]![1]!.body as string)).toEqual({
      name: 'Ana Petrova',
      email: 'ana@example.com',
      password: 'correct horse battery',
      accountType: 'BUSINESS',
      // The confirmation email is written in the reader's language.
      language: 'en',
    });
  });

  it('signs an accountant up to their clients page, not to business setup', async () => {
    const created = profile({
      ...noBusiness(),
      user: {
        id: 'user-3',
        email: 'anna@books.example',
        name: 'Anna Ivanova',
        accountType: 'ACCOUNTANT',
        emailVerified: true,
        weeklySummary: false,
      },
    });
    const api = mockApi({
      [REFRESH]: noSession,
      [REGISTER]: () => jsonResponse(authBody(created), 201),
      [ME]: () => jsonResponse(created),
      [INVITATIONS]: () => jsonResponse({ invitations: [] }),
      [CLIENTS]: () => jsonResponse({ clients: [] }),
    });
    const router = renderApp('/register');

    await user().click(await screen.findByRole('radio', { name: /I’m an accountant/ }));
    expect(
      screen.getByText('Start with your sign-in details. Your clients invite you to their firms.'),
    ).toBeInTheDocument();
    await fillRegistration();

    expect(await screen.findByRole('heading', { name: 'Hello, Anna' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/clients');
    expect(
      await screen.findByText(
        'Ask your clients to invite anna@books.example from Settings → People in Montra. Their invitations appear here.',
      ),
    ).toBeInTheDocument();
    expect(JSON.parse(api.calls(REGISTER)[0]![1]!.body as string)).toMatchObject({
      accountType: 'ACCOUNTANT',
    });
  });

  it('shows each client at a glance, the ones needing attention first', async () => {
    const firm = profile().memberships[0]!;
    const quiet = {
      role: 'ACCOUNTANT' as const,
      business: { ...firm.business, id: 'biz-quiet', slug: 'quiet', name: 'Quiet Bakery' },
    };
    const busy = { ...firm, role: 'ACCOUNTANT' as const };
    const me = profile({
      user: {
        id: 'user-3',
        email: 'anna@books.example',
        name: 'Anna Ivanova',
        accountType: 'ACCOUNTANT',
        emailVerified: true,
        weeklySummary: false,
      },
      memberships: [quiet, busy],
    });
    mockApi({
      [REFRESH]: () => jsonResponse(authBody(me)),
      [ME]: () => jsonResponse(me),
      [INVITATIONS]: () => jsonResponse({ invitations: [] }),
      [CLIENTS]: () =>
        jsonResponse({
          clients: [
            {
              business: quiet.business,
              role: 'ACCOUNTANT',
              balanceCents: 250_000,
              monthIncomeCents: 90_000,
              monthExpenseCents: 40_000,
              transactionCount: 12,
              lastActivity: { at: '2026-11-08T10:00:00.000Z', by: 'Anna Ivanova', kind: 'ADDED' },
              alerts: { lowBalance: null, overBudget: 0, vat: null },
            },
            {
              business: busy.business,
              role: 'ACCOUNTANT',
              balanceCents: 120_000,
              monthIncomeCents: 50_000,
              monthExpenseCents: 80_000,
              transactionCount: 40,
              lastActivity: { at: '2026-11-07T10:00:00.000Z', by: 'Olga Owner', kind: 'EDITED' },
              alerts: {
                lowBalance: { cents: -30_000, date: '2026-11-25' },
                overBudget: 2,
                vat: null,
              },
            },
          ],
        }),
    });
    renderApp('/clients');

    expect(await screen.findByText('1 client needs attention')).toBeInTheDocument();
    const rows = within(screen.getByRole('region', { name: 'Your clients' })).getAllByRole(
      'listitem',
    );
    // TechStore needs attention, so it comes first.
    expect(rows[0]).toHaveTextContent('TechStore');
    expect(rows[0]).toHaveTextContent('Balance today€1,200');
    expect(rows[0]).toHaveTextContent('Last edit 7 Nov by Olga Owner');
    expect(within(rows[0]!).getByText('Balance falls to −€300 on 25 Nov')).toBeInTheDocument();
    expect(within(rows[0]!).getByText('2 budgets over their limits')).toBeInTheDocument();
    expect(rows.at(-1)).toHaveTextContent('Quiet Bakery');
    expect(rows.at(-1)).toHaveTextContent('Last entry 8 Nov by Anna Ivanova');
    expect(rows.at(-1)).toHaveTextContent('Nothing needs attention');
  });

  it("shows each client's VAT standing", async () => {
    const firm = profile().memberships[0]!;
    const named = (id: string, name: string) => ({
      role: 'ACCOUNTANT' as const,
      business: { ...firm.business, id, slug: id, name },
    });
    const near = named('biz-near', 'Near Shop');
    const over = named('biz-over', 'Over Shop');
    const done = named('biz-done', 'Registered Shop');
    const soon = named('biz-soon', 'Fast Shop');
    const me = profile({
      user: {
        id: 'user-3',
        email: 'anna@books.example',
        name: 'Anna Ivanova',
        accountType: 'ACCOUNTANT',
        emailVerified: true,
        weeklySummary: false,
      },
      memberships: [near, over, done, soon],
    });
    const client = (
      membership: typeof near,
      vat: {
        registered: boolean;
        level: string | null;
        percent: number | null;
        deadlineDate: string | null;
        forecastDate?: string;
      },
    ) => ({
      business: membership.business,
      role: 'ACCOUNTANT',
      balanceCents: 100_000,
      monthIncomeCents: 0,
      monthExpenseCents: 0,
      transactionCount: 5,
      lastActivity: null,
      alerts: { lowBalance: null, overBudget: 0, vat: { forecastDate: null, ...vat } },
    });
    mockApi({
      [REFRESH]: () => jsonResponse(authBody(me)),
      [ME]: () => jsonResponse(me),
      [INVITATIONS]: () => jsonResponse({ invitations: [] }),
      [CLIENTS]: () =>
        jsonResponse({
          clients: [
            client(near, { registered: false, level: '90', percent: 92, deadlineDate: null }),
            client(soon, {
              registered: false,
              level: 'forecast',
              percent: 45,
              deadlineDate: null,
              forecastDate: '2026-12-14',
            }),
            client(over, {
              registered: false,
              level: 'crossed',
              percent: 104,
              deadlineDate: '2026-11-10',
            }),
            client(done, { registered: true, level: null, percent: null, deadlineDate: null }),
          ],
        }),
    });
    renderApp('/clients');

    expect(await screen.findByText('1 client needs attention')).toBeInTheDocument();
    const rows = within(screen.getByRole('region', { name: 'Your clients' })).getAllByRole(
      'listitem',
    );
    const row = (name: string) => rows.find((r) => r.textContent?.includes(name))!;
    expect(rows[0]).toHaveTextContent('Over Shop');
    expect(row('Over Shop')).toHaveTextContent('VAT: register by 10 Nov');
    expect(row('Near Shop')).toHaveTextContent('92% of VAT threshold');
    expect(row('Registered Shop')).toHaveTextContent('VAT registered');
    expect(row('Fast Shop')).toHaveTextContent('VAT: may cross 14 Dec');
  });

  it('lists what to check in each client’s books, and fixes it where it stands', async () => {
    const firm = profile().memberships[0]!;
    const shop = { ...firm, role: 'ACCOUNTANT' as const };
    const me = profile({
      user: {
        id: 'user-3',
        email: 'anna@books.example',
        name: 'Anna Ivanova',
        accountType: 'ACCOUNTANT',
        emailVerified: true,
        weeklySummary: false,
      },
      memberships: [shop],
    });
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const t = (
      id: string,
      description: string,
      amountCents: number,
      category: string,
      day: string,
    ) => ({
      id,
      type: 'EXPENSE' as const,
      amountCents,
      description,
      category,
      date: `${month}-${day}`,
      importSource: null,
      importBatchId: null,
      externalId: null,
      createdAt: `${month}-${day}T09:00:00.000Z`,
      updatedAt: `${month}-${day}T09:00:00.000Z`,
      createdBy: null,
      updatedBy: null,
      receiptId: null,
    });
    const first = t('t1', 'Speedy courier', 8_400, 'Shipping', '10');
    const copy = t('t2', 'Speedy courier', 8_400, 'Shipping', '11');
    const ads = t('t3', 'Meta ads, winter', 30_000, 'Rent', '05');
    let items: object[] = [
      { kind: 'DUPLICATE', id: 'DUPLICATE:t1', transactions: [first, copy] },
      { kind: 'CATEGORY', id: 'CATEGORY:t3', transaction: ads, suggested: 'Advertising', seen: 9 },
    ];
    const biz = `/api/v1/businesses/${shop.business.id}`;
    const api = mockApi({
      [REFRESH]: () => jsonResponse(authBody(me)),
      [ME]: () => jsonResponse(me),
      [INVITATIONS]: () => jsonResponse({ invitations: [] }),
      [CLIENTS]: () => jsonResponse({ clients: [] }),
      [`GET /api/v1/clients/review?month=${month}`]: () =>
        jsonResponse({ month, clients: [{ business: shop.business, role: 'ACCOUNTANT', items }] }),
      [`PATCH ${biz}/transactions/t3`]: () => {
        items = items.filter((i) => (i as { id: string }).id !== 'CATEGORY:t3');
        return jsonResponse({ ...ads, category: 'Advertising' });
      },
      [`DELETE ${biz}/transactions/t2`]: () => {
        items = [];
        return new Response(null, { status: 204 });
      },
    });
    renderApp('/review', <ReviewPage />);
    const u = user();

    expect(await screen.findByRole('heading', { name: 'To review', level: 1 })).toBeInTheDocument();
    const panel = document.body;
    expect(
      await within(panel).findByText('2 things to check in', { exact: false }),
    ).toBeInTheDocument();
    expect(within(panel).getByRole('heading', { name: 'TechStore' })).toBeInTheDocument();
    expect(within(panel).getByText('Entered twice: 10 ', { exact: false })).toBeInTheDocument();
    expect(
      within(panel).getByText('Filed under Advertising 9 times before, now under Rent', {
        exact: false,
      }),
    ).toBeInTheDocument();

    await u.click(within(panel).getByRole('button', { name: 'Move to Advertising' }));
    expect(await screen.findByText('Moved to Advertising')).toBeInTheDocument();
    expect(JSON.parse(api.calls(`PATCH ${biz}/transactions/t3`)[0]![1]!.body as string)).toEqual({
      category: 'Advertising',
    });
    await waitFor(() =>
      expect(within(panel).queryByText('Meta ads, winter')).not.toBeInTheDocument(),
    );

    // Deleting the copy asks first, and keeps the first entry.
    await u.click(within(panel).getByRole('button', { name: 'Delete the copy' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete the copy?' });
    await u.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Copy deleted')).toBeInTheDocument();
    expect(api.calls(`DELETE ${biz}/transactions/t1`)).toEqual([]);
    expect(await within(panel).findByText('All clear', { exact: false })).toBeInTheDocument();
  });

  it('sums up this month’s review list on the clients page, with the way to it', async () => {
    const firm = profile().memberships[0]!;
    const shop = { ...firm, role: 'ACCOUNTANT' as const };
    const me = profile({
      user: {
        id: 'user-3',
        email: 'anna@books.example',
        name: 'Anna Ivanova',
        accountType: 'ACCOUNTANT',
        emailVerified: true,
        weeklySummary: false,
      },
      memberships: [shop],
    });
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const ads = {
      id: 't3',
      type: 'EXPENSE' as const,
      amountCents: 30_000,
      description: 'Meta ads, winter',
      category: 'Rent',
      date: `${month}-05`,
      importSource: null,
      importBatchId: null,
      externalId: null,
      createdAt: `${month}-05T09:00:00.000Z`,
      updatedAt: `${month}-05T09:00:00.000Z`,
      createdBy: null,
      updatedBy: null,
      receiptId: null,
    };
    mockApi({
      [REFRESH]: () => jsonResponse(authBody(me)),
      [ME]: () => jsonResponse(me),
      [INVITATIONS]: () => jsonResponse({ invitations: [] }),
      [CLIENTS]: () => jsonResponse({ clients: [] }),
      [`GET /api/v1/clients/review?month=${month}`]: () =>
        jsonResponse({
          month,
          clients: [
            {
              business: shop.business,
              role: 'ACCOUNTANT',
              items: [{ kind: 'NO_RECEIPT', id: 'NO_RECEIPT:t3', transaction: ads }],
            },
          ],
        }),
    });
    renderApp('/clients');

    expect(await screen.findByText('1 thing to check in', { exact: false })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the list' })).toHaveAttribute('href', '/review');
  });

  it('accepts an invitation from the clients page and opens the firm', async () => {
    let joined = false;
    const firm = profile().memberships[0]!;
    const me = () =>
      profile({
        ...noBusiness(),
        user: {
          id: 'user-3',
          email: 'anna@books.example',
          name: 'Anna Ivanova',
          accountType: 'ACCOUNTANT',
          emailVerified: true,
          weeklySummary: false,
        },
        memberships: joined ? [{ ...firm, role: 'ACCOUNTANT' }] : [],
      });
    const api = mockApi({
      [REFRESH]: () => jsonResponse(authBody(me())),
      [ME]: () => jsonResponse(me()),
      [CLIENTS]: () => jsonResponse({ clients: [] }),
      [INVITATIONS]: () =>
        jsonResponse({
          invitations: joined
            ? []
            : [
                {
                  id: 'inv-1',
                  businessName: 'TechStore',
                  role: 'ACCOUNTANT',
                  invitedBy: 'Olga Owner',
                  expiresAt: '2026-11-16T08:00:00.000Z',
                },
              ],
        }),
      ['POST /api/v1/invitations/received/inv-1/accept']: () => {
        joined = true;
        return jsonResponse({ membership: { ...firm, role: 'ACCOUNTANT' } });
      },
    });
    const router = renderApp('/');

    // No firm yet: the accountant waits on the clients page, where the invitation is.
    expect(
      await screen.findByText('From Olga Owner, as accountant · Valid until 16 Nov 2026'),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/clients');
    await user().click(screen.getByRole('button', { name: 'Accept the invitation to TechStore' }));

    // The firm opens on its overview, which for an accountant is /dashboard.
    expect(await screen.findByRole('heading', { name: 'App /dashboard' })).toBeInTheDocument();
    expect(api.calls('POST /api/v1/invitations/received/inv-1/accept')).toHaveLength(1);
  });

  it('flags a taken email on the field until it is changed', async () => {
    mockApi({
      [REFRESH]: noSession,
      [REGISTER]: () => apiError(409, 'EMAIL_TAKEN', 'An account with this email already exists.'),
    });
    renderApp('/register');

    const u = await fillRegistration();

    const email = screen.getByLabelText('Email');
    await waitFor(() => expect(email).toHaveAttribute('aria-invalid', 'true'));
    expect(screen.getByText('An account with this email already exists.')).toBeInTheDocument();

    await u.type(email, 'x');
    expect(email).not.toHaveAttribute('aria-invalid');
  });
});
