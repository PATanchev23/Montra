import { authResponseSchema, currentUserResponseSchema } from '@montra/shared';
import { afterAll, describe, expect, it } from 'vitest';
import type { App } from '../src/app';
import type { EmailMessage } from '../src/lib/email';
import { lastWeek, sendWeeklySummaries } from '../src/modules/summary/weekly';
import { fixtures, useTestDb } from './db';
import { createTestApp } from './helpers';

/*
 * Monday's summary: who gets it (switched on, email confirmed), what it says
 * (last week, the balance, what's due, alerts), in their language, once.
 */

// Monday 30 November 2026, 07:00 in Sofia.
const MONDAY = new Date('2026-11-30T05:00:00Z');

describe('weekly summary', () => {
  const db = useTestDb();
  const opened: App[] = [];
  afterAll(async () => {
    await Promise.all(opened.map((app) => app.close()));
  });

  it('knows last week from any day of this one', () => {
    expect(lastWeek('2026-11-30')).toEqual({ from: '2026-11-23', to: '2026-11-29' });
    expect(lastWeek('2026-12-06')).toEqual({ from: '2026-11-23', to: '2026-11-29' });
    expect(lastWeek('2026-12-01')).toEqual({ from: '2026-11-23', to: '2026-11-29' });
  });

  async function people() {
    const business = await db.business.create({
      data: { ...fixtures.business({ name: 'Corner <Shop>' }), timezone: 'Europe/Sofia' },
    });
    const person = async (
      name: string,
      data: { weeklySummary: boolean; emailVerifiedAt: Date | null; emailLanguage?: string },
    ) => {
      const user = await db.user.create({ data: { ...fixtures.user({ name }), ...data } });
      await db.membership.create({ data: { userId: user.id, businessId: business.id } });
      return user;
    };
    const ana = await person('Ana', {
      weeklySummary: true,
      emailVerifiedAt: new Date(),
      emailLanguage: 'bg',
    });
    await person('Unconfirmed', { weeklySummary: true, emailVerifiedAt: null });
    await person('Off', { weeklySummary: false, emailVerifiedAt: new Date() });
    const add = (type: 'INCOME' | 'EXPENSE', amountCents: number, date: string) =>
      db.transaction.create({
        data: {
          businessId: business.id,
          type,
          amountCents,
          description: type === 'INCOME' ? 'Sale' : 'Supplies',
          category: type === 'INCOME' ? 'Sales' : 'Office',
          date: new Date(`${date}T00:00:00Z`),
        },
      });
    await add('INCOME', 120_000, '2026-11-24');
    await add('INCOME', 30_000, '2026-11-29');
    await add('EXPENSE', 45_000, '2026-11-26');
    // Outside last week: not counted in it.
    await add('INCOME', 999_900, '2026-11-20');
    // Moved to and from the business's own savings: neither in nor out.
    for (const type of ['INCOME', 'EXPENSE'] as const) {
      await db.transaction.create({
        data: {
          businessId: business.id,
          type,
          amountCents: 800_000,
          description: 'Own savings account',
          category: 'Transfers',
          date: new Date('2026-11-25T00:00:00Z'),
          isTransfer: true,
        },
      });
    }
    return { ana };
  }

  const run = (sent: EmailMessage[], options: { now?: Date; scheduledAt?: Date } = {}) =>
    sendWeeklySummaries(db, async (message) => void sent.push(message), {
      webAppUrl: 'https://app.montra.test',
      scheduledAt: options.scheduledAt ?? MONDAY,
      now: options.now ?? MONDAY,
      wait: async () => {},
    });

  it('emails those who switched it on and confirmed their email, in their language', async () => {
    const { ana } = await people();
    const sent: (EmailMessage & { idempotencyKey?: string })[] = [];
    expect(await run(sent)).toEqual({ sent: 1, failed: 0, skipped: 0 });

    expect(sent).toHaveLength(1);
    const [email] = sent;
    expect(email).toMatchObject({
      to: ana.email,
      subject: 'Вашата седмица в Montra: Corner <Shop>',
      idempotencyKey: `weekly-summary/${ana.id}/2026-11-30`,
    });
    expect(email!.text).toContain('Миналата седмица (23.11 – 29.11)');
    expect(email!.text).toMatch(/Приходи: 1\s?500\s€/);
    expect(email!.text).toMatch(/Разходи: 450\s€/);
    expect(email!.html).toContain('Corner &lt;Shop&gt;');
    expect(email!.html).toContain('href="https://app.montra.test/settings#notifications"');
  });

  it('sends nothing for a late run, so an outage never mails Monday’s news on Thursday', async () => {
    await people();
    const sent: EmailMessage[] = [];
    const thursday = new Date('2026-12-03T05:00:00Z');
    expect(await run(sent, { now: thursday })).toEqual({ sent: 0, failed: 0, skipped: 0 });
    expect(sent).toHaveLength(0);
  });

  it('carries on past someone whose email fails', async () => {
    await people();
    const result = await sendWeeklySummaries(
      db,
      async () => {
        throw new Error('Email not sent: rate_limit_exceeded');
      },
      {
        webAppUrl: 'https://app.montra.test',
        scheduledAt: MONDAY,
        now: MONDAY,
        wait: async () => {},
      },
    );
    expect(result).toEqual({ sent: 0, failed: 1, skipped: 0 });
  });

  it('is switched on and off from Settings, and remembers the language', async () => {
    const app = await createTestApp({ AUTH_RATE_LIMIT_MAX: '1000' }, { mailer: null });
    opened.push(app);
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { name: 'Ana', email: 'ana@example.com', password: 'correct horse battery' },
    });
    const { accessToken, user } = authResponseSchema.parse(res.json());
    expect(user.weeklySummary).toBe(false);
    const put = (payload: object) =>
      app.inject({
        method: 'PUT',
        url: '/api/v1/auth/me/weekly-summary',
        headers: { authorization: `Bearer ${accessToken}` },
        payload,
      });

    expect((await put({ enabled: true, language: 'bg' })).statusCode).toBe(204);
    const me = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${accessToken}` },
    });
    expect(currentUserResponseSchema.parse(me.json()).user.weeklySummary).toBe(true);
    expect(await db.user.findUniqueOrThrow({ where: { id: user.id } })).toMatchObject({
      weeklySummary: true,
      emailLanguage: 'bg',
    });

    await put({ enabled: false });
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).weeklySummary).toBe(false);
  });
});
