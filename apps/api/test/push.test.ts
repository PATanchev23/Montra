import { authResponseSchema, type VatThreshold } from '@montra/shared';
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { App } from '../src/app';
import type { PushMessage, PushTicket } from '../src/lib/push';
import { noticeMessage, noticesFrom, sendPushAlerts } from '../src/modules/push/alerts';
import { fixtures, useTestDb } from './db';
import { createTestApp } from './helpers';

/*
 * Push notifications on the phone: which phones get them (switched on in the
 * app), what they say (the alerts, in the phone's language), and only once.
 */

// Thursday 3 December 2026, 08:00 in Sofia.
const MORNING = new Date('2026-12-03T06:00:00Z');
const TOKEN_A = 'ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]';
const TOKEN_B = 'ExponentPushToken[bbbbbbbbbbbbbbbbbbbbbb]';

describe('push notifications', () => {
  const db = useTestDb();
  const opened: App[] = [];
  afterAll(async () => {
    await Promise.all(opened.map((app) => app.close()));
  });

  describe('PUT and DELETE /auth/me/push-device', () => {
    async function signUp(app: App, email: string) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: { name: 'Ana', email, password: 'correct horse battery' },
      });
      return authResponseSchema.parse(res.json());
    }
    const call = (app: App, method: 'PUT' | 'DELETE', token: string, payload: object) =>
      app.inject({
        method,
        url: '/api/v1/auth/me/push-device',
        headers: { authorization: `Bearer ${token}` },
        payload,
      });

    it('keeps the phone for whoever signed in on it last, and forgets it when asked', async () => {
      const app = await createTestApp({ AUTH_RATE_LIMIT_MAX: '1000' }, { mailer: null });
      opened.push(app);
      const ana = await signUp(app, 'ana@example.com');
      const bo = await signUp(app, 'bo@example.com');

      const on = { token: TOKEN_A, platform: 'ios', language: 'bg' };
      expect((await call(app, 'PUT', ana.accessToken, on)).statusCode).toBe(204);
      expect(await db.pushDevice.findMany({ select: { userId: true, language: true } })).toEqual([
        { userId: ana.user.id, language: 'bg' },
      ]);

      // Bo signs in on the same phone: the alerts follow Bo, not Ana.
      expect((await call(app, 'PUT', bo.accessToken, { ...on, language: 'en' })).statusCode).toBe(
        204,
      );
      expect(await db.pushDevice.findMany({ select: { userId: true, language: true } })).toEqual([
        { userId: bo.user.id, language: 'en' },
      ]);

      // Ana cannot switch off a phone that is not hers.
      expect((await call(app, 'DELETE', ana.accessToken, { token: TOKEN_A })).statusCode).toBe(204);
      expect(await db.pushDevice.count()).toBe(1);
      expect((await call(app, 'DELETE', bo.accessToken, { token: TOKEN_A })).statusCode).toBe(204);
      expect(await db.pushDevice.count()).toBe(0);
    });

    it('refuses what is not an Expo push token, and anyone signed out', async () => {
      const app = await createTestApp({ AUTH_RATE_LIMIT_MAX: '1000' }, { mailer: null });
      opened.push(app);
      const ana = await signUp(app, 'ana@example.com');
      const bad = { token: 'https://example.com/hook', platform: 'ios', language: 'en' };
      expect((await call(app, 'PUT', ana.accessToken, bad)).statusCode).toBe(400);
      const anonymous = await app.inject({
        method: 'PUT',
        url: '/api/v1/auth/me/push-device',
        payload: { token: TOKEN_A, platform: 'ios', language: 'en' },
      });
      expect(anonymous.statusCode).toBe(401);
      expect(await db.pushDevice.count()).toBe(0);
    });
  });

  describe('the morning run', () => {
    /** Ana has two phones, one in Bulgarian; her business went over its Ads budget. */
    async function overBudget() {
      const business = await db.business.create({
        data: { ...fixtures.business({ name: 'Corner Shop' }), timezone: 'Europe/Sofia' },
      });
      const ana = await db.user.create({ data: fixtures.user({ name: 'Ana' }) });
      await db.membership.create({ data: { userId: ana.id, businessId: business.id } });
      await db.pushDevice.createMany({
        data: [
          { userId: ana.id, token: TOKEN_A, platform: 'ios', language: 'en' },
          { userId: ana.id, token: TOKEN_B, platform: 'android', language: 'bg' },
        ],
      });
      // Someone without a phone switched on gets nothing.
      const off = await db.user.create({ data: fixtures.user({ name: 'Off' }) });
      await db.membership.create({ data: { userId: off.id, businessId: business.id } });
      await db.budget.create({
        data: { businessId: business.id, categoryKey: 'ads', category: 'Ads', limitCents: 5_000 },
      });
      await db.transaction.create({
        data: {
          businessId: business.id,
          type: 'EXPENSE',
          amountCents: 9_000,
          description: 'Campaign',
          category: 'Ads',
          date: new Date('2026-12-02T00:00:00Z'),
        },
      });
      return { ana, business };
    }

    const accepting = (sent: PushMessage[]) => async (messages: PushMessage[]) => {
      sent.push(...messages);
      return messages.map((): PushTicket => ({ status: 'ok', id: crypto.randomUUID() }));
    };

    it('tells each phone in its language, opening the right screen', async () => {
      const { business } = await overBudget();
      const sent: PushMessage[] = [];
      const run = await sendPushAlerts(db, accepting(sent), {
        scheduledAt: MORNING,
        now: MORNING,
      });
      expect(run).toEqual({ sent: 2, failed: 0, removed: 0 });
      expect(sent).toHaveLength(2);
      const [en, bg] = [sent.find((m) => m.to === TOKEN_A)!, sent.find((m) => m.to === TOKEN_B)!];
      expect(en).toMatchObject({
        title: 'Ads is over budget',
        data: { businessId: business.id, screen: 'budgets' },
        channelId: 'alerts',
        sound: 'default',
      });
      expect(en.body).toMatch(/^€90 spent of €50 this month$/);
      expect(bg.title).toBe('Ads е над бюджета');
      expect(bg.body).toMatch(/^Изхарчени 90\s€ от 50\s€ този месец$/);
    });

    it('tells an alert once, and again only when nothing reached the phone', async () => {
      await overBudget();
      const sent: PushMessage[] = [];
      await sendPushAlerts(db, accepting(sent), { scheduledAt: MORNING, now: MORNING });
      const tomorrow = new Date(MORNING.getTime() + 86_400_000);
      expect(
        await sendPushAlerts(db, accepting(sent), { scheduledAt: tomorrow, now: tomorrow }),
      ).toEqual({ sent: 0, failed: 0, removed: 0 });
      expect(sent).toHaveLength(2);
    });

    it('gives the alert back when sending fails, so the next run tries again', async () => {
      await overBudget();
      const failing = async () => {
        throw new Error('Push not sent: the service answered 503');
      };
      expect(await sendPushAlerts(db, failing, { scheduledAt: MORNING, now: MORNING })).toEqual({
        sent: 0,
        failed: 2,
        removed: 0,
      });
      expect(await db.pushSent.count()).toBe(0);
      const sent: PushMessage[] = [];
      await sendPushAlerts(db, accepting(sent), { scheduledAt: MORNING, now: MORNING });
      expect(sent).toHaveLength(2);
    });

    it('drops a phone the app was removed from', async () => {
      await overBudget();
      const run = await sendPushAlerts(
        db,
        async (messages) =>
          messages.map((m): PushTicket =>
            m.to === TOKEN_B
              ? { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } }
              : { status: 'ok', id: crypto.randomUUID() },
          ),
        { scheduledAt: MORNING, now: MORNING },
      );
      expect(run).toEqual({ sent: 1, failed: 1, removed: 1 });
      expect(await db.pushDevice.findMany({ select: { token: true } })).toEqual([
        { token: TOKEN_A },
      ]);
    });

    /** Ana's shop with €1,000 in the bank today and a warning at €500; one phone, in English. */
    async function shopWithBalance() {
      const business = await db.business.create({
        data: {
          ...fixtures.business({ name: 'Corner Shop' }),
          timezone: 'Europe/Sofia',
          cashBalanceCents: 100_000,
          cashBalanceDate: new Date('2026-12-03T00:00:00Z'),
          lowBalanceThresholdCents: 50_000,
        },
      });
      const ana = await db.user.create({ data: fixtures.user({ name: 'Ana' }) });
      await db.membership.create({ data: { userId: ana.id, businessId: business.id } });
      await db.pushDevice.create({
        data: { userId: ana.id, token: TOKEN_A, platform: 'ios', language: 'en' },
      });
      const add = (date: string, amountCents: number, description: string, type = 'EXPENSE') =>
        db.transaction.create({
          data: {
            businessId: business.id,
            type: type as 'EXPENSE' | 'INCOME',
            amountCents,
            description,
            category: 'Bills',
            date: new Date(`${date}T00:00:00Z`),
          },
        });
      return { business, add };
    }

    it('warns once when cash is heading under the warning level, and again only when that comes sooner', async () => {
      const { add } = await shopWithBalance();
      await add('2026-12-01', 100, 'Stamps');
      const tax = await add('2026-12-20', 70_000, 'VAT');
      const sent: PushMessage[] = [];
      const run = (at: Date) => sendPushAlerts(db, accepting(sent), { scheduledAt: at, now: at });
      const day = (n: number) => new Date(MORNING.getTime() + n * 86_400_000);

      await run(MORNING);
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({
        title: 'Cash is heading below your warning level',
        data: { screen: 'cashflow' },
      });
      expect(sent[0]!.body).toMatch(/under the €500 you set$/);

      // The same day again the next morning: nothing new.
      await run(day(1));
      expect(sent).toHaveLength(1);

      // A bigger bill moves it ten days sooner.
      await add('2026-12-10', 60_000, 'Stock');
      await run(day(2));
      expect(sent).toHaveLength(2);
      expect(sent[1]!.title).toBe('Cash runs low sooner than expected');
      expect(sent[1]!.body).toMatch(/10 days earlier than/);

      // Later again (the bill is gone): no news.
      await db.transaction.deleteMany({ where: { description: 'Stock' } });
      await db.transaction.update({ where: { id: tax.id }, data: { amountCents: 80_000 } });
      await run(day(3));
      expect(sent).toHaveLength(2);
    });

    it('tells a VAT threshold crossing, and again only when it comes earlier', async () => {
      const { add } = await shopWithBalance();
      await add('2026-02-01', 3_000_000, 'Order', 'INCOME');
      const late = await add('2026-11-10', 3_000_000, 'Order', 'INCOME');
      const sent: PushMessage[] = [];
      const run = (at: Date) => sendPushAlerts(db, accepting(sent), { scheduledAt: at, now: at });
      const day = (n: number) => new Date(MORNING.getTime() + n * 86_400_000);
      const vatSent = () => sent.filter((m) => m.title.includes('VAT threshold'));

      await run(MORNING);
      expect(vatSent().map((m) => m.title)).toEqual(['You passed the VAT threshold on 10 Nov']);

      // An earlier sale imported later moves the crossing to 3 November.
      await add('2026-11-03', 3_000_000, 'Order', 'INCOME');
      await db.transaction.update({ where: { id: late.id }, data: { amountCents: 1_000 } });
      await run(day(1));
      expect(vatSent()).toHaveLength(2);
      expect(vatSent()[1]!.title).toBe('You passed the VAT threshold on 3 Nov');
      expect(vatSent()[1]!.body).toMatch(/^Earlier than we told you before\. /);

      // Later again: no news.
      await db.transaction.deleteMany({ where: { date: new Date('2026-11-03T00:00:00Z') } });
      await db.transaction.update({ where: { id: late.id }, data: { amountCents: 3_000_000 } });
      await run(day(2));
      expect(vatSent()).toHaveLength(2);
    });

    it('tells when a payout is late, once', async () => {
      const { add } = await shopWithBalance();
      // Stripe paid out every Thursday until 19 November.
      for (const date of ['2026-10-29', '2026-11-05', '2026-11-12', '2026-11-19']) {
        await add(date, 40_000, 'Stripe payout', 'INCOME');
      }
      const sent: PushMessage[] = [];
      await sendPushAlerts(db, accepting(sent), { scheduledAt: MORNING, now: MORNING });
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({
        title: 'Stripe payout is late',
        data: { screen: 'cashflow' },
      });
      expect(sent[0]!.body).toMatch(/^Expected .*26 Nov.*, usually about €400$/);
      await sendPushAlerts(db, accepting(sent), { scheduledAt: MORNING, now: MORNING });
      expect(sent).toHaveLength(1);
    });

    it('sends nothing for a late run, so an outage never wakes anyone at night', async () => {
      await overBudget();
      const sent: PushMessage[] = [];
      const evening = new Date('2026-12-03T18:00:00Z');
      expect(
        await sendPushAlerts(db, accepting(sent), { scheduledAt: MORNING, now: evening }),
      ).toEqual({ sent: 0, failed: 0, removed: 0 });
      expect(sent).toHaveLength(0);
    });
  });

  describe('as things happen on the website', () => {
    const sofiaToday = () =>
      new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Sofia' }).format(new Date());

    it('tells the phone the moment a new expense takes a budget over, and only once', async () => {
      const sent: PushMessage[] = [];
      const app = await createTestApp(
        { AUTH_RATE_LIMIT_MAX: '1000' },
        {
          mailer: null,
          pushSender: async (messages) => {
            sent.push(...messages);
            return messages.map((): PushTicket => ({ status: 'ok', id: crypto.randomUUID() }));
          },
        },
      );
      opened.push(app);
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: { name: 'Ana', email: 'ana@example.com', password: 'correct horse battery' },
      });
      const { accessToken, user } = authResponseSchema.parse(res.json());
      const business = await db.business.create({
        data: { ...fixtures.business({ name: 'Corner Shop' }), timezone: 'Europe/Sofia' },
      });
      await db.membership.create({ data: { userId: user.id, businessId: business.id } });
      await db.pushDevice.create({
        data: { userId: user.id, token: TOKEN_A, platform: 'ios', language: 'en' },
      });
      const call = (method: 'POST' | 'PUT', path: string, payload: object) =>
        app.inject({
          method,
          url: `/api/v1/businesses/${business.id}${path}`,
          headers: { authorization: `Bearer ${accessToken}` },
          payload,
        });
      const spend = (amountCents: number) =>
        call('POST', '/transactions', {
          type: 'EXPENSE',
          amountCents,
          description: 'Campaign',
          category: 'Ads',
          date: sofiaToday(),
        });

      expect(
        (await call('PUT', '/budgets', { limits: [{ category: 'Ads', limitCents: 5_000 }] }))
          .statusCode,
      ).toBe(200);
      expect((await spend(3_000)).statusCode).toBe(201);
      // Under the limit: nothing to say.
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(sent).toHaveLength(0);

      expect((await spend(4_000)).statusCode).toBe(201);
      await vi.waitFor(() => expect(sent).toHaveLength(1));
      expect(sent[0]).toMatchObject({
        to: TOKEN_A,
        title: 'Ads is over budget',
        body: '€70 spent of €50 this month',
        data: { businessId: business.id, screen: 'budgets' },
      });

      // Further over the same month: already told.
      expect((await spend(1_000)).statusCode).toBe(201);
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(sent).toHaveLength(1);
    });
  });

  it('notices budgets passed or close, and the largest payments due in three days, each by a stable key', () => {
    const line = (category: string, spentCents: number, limitCents: number) => ({
      category,
      spentCents,
      limitCents,
      paceCents: 0,
      history: [],
      fixed: false,
    });
    const pay = (description: string, dueDate: string, amountCents: number, income = false) => ({
      id: description,
      dueDate,
      description,
      category: 'Bills',
      type: income ? ('INCOME' as const) : ('EXPENSE' as const),
      amountCents,
      certainty: 'scheduled' as const,
      balanceAfterCents: 0,
    });
    const notices = noticesFrom('b1', {
      today: '2026-12-03',
      lines: [
        line('Ads', 9_000, 5_000),
        line('Rent', 5_000, 5_000),
        line('Stock', 4_400, 5_000),
        line('Fuel', 4_600, 5_000),
        { ...line('Salaries', 5_000, 5_000), fixed: true },
      ],
      upcoming: [
        pay('Rent', '2026-12-05', 120_000),
        pay('Water', '2026-12-04', 2_000),
        pay('Phone', '2026-12-06', 3_000),
        pay('Power', '2026-12-06', 9_000),
        pay('Salaries', '2026-12-20', 450_000),
        pay('Client', '2026-12-04', 99_000, true),
      ],
    });
    // Over first, then close (90% or more, not counting budgets of fixed payments).
    expect(notices.map((n) => n.key)).toEqual([
      'over:b1:2026-12:ads',
      'near:b1:2026-12:rent',
      'near:b1:2026-12:fuel',
      'due:b1:2026-12-05:Rent',
      'due:b1:2026-12-06:Power',
      'due:b1:2026-12-06:Phone',
    ]);
  });
});

describe('VAT threshold notices', () => {
  const vat = (overrides: Partial<VatThreshold>): VatThreshold => ({
    year: 2026,
    thresholdCents: 5_113_000,
    countedCents: 3_600_000,
    openingCents: 0,
    leftCents: 1_513_000,
    percent: 70,
    asOf: '2026-11-18',
    recordsStart: '2026-01-02',
    incomplete: false,
    crossedDate: null,
    crossedBeforeRecords: false,
    deadlineDate: null,
    forecastDate: null,
    level: '70',
    categories: [],
    ...overrides,
  });
  const watch = (v: VatThreshold | null, today = '2026-11-20') =>
    noticesFrom('b1', { today, lines: [], upcoming: [], vat: v });
  const keys = (v: VatThreshold | null) => watch(v).map((n) => n.key);
  const shop = { id: 'b1', name: 'Corner Shop', currency: 'EUR' };
  const say = (v: VatThreshold, language: 'en' | 'bg' = 'en', today = '2026-11-20') =>
    noticeMessage(watch(v, today)[0]!, shop, { token: 't', language, named: false });

  it('tells 70% and 90% once a year each', () => {
    expect(keys(vat({ level: '70' }))).toEqual(['vat:b1:2026:70']);
    expect(keys(vat({ level: '90' }))).toEqual(['vat:b1:2026:90']);
    expect(say(vat({ level: '70' }))).toMatchObject({
      title: 'You’ve used 70% of the VAT threshold',
      body: '€36,000 of €51,130 this year',
      data: { screen: 'cashflow' },
    });
  });

  it('keys a forecast, a maybe-crossed and a crossed notice by its date', () => {
    expect(keys(vat({ level: 'forecast', forecastDate: '2026-11-14' }))).toEqual([
      'vat:b1:2026:forecast:2026-11-14',
    ]);
    expect(keys(vat({ level: 'maybe-crossed', forecastDate: '2026-06-02' }))).toEqual([
      'vat:b1:2026:maybe-crossed:2026-06-02',
    ]);
    expect(
      keys(vat({ level: 'crossed', crossedDate: '2026-11-03', deadlineDate: '2026-11-10' })),
    ).toEqual(['vat:b1:2026:crossed:2026-11-03']);
    expect(keys(vat({ level: 'crossed', crossedBeforeRecords: true }))).toEqual([
      'vat:b1:2026:crossed:before',
    ]);
    expect(keys(vat({ level: 'none' }))).toEqual([]);
  });

  it('says when the registration is due, and when that has passed', () => {
    const crossed = vat({
      level: 'crossed',
      crossedDate: '2026-11-03',
      deadlineDate: '2026-11-10',
    });
    expect(say(crossed, 'en', '2026-11-05')).toMatchObject({
      title: 'You passed the VAT threshold on 3 Nov',
      body: 'Registration is due by 10 Nov.',
    });
    expect(say(crossed).body).toBe(
      'The registration deadline was 10 Nov. Contact your accountant now.',
    );
    expect(say(vat({ level: 'crossed', crossedBeforeRecords: true })).body).toBe(
      'Before your records start. Contact your accountant now.',
    );
    expect(
      say(vat({ level: 'maybe-crossed', forecastDate: '2026-06-02', asOf: '2026-03-31' })),
    ).toMatchObject({
      title: 'You may already be over the VAT threshold',
      body: 'Your books run to 31 Mar. Import your latest statement.',
    });
    expect(say(vat({ level: 'forecast', forecastDate: '2026-12-14' }))).toMatchObject({
      title: 'You may pass the VAT threshold on 14 Dec',
      body: 'At this pace. Talk to your accountant about registering.',
    });
  });

  it('writes VAT notices in Bulgarian', () => {
    expect(say(vat({ level: '90', percent: 92 }), 'bg').title).toBe(
      'Използвахте 90% от прага за регистрация по ДДС',
    );
  });

  it('sends nothing for a business not in euro', () => {
    expect(keys(null)).toEqual([]);
  });
});
