import { authResponseSchema, authUserSchema, businessResponseSchema } from '@montra/shared';
import { afterAll, describe, expect, it } from 'vitest';
import type { App } from '../src/app';
import { fixtures, useTestDb } from './db';
import { createTestApp } from './helpers';

/*
 * The owner changes the business's name, type and time zone at any time; the
 * currency only until money is recorded in it, because every amount is stored
 * in that currency.
 */

const PASSWORD = 'correct horse battery';
const DEMO = 'demo-owner@montra.test';

describe('business details', () => {
  const db = useTestDb();
  const opened: App[] = [];
  let counter = 0;
  afterAll(async () => {
    await Promise.all(opened.map((app) => app.close()));
  });

  async function setUp() {
    const app = await createTestApp({ AUTH_RATE_LIMIT_MAX: '1000', DEMO_OWNER_EMAIL: DEMO });
    opened.push(app);
    const business = await db.business.create({ data: fixtures.business({ name: 'Corner Shop' }) });
    const member = async (role: 'OWNER' | 'ACCOUNTANT', email = `p${++counter}@example.com`) => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: { name: 'Someone', email, password: PASSWORD },
      });
      const body = authResponseSchema.parse(res.json());
      await db.membership.create({
        data: { userId: authUserSchema.parse(body.user).id, businessId: business.id, role },
      });
      return body.accessToken;
    };
    const url = `/api/v1/businesses/${business.id}`;
    const patch = (token: string, payload: object) =>
      app.inject({
        method: 'PATCH',
        url,
        headers: { authorization: `Bearer ${token}` },
        payload,
      });
    const get = async (token: string) =>
      businessResponseSchema.parse(
        (
          await app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${token}` } })
        ).json(),
      );
    return { business, member, patch, get };
  }

  const details = {
    name: '  Corner Shop Ltd ',
    industry: 'Groceries',
    currency: 'USD',
    timezone: 'europe/london',
  };

  it('saves the name, type, currency and time zone while no money is recorded', async () => {
    const { member, patch, get } = await setUp();
    const owner = await member('OWNER');
    expect((await get(owner)).currencyLocked).toBe(false);

    const res = await patch(owner, details);
    expect(res.statusCode, res.body).toBe(200);
    expect(businessResponseSchema.parse(res.json())).toMatchObject({
      role: 'OWNER',
      business: {
        name: 'Corner Shop Ltd',
        industry: 'Groceries',
        currency: 'USD',
        timezone: 'Europe/London',
      },
      currencyLocked: false,
    });

    // A blank type clears it.
    const cleared = await patch(owner, { ...details, industry: '  ' });
    expect(businessResponseSchema.parse(cleared.json()).business.industry).toBeNull();
  });

  it('keeps the currency once money is recorded, but the rest still changes', async () => {
    const { business, member, patch, get } = await setUp();
    const owner = await member('OWNER');
    await db.transaction.create({
      data: {
        businessId: business.id,
        type: 'INCOME',
        amountCents: 120_000,
        description: 'Sale',
        category: 'Sales',
        date: new Date('2026-11-02'),
      },
    });
    expect((await get(owner)).currencyLocked).toBe(true);

    const res = await patch(owner, details);
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('CURRENCY_LOCKED');

    const renamed = await patch(owner, { ...details, currency: 'EUR' });
    expect(renamed.statusCode, renamed.body).toBe(200);
    expect(businessResponseSchema.parse(renamed.json()).business).toMatchObject({
      name: 'Corner Shop Ltd',
      currency: 'EUR',
    });
  });

  it('counts a bank balance or a budget as money too', async () => {
    const { business, member, get } = await setUp();
    const owner = await member('OWNER');
    await db.business.update({ where: { id: business.id }, data: { cashBalanceCents: 0 } });
    expect((await get(owner)).currencyLocked).toBe(true);
    await db.business.update({ where: { id: business.id }, data: { cashBalanceCents: null } });
    await db.budget.create({
      data: { businessId: business.id, categoryKey: 'rent', category: 'Rent', limitCents: 50_000 },
    });
    expect((await get(owner)).currencyLocked).toBe(true);
  });

  it('is the owner’s to change: not the accountant’s, and not the demo account’s', async () => {
    const { member, patch } = await setUp();
    const accountant = await member('ACCOUNTANT');
    const refused = await patch(accountant, { ...details, currency: 'EUR' });
    expect(refused.statusCode).toBe(403);

    const demo = await member('OWNER', DEMO);
    const demoRes = await patch(demo, { ...details, currency: 'EUR' });
    expect(demoRes.statusCode).toBe(403);
    expect(demoRes.json().error.code).toBe('ACCOUNT_PROTECTED');
  });

  it('turns away an unknown currency or time zone', async () => {
    const { member, patch } = await setUp();
    const owner = await member('OWNER');
    expect((await patch(owner, { ...details, currency: 'XYZ' })).statusCode).toBe(400);
    expect((await patch(owner, { ...details, timezone: 'Mars/Olympus' })).statusCode).toBe(400);
  });
});
