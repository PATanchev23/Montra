import {
  apiErrorSchema,
  authResponseSchema,
  businessResponseSchema,
  completeOnboardingResponseSchema,
  currentUserResponseSchema,
} from '@montra/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadSeedConfig } from '../prisma/seed/config';
import { seedDatabase, TECHSTORE } from '../prisma/seed/techstore';
import type { App } from '../src/app';
import { fixtures, useTestDb } from './db';
import { createTestApp } from './helpers';
import { REFRESH_COOKIE } from '../src/modules/auth/routes';

/*
 * The two accounts judges use, seeded exactly as `npm run db:seed` does,
 * exercised through the HTTP API: what each can open, and that the viewer
 * cannot change anything by calling the API directly.
 */

const OWNER = { email: 'owner@demo.example', password: 'owner-demo-password' };
const VIEWER = { email: 'viewer@demo.example', password: 'viewer-demo-password' };

const config = loadSeedConfig({
  DEMO_OWNER_EMAIL: OWNER.email,
  DEMO_OWNER_PASSWORD: OWNER.password,
  DEMO_VIEWER_EMAIL: VIEWER.email,
  DEMO_VIEWER_PASSWORD: VIEWER.password,
});

describe('demo accounts', () => {
  const db = useTestDb();
  let app: App;
  let techstoreId: string;

  beforeAll(async () => {
    app = await createTestApp({
      AUTH_RATE_LIMIT_MAX: '1000',
      DEMO_OWNER_EMAIL: OWNER.email,
      DEMO_VIEWER_EMAIL: VIEWER.email,
    });
  });
  afterAll(() => app.close());

  beforeEach(async () => {
    techstoreId = (await seedDatabase(db, config)).businessId;
  });

  async function login({ email, password }: { email: string; password: string }) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email, password },
    });
    expect(res.statusCode).toBe(200);
    const cookie = res.cookies.find((c) => c.name === REFRESH_COOKIE);
    return { ...authResponseSchema.parse(res.json()), refreshCookie: cookie?.value };
  }

  const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

  const getBusiness = (token: string, businessId: string) =>
    app.inject({ method: 'GET', url: `/api/v1/businesses/${businessId}`, headers: bearer(token) });

  const me = (token: string) =>
    app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: bearer(token) });

  const techstoreSummary = () => ({
    id: techstoreId,
    slug: TECHSTORE.slug,
    name: TECHSTORE.name,
    currency: TECHSTORE.currency,
    timezone: TECHSTORE.timezone,
  });

  describe('OWNER', () => {
    it('signs in as the owner of TechStore, with onboarding already complete', async () => {
      const owner = await login(OWNER);

      expect(owner.memberships).toEqual([{ role: 'OWNER', business: techstoreSummary() }]);
      expect(owner.onboarding).toEqual({ status: 'COMPLETED', currentStep: 'REVIEW' });
    });

    it('opens TechStore with its settings', async () => {
      const { accessToken } = await login(OWNER);
      const res = await getBusiness(accessToken, techstoreId);

      expect(res.statusCode).toBe(200);
      const { slug: _slug, ...settings } = TECHSTORE;
      expect(businessResponseSchema.parse(res.json())).toEqual({
        role: 'OWNER',
        business: { ...techstoreSummary(), ...settings },
        // TechStore has its sample transactions, so its currency stays.
        currencyLocked: true,
      });
    });

    it('seeds TechStore as registered for VAT', async () => {
      const business = await db.business.findUniqueOrThrow({ where: { id: techstoreId } });
      expect(business.vatRegistered).toBe(true);
    });

    it('cannot onboard a second time', async () => {
      const { accessToken } = await login(OWNER);
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/onboarding/complete',
        headers: bearer(accessToken),
      });

      expect(res.statusCode).toBe(409);
      expect(apiErrorSchema.parse(res.json()).error.code).toBe('ONBOARDING_ALREADY_COMPLETED');
    });
  });

  describe('VIEWER', () => {
    it('signs in as a viewer of TechStore, without needing to onboard', async () => {
      const viewer = await login(VIEWER);

      expect(viewer.memberships).toEqual([{ role: 'VIEWER', business: techstoreSummary() }]);
      // NOT_STARTED, yet the app opens: access comes from the membership.
      expect(viewer.onboarding.status).toBe('NOT_STARTED');
    });

    it('opens TechStore read-only', async () => {
      const { accessToken } = await login(VIEWER);
      const res = await getBusiness(accessToken, techstoreId);

      expect(res.statusCode).toBe(200);
      expect(businessResponseSchema.parse(res.json())).toMatchObject({
        role: 'VIEWER',
        business: techstoreSummary(),
      });
    });

    it('cannot change TechStore by calling the API directly', async () => {
      const { accessToken } = await login(VIEWER);
      const before = await db.business.findUniqueOrThrow({ where: { id: techstoreId } });
      const membershipsBefore = await db.membership.findMany({
        where: { businessId: techstoreId },
        orderBy: { createdAt: 'asc' },
      });

      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const) {
        for (const url of [`/api/v1/businesses/${techstoreId}`, '/api/v1/businesses']) {
          // POST /businesses exists (adding a business of one's own); it is checked below.
          if (method === 'POST' && url === '/api/v1/businesses') continue;
          const res = await app.inject({
            method,
            url,
            headers: bearer(accessToken),
            payload: { name: 'Hacked', role: 'OWNER' },
          });
          // PATCH on the business exists (the owner edits its details): the viewer is refused.
          const exists = method === 'PATCH' && url !== '/api/v1/businesses';
          expect(res.statusCode, `${method} ${url}`).toBe(exists ? 403 : 404);
        }
      }

      // Adding a business acts only on the caller, and only for an account that
      // owns one already: the viewer owns none, so it is sent to onboarding.
      const added = await app.inject({
        method: 'POST',
        url: '/api/v1/businesses',
        headers: bearer(accessToken),
        payload: {
          businessDetails: { name: 'TechStore', currency: 'EUR', timezone: 'Europe/Sofia' },
        },
      });
      expect(added.statusCode).toBe(409);

      // Onboarding acts only on the caller: it gives the viewer a business of
      // their own (by design), never TechStore or a better role in it.
      const draft = {
        businessDetails: { name: 'TechStore', currency: 'EUR', timezone: 'Europe/Sofia' },
      };
      await app.inject({
        method: 'PUT',
        url: '/api/v1/onboarding',
        headers: bearer(accessToken),
        payload: { currentStep: 'REVIEW', draft },
      });
      const completed = await app.inject({
        method: 'POST',
        url: '/api/v1/onboarding/complete',
        headers: bearer(accessToken),
      });
      const own = completeOnboardingResponseSchema.parse(completed.json()).membership.business;
      expect(own.id).not.toBe(techstoreId);

      // Nor the budgets or the bank balance the forecasts start from.
      for (const [url, payload] of [
        ['budgets', { limits: [] }],
        ['cash-settings', { balanceCents: 0, lowBalanceThresholdCents: null }],
        ['vat-settings', { registered: false, opening: null, categories: [] }],
      ] as const) {
        const res = await app.inject({
          method: 'PUT',
          url: `/api/v1/businesses/${techstoreId}/${url}`,
          headers: bearer(accessToken),
          payload,
        });
        expect(res.statusCode, url).toBe(403);
      }

      expect(await db.business.findUniqueOrThrow({ where: { id: techstoreId } })).toEqual(before);
      expect(
        await db.membership.findMany({
          where: { businessId: techstoreId },
          orderBy: { createdAt: 'asc' },
        }),
      ).toEqual(membershipsBefore);
      expect(
        currentUserResponseSchema.parse((await me(accessToken)).json()).memberships[0],
      ).toEqual({ role: 'VIEWER', business: techstoreSummary() });
    });
  });

  it('VIEWER is refused every business write route, and an outsider cannot find them', async () => {
    const viewer = await login(VIEWER);
    const outsider = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { name: 'Outsider', email: 'outsider@demo.example', password: 'outsider-password' },
    });
    const outsiderToken = authResponseSchema.parse(outsider.json()).accessToken;
    const transaction = await db.transaction.create({
      data: {
        businessId: techstoreId,
        type: 'INCOME',
        amountCents: 1000,
        description: 'Sale',
        category: 'Sales',
        date: new Date('2026-10-01'),
      },
    });
    const before = await db.transaction.findMany({ orderBy: { id: 'asc' } });

    const routes = writeRoutes(app).filter((route) => route.includes('{businessId}'));
    expect(routes.length).toBeGreaterThan(0);
    for (const route of routes) {
      const [method, path] = route.split(' ') as ['POST' | 'PUT' | 'PATCH' | 'DELETE', string];
      const url = path
        .replace('{businessId}', techstoreId)
        .replace('{transactionId}', transaction.id)
        .replace(/\{\w+\}/g, 'some-id');
      const send = (token: string) =>
        app.inject({
          method,
          url: `${url}?source=GENERIC_CSV&fileName=x.csv`,
          headers: { ...bearer(token), 'content-type': 'text/csv' },
          payload: 'Date,Description,Amount\n2026-10-01,Sale,10\n',
        });
      expect((await send(viewer.accessToken)).statusCode, `VIEWER ${route}`).toBe(403);
      expect((await send(outsiderToken)).statusCode, `outsider ${route}`).toBe(404);
    }

    // Asking Ask Montra is open to a viewer (here the model is off: 503), never to an outsider.
    for (const route of READS_BY_POST) {
      const path = route.split(' ')[1]!.replace('{businessId}', techstoreId);
      const ask = (token: string) =>
        app.inject({
          method: 'POST',
          url: path,
          headers: bearer(token),
          payload: { messages: [{ role: 'user', text: 'How are sales?' }], language: 'en' },
        });
      expect((await ask(viewer.accessToken)).statusCode, `VIEWER ${route}`).toBe(503);
      expect((await ask(outsiderToken)).statusCode, `outsider ${route}`).toBe(404);
    }

    expect(await db.transaction.findMany({ orderBy: { id: 'asc' } })).toEqual(before);
    expect(await db.importBatch.count()).toBe(0);
  });

  describe('both accounts', () => {
    it.each([
      ['OWNER', OWNER],
      ['VIEWER', VIEWER],
    ])('%s cannot open a business they are not a member of', async (_role, account) => {
      const other = await db.business.create({ data: fixtures.business({ name: 'Other' }) });
      const { accessToken } = await login(account);

      const res = await getBusiness(accessToken, other.id);
      expect(res.statusCode).toBe(404);
      expect(apiErrorSchema.parse(res.json()).error).toMatchObject({
        code: 'NOT_FOUND',
        message: 'Business not found.',
      });
    });

    it.each([
      ['OWNER', OWNER, 'OWNER'],
      ['VIEWER', VIEWER, 'VIEWER'],
    ])(
      '%s keeps their role across refresh, and loses access on logout',
      async (_label, account, role) => {
        const session = await login(account);
        const cookie = { [REFRESH_COOKIE]: session.refreshCookie! };
        const origin = { origin: 'http://localhost:5173' };

        const refreshed = await app.inject({
          method: 'POST',
          url: '/api/v1/auth/refresh',
          cookies: cookie,
          headers: origin,
        });
        expect(refreshed.statusCode).toBe(200);
        const next = authResponseSchema.parse(refreshed.json());
        expect(next.memberships[0]?.role).toBe(role);
        expect((await getBusiness(next.accessToken, techstoreId)).json()).toMatchObject({ role });

        const rotated = refreshed.cookies.find((c) => c.name === REFRESH_COOKIE)!.value;
        const logout = await app.inject({
          method: 'POST',
          url: '/api/v1/auth/logout',
          cookies: { [REFRESH_COOKIE]: rotated },
          headers: { ...origin, ...bearer(next.accessToken) },
        });
        expect(logout.statusCode).toBe(204);
        expect((await getBusiness(next.accessToken, techstoreId)).statusCode).toBe(401);
      },
    );

    it.each([
      ['OWNER', OWNER],
      ['VIEWER', VIEWER],
    ])('%s cannot delete their account, so TechStore stays intact', async (_role, account) => {
      const { accessToken } = await login(account);

      const res = await app.inject({
        method: 'DELETE',
        url: '/api/v1/auth/me',
        headers: bearer(accessToken),
        payload: { password: account.password },
      });

      expect(res.statusCode).toBe(403);
      expect(apiErrorSchema.parse(res.json()).error.code).toBe('ACCOUNT_PROTECTED');
      expect(await db.user.count({ where: { email: account.email } })).toBe(1);
      expect((await getBusiness(accessToken, techstoreId)).statusCode).toBe(200);
    });
  });
});

/**
 * POST routes that change nothing: a question to Ask Montra is sent with its
 * conversation as a body, and any change it proposes is made later through a
 * write route. Any member may use them; the test below checks that viewers
 * can and outsiders cannot.
 */
const READS_BY_POST = ['POST /api/v1/businesses/{businessId}/assistant/chat'];

/** Every route that changes data, from the OpenAPI document, as "METHOD /path". */
function writeRoutes(app: App): string[] {
  const paths = (app.swagger() as { paths: Record<string, Record<string, unknown>> }).paths;
  return Object.entries(paths)
    .flatMap(([path, methods]) =>
      Object.keys(methods)
        .map((method) => method.toUpperCase())
        .filter((method) => !['GET', 'HEAD', 'OPTIONS'].includes(method))
        .map((method) => `${method} ${path.replace(/\/$/, '')}`),
    )
    .filter((route) => !READS_BY_POST.includes(route))
    .sort();
}

describe('write surface of the API', () => {
  let app: App;
  beforeAll(async () => {
    app = await createTestApp();
  });
  afterAll(() => app.close());

  /*
   * Account, onboarding, billing and adding a business act only on the caller (the billing
   * webhook only on an event signed by Stripe). Every write under
   * /businesses/{businessId} must be OWNER-only: the test below calls each of
   * them as the demo viewer. A new write route must be added here.
   */
  it('lists every write route', () => {
    expect(writeRoutes(app)).toEqual([
      'DELETE /api/v1/auth/me',
      'DELETE /api/v1/auth/me/push-device',
      'DELETE /api/v1/businesses/{businessId}/categories/rules/{ruleId}',
      'DELETE /api/v1/businesses/{businessId}/imports/{importId}',
      'DELETE /api/v1/businesses/{businessId}/imports/{importId}/transactions',
      'DELETE /api/v1/businesses/{businessId}/invitations/{invitationId}',
      'DELETE /api/v1/businesses/{businessId}/members/{userId}',
      'DELETE /api/v1/businesses/{businessId}/transactions/{transactionId}',
      'PATCH /api/v1/auth/me',
      'PATCH /api/v1/businesses/{businessId}',
      'PATCH /api/v1/businesses/{businessId}/transactions/{transactionId}',
      'POST /api/v1/auth/forgot-password',
      'POST /api/v1/auth/login',
      'POST /api/v1/auth/logout',
      'POST /api/v1/auth/refresh',
      'POST /api/v1/auth/register',
      'POST /api/v1/auth/reset-password',
      'POST /api/v1/auth/verify-email',
      'POST /api/v1/auth/verify-email/resend',
      'POST /api/v1/billing/checkout',
      'POST /api/v1/billing/portal',
      'POST /api/v1/billing/webhook',
      'POST /api/v1/businesses',
      'POST /api/v1/businesses/{businessId}/categories/merge',
      'POST /api/v1/businesses/{businessId}/categories/rules',
      'POST /api/v1/businesses/{businessId}/imports',
      'POST /api/v1/businesses/{businessId}/imports/{importId}/confirm',
      'POST /api/v1/businesses/{businessId}/invitations',
      'POST /api/v1/businesses/{businessId}/receipts',
      'POST /api/v1/businesses/{businessId}/transactions',
      'POST /api/v1/invitations/received/{invitationId}/accept',
      'POST /api/v1/invitations/{token}/accept',
      'POST /api/v1/onboarding/complete',
      'PUT /api/v1/auth/me/push-device',
      'PUT /api/v1/auth/me/weekly-summary',
      'PUT /api/v1/auth/password',
      'PUT /api/v1/businesses/{businessId}/budgets',
      'PUT /api/v1/businesses/{businessId}/cash-settings',
      'PUT /api/v1/businesses/{businessId}/forecast-methods',
      'PUT /api/v1/businesses/{businessId}/imports/{importId}/mapping',
      'PUT /api/v1/businesses/{businessId}/review/checks',
      'PUT /api/v1/businesses/{businessId}/vat-settings',
      'PUT /api/v1/onboarding',
    ]);
  });
});
