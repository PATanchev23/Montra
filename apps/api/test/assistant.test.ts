import {
  assistantEventSchema,
  assistantStatusSchema,
  authResponseSchema,
  isoAddDays,
  todayIn,
  type AssistantEvent,
} from '@montra/shared';
import { APIError } from 'openai';
import { afterEach, describe, expect, it } from 'vitest';
import type { App } from '../src/app';
import type {
  AssistantModel,
  ModelRequest,
  ResponseStreamEvent,
} from '../src/modules/assistant/model';
import { fixtures, useTestDb } from './db';
import { createTestApp } from './helpers';

const PASSWORD = 'correct horse battery';

/*
 * Ask Montra end to end, with the language model replaced by a script: what
 * the model is given (the business's own figures, the right tools for the
 * reader's role), what its tools return, and that a proposed change reaches
 * the reader without the API making it.
 */

// ── A scripted model ──

type Call = { name: string; args: Record<string, unknown> };
/** One model call: words to write, and/or tools to call. */
type Round = { text?: string; calls?: Call[] } | { fail: unknown };

function scripted(rounds: Round[]) {
  const requests: ModelRequest[] = [];
  const model: AssistantModel = async (request) => {
    // A copy: the loop keeps adding to the same input array.
    requests.push({ ...request, input: [...request.input] });
    const round = rounds[requests.length - 1] ?? { text: 'Done.' };
    if ('fail' in round) throw round.fail;
    const n = requests.length;
    const calls = (round.calls ?? []).map((call, i) => ({
      type: 'function_call' as const,
      id: `fc_${n}_${i}`,
      call_id: `call_${n}_${i}`,
      name: call.name,
      arguments: JSON.stringify(call.args),
      status: 'completed' as const,
    }));
    const events = [
      ...calls.map((item, i) => ({
        type: 'response.output_item.added',
        output_index: i,
        item: { ...item, arguments: '' },
      })),
      ...(round.text ?? '')
        .split(/(?<= )/)
        .filter(Boolean)
        .map((delta) => ({
          type: 'response.output_text.delta',
          delta,
        })),
      {
        type: 'response.completed',
        response: {
          status: 'completed',
          output: [
            ...calls,
            ...(round.text
              ? [
                  {
                    type: 'message',
                    id: `msg_${n}`,
                    role: 'assistant',
                    status: 'completed',
                    content: [{ type: 'output_text', text: round.text, annotations: [] }],
                  },
                ]
              : []),
          ],
          usage: { input_tokens: 100, output_tokens: 20 },
        },
      },
    ] as unknown as ResponseStreamEvent[];
    return (async function* () {
      yield* events;
    })();
  };
  return { model, requests };
}

/** The function_call_output the model was sent for a call, parsed. */
function outputOf(request: ModelRequest, callId: string): unknown {
  const item = request.input.find(
    (i) => 'type' in i && i.type === 'function_call_output' && i.call_id === callId,
  ) as { output: string } | undefined;
  return item ? JSON.parse(item.output) : undefined;
}

describe('assistant API', () => {
  const db = useTestDb();
  let counter = 0;
  const today = todayIn('Europe/Sofia');

  let business: { id: string };
  let owner: { token: string };
  let viewer: { token: string };
  let outsider: { token: string };

  async function signUp(app: App) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { name: 'User', email: `ask${++counter}@example.com`, password: PASSWORD },
    });
    const body = authResponseSchema.parse(res.json());
    return { userId: body.user.id, token: body.accessToken };
  }

  /** An app whose model follows `rounds`, with an owner, a viewer and an outsider signed up. */
  async function setUp(rounds: Round[] | null = []) {
    const script = rounds ? scripted(rounds) : null;
    const app = await createTestApp(
      { AUTH_RATE_LIMIT_MAX: '1000' },
      { assistantModel: script?.model ?? null },
    );
    business = await db.business.create({ data: fixtures.business({ name: 'Corner Shop' }) });
    const other = await db.business.create({ data: fixtures.business({ name: 'Other' }) });
    const [o, v, x] = [await signUp(app), await signUp(app), await signUp(app)];
    [owner, viewer, outsider] = [o, v, x];
    await db.membership.createMany({
      data: [
        { userId: o.userId, businessId: business.id, role: 'OWNER' },
        { userId: v.userId, businessId: business.id, role: 'VIEWER' },
        { userId: x.userId, businessId: other.id, role: 'OWNER' },
      ],
    });
    await db.transaction.createMany({
      data: [
        {
          businessId: business.id,
          type: 'EXPENSE',
          amountCents: 12_550,
          category: 'Marketing',
          description: 'Search ads',
          date: new Date(`${isoAddDays(today, -3)}T00:00:00.000Z`),
        },
        {
          businessId: business.id,
          type: 'INCOME',
          amountCents: 90_000,
          category: 'Sales',
          description: 'Invoice 7',
          date: new Date(`${isoAddDays(today, -1)}T00:00:00.000Z`),
        },
      ],
    });
    opened.push(app);
    return { app, requests: script?.requests ?? [] };
  }

  // Each test's app closed after it, so the database's connections are not all held at once.
  const opened: App[] = [];
  afterEach(async () => {
    await Promise.all(opened.splice(0).map((app) => app.close()));
  });

  async function ask(
    app: App,
    token: string,
    question: string,
    history: object[] = [],
    extra: object = {},
  ) {
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/businesses/${business.id}/assistant/chat`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        messages: [...history, { role: 'user', text: question }],
        language: 'en',
        ...extra,
      },
    });
    const events: AssistantEvent[] =
      res.statusCode === 200
        ? res.body
            .trim()
            .split('\n')
            .map((line) => assistantEventSchema.parse(JSON.parse(line)))
        : [];
    const text = events
      .filter((e) => e.type === 'text')
      .map((e) => e.delta)
      .join('');
    const actions = events.filter((e) => e.type === 'action');
    return { res, events, text, actions };
  }

  it('tells an owner the model is on and changes can be offered, and a viewer only the first', async () => {
    const { app } = await setUp();
    const status = async (token: string) => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/businesses/${business.id}/assistant`,
        headers: { authorization: `Bearer ${token}` },
      });
      return {
        code: res.statusCode,
        body: res.statusCode === 200 ? assistantStatusSchema.parse(res.json()) : null,
      };
    };
    expect((await status(owner.token)).body).toEqual({ enabled: true, canAct: true });
    expect((await status(viewer.token)).body).toEqual({ enabled: true, canAct: false });
    expect((await status(outsider.token)).code).toBe(404);
  });

  it('is switched off without a model, so the web app answers on its own', async () => {
    const { app } = await setUp(null);
    const status = await app.inject({
      method: 'GET',
      url: `/api/v1/businesses/${business.id}/assistant`,
      headers: { authorization: `Bearer ${owner.token}` },
    });
    expect(status.json()).toEqual({ enabled: false, canAct: true });

    const { res } = await ask(app, owner.token, 'How am I doing?');
    expect(res.statusCode).toBe(503);
    expect(res.json().error.code).toBe('ASSISTANT_DISABLED');
  });

  it('streams an answer from the business’s own figures, offering an owner the change tools', async () => {
    const { app, requests } = await setUp([{ text: 'Sales are up this week.' }]);

    const { res, events, text } = await ask(app, owner.token, 'How are sales?', [
      { role: 'user', text: 'Hi' },
      { role: 'assistant', text: 'Hello! Ask me about your cash.' },
    ]);

    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/x-ndjson');
    expect(text).toBe('Sales are up this week.');
    expect(events.at(-1)).toEqual({ type: 'done' });

    const [request] = requests;
    // The figures, in currency units, inside the data block; the conversation as turns.
    expect(request!.instructions).toContain('Corner Shop');
    expect(request!.instructions).toContain('"description":"Search ads"');
    expect(request!.instructions).toContain('"amount":125.5');
    // Amounts and dates written as the app writes them, not €-750 or 2026-11-01.
    expect(request!.instructions).toContain('€1,250.50');
    expect(request!.instructions).toContain('−€750.00');
    expect(request!.instructions).toContain('"1 Nov 2026"');
    expect(request!.input).toEqual([
      { role: 'user', content: 'Hi' },
      { role: 'assistant', content: 'Hello! Ask me about your cash.' },
      { role: 'user', content: 'How are sales?' },
    ]);
    const tools = request!.tools.map((t) => t.name);
    expect(tools).toContain('search_transactions');
    expect(tools).toContain('propose_budget_changes');
  });

  it('passes the app’s notes on an earlier answer as a note, not as the model’s own words', async () => {
    const { app, requests } = await setUp([{ text: 'Rent is the largest.' }]);

    await ask(app, owner.token, 'And by category?', [
      { role: 'user', text: 'Show my balance' },
      {
        role: 'assistant',
        text: 'The chart below shows it.\n[Chart shown: Balance forecast]\n[Change dismissed: remove the Rent budget]',
      },
    ]);

    expect(requests[0]!.input).toEqual([
      { role: 'user', content: 'Show my balance' },
      { role: 'assistant', content: 'The chart below shows it.' },
      {
        role: 'user',
        content:
          'Montra app note on the answer above (not written by the reader):\n[Chart shown: Balance forecast]\n[Change dismissed: remove the Rent budget]',
      },
      { role: 'user', content: 'And by category?' },
    ]);
  });

  it('gives a viewer the reading tools only, and refuses a change even if one is attempted', async () => {
    const { app, requests } = await setUp([
      { calls: [{ name: 'propose_transaction_delete', args: { transactionId: 'x' } }] },
      { text: 'Only the owner can change that.' },
    ]);

    const { actions } = await ask(app, viewer.token, 'Delete the ads');

    expect(requests[0]!.tools.map((t) => t.name)).not.toContain('propose_budget_changes');
    expect(requests[0]!.instructions).toContain('only the owner can make it');
    expect(actions).toEqual([]);
    expect(outputOf(requests[1]!, 'call_1_0')).toEqual({
      error: 'You can view this business but not change it.',
    });
  });

  it('offers an owner changes in the phone app, except saving a scenario', async () => {
    const { app, requests } = await setUp([
      {
        calls: [
          {
            name: 'propose_scenario',
            args: { name: 'Hire', rule: { kind: 'monthlyCost', amountCents: 100_000 } },
          },
        ],
      },
      { text: 'Scenarios are saved on the web.' },
    ]);

    const { actions, text } = await ask(app, owner.token, 'Plan a hire', [], {
      client: 'phone',
    });

    const tools = requests[0]!.tools.map((t) => t.name);
    expect(tools).toContain('propose_budget_changes');
    expect(tools).toContain('propose_transaction_delete');
    expect(tools).not.toContain('propose_scenario');
    expect(requests[0]!.instructions).toContain('on a phone: keep answers short');
    expect(actions).toEqual([]);
    expect(outputOf(requests[1]!, 'call_1_0')).toEqual({
      error: 'Scenarios are saved in Montra on the web.',
    });
    expect(text).toBe('Scenarios are saved on the web.');
  });

  it('still gives a viewer on the phone the reading tools only', async () => {
    const { app, requests } = await setUp([{ text: 'Only the owner can change that.' }]);
    await ask(app, viewer.token, 'Delete the ads', [], { client: 'phone' });
    expect(requests[0]!.tools.map((t) => t.name)).not.toContain('propose_budget_changes');
  });

  it('looks transactions up for the model, then answers', async () => {
    const { app, requests } = await setUp([
      {
        calls: [
          {
            name: 'search_transactions',
            args: {
              query: 'ads',
              type: null,
              category: null,
              from: null,
              to: null,
              sort: null,
              limit: null,
            },
          },
        ],
      },
      { text: 'You spent €125.50 on search ads.' },
    ]);

    const { events, text } = await ask(app, owner.token, 'What did ads cost?');

    expect(events).toContainEqual({ type: 'step', step: 'searching' });
    expect(text).toBe('You spent €125.50 on search ads.');
    expect(outputOf(requests[1]!, 'call_1_0')).toMatchObject({
      total: 1,
      items: [
        {
          description: 'Search ads',
          amount: 125.5,
          type: 'EXPENSE',
          category: 'Marketing',
          transfer: false,
        },
      ],
    });
  });

  it('adds up each quarter of the year report, so the model never has to', async () => {
    const { app, requests } = await setUp([
      { calls: [{ name: 'get_year_report', args: { year: null } }] },
      { text: 'Here is your year.' },
    ]);

    await ask(app, owner.token, 'How is my year going?');

    type Quarter = { quarter: string; revenue: number; expenses: number; net: number };
    const report = outputOf(requests[1]!, 'call_1_0') as {
      revenue: number;
      expenses: number;
      quarters: Quarter[];
    };
    expect(report.quarters.map((q) => q.quarter)).toEqual(['Q1', 'Q2', 'Q3', 'Q4']);
    const sum = (key: 'revenue' | 'expenses') =>
      report.quarters.reduce((total, q) => total + q[key], 0);
    expect(sum('revenue')).toBe(report.revenue);
    expect(sum('expenses')).toBe(report.expenses);
    for (const q of report.quarters) expect(q.net).toBeCloseTo(q.revenue - q.expenses, 2);
  });

  it('proposes a budget to the reader without setting it', async () => {
    const { app, requests } = await setUp([
      {
        calls: [
          {
            name: 'propose_budget_changes',
            args: { changes: [{ category: 'Marketing', monthlyLimit: 300 }] },
          },
        ],
      },
      { text: 'I’ve prepared a €300 Marketing budget for you to apply.' },
    ]);

    const { actions, text } = await ask(app, owner.token, 'Cap marketing at 300 a month');

    expect(actions).toEqual([
      {
        type: 'action',
        id: 'call_1_0',
        action: { kind: 'set_budgets', changes: [{ category: 'Marketing', limitCents: 30_000 }] },
      },
    ]);
    expect(text).toContain('prepared');
    expect(outputOf(requests[1]!, 'call_1_0')).toMatchObject({
      status: expect.stringContaining('Nothing has changed yet'),
    });
    // Nothing was saved: the reader applies it from the web app.
    expect(await db.budget.count({ where: { businessId: business.id } })).toBe(0);
  });

  it('hands a proposal the model got wrong back to it to correct', async () => {
    const { app, requests } = await setUp([
      {
        calls: [
          {
            name: 'propose_new_transaction',
            args: {
              type: 'EXPENSE',
              amount: 40,
              description: 'Paper',
              category: 'Office',
              date: 'next friday',
            },
          },
        ],
      },
      {
        calls: [
          {
            name: 'propose_new_transaction',
            args: {
              type: 'EXPENSE',
              amount: 40,
              description: 'Paper',
              category: 'Office',
              date: today,
            },
          },
        ],
      },
      { text: 'Ready to add.' },
    ]);

    const { actions } = await ask(app, owner.token, 'Add €40 of paper');

    expect(outputOf(requests[1]!, 'call_1_0')).toEqual({
      error: expect.stringContaining('transaction.date'),
    });
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({
      action: {
        kind: 'add_transaction',
        transaction: { type: 'EXPENSE', amountCents: 4000, description: 'Paper', date: today },
      },
    });
    expect(await db.transaction.count({ where: { businessId: business.id } })).toBe(2);
  });

  it('keeps a receipt from the conversation with a proposed transaction', async () => {
    const proposal = (receiptId: string | null) => ({
      name: 'propose_new_transaction',
      args: {
        type: 'EXPENSE',
        amount: 42.6,
        description: 'Office Depot',
        category: 'Supplies',
        date: today,
        receiptId,
      },
    });
    const { app } = await setUp([
      { calls: [proposal('rcpt_from_chat'), proposal(null)] },
      { text: 'Ready to add.' },
    ]);

    const { actions } = await ask(app, owner.token, 'The receipt is from Office Depot, add it');

    expect(actions.map((a) => a.action)).toEqual([
      {
        kind: 'add_transaction',
        transaction: {
          type: 'EXPENSE',
          amountCents: 4260,
          description: 'Office Depot',
          category: 'Supplies',
          date: today,
        },
        receiptId: 'rcpt_from_chat',
      },
      {
        kind: 'add_transaction',
        transaction: {
          type: 'EXPENSE',
          amountCents: 4260,
          description: 'Office Depot',
          category: 'Supplies',
          date: today,
        },
      },
    ]);
  });

  it('shows which transaction a deletion is about, and refuses one from another business', async () => {
    // The script is read as the model is called, so later rounds can use ids made after setUp.
    const rounds: Round[] = [];
    const { app, requests } = await setUp(rounds);
    const elsewhere = await db.transaction.create({
      data: {
        businessId: (await db.business.findFirstOrThrow({ where: { name: 'Other' } })).id,
        type: 'EXPENSE',
        amountCents: 999,
        category: 'Secret',
        description: 'Another business’s payment',
        date: new Date(`${today}T00:00:00.000Z`),
      },
    });
    const target = await db.transaction.findFirstOrThrow({
      where: { businessId: business.id, description: 'Search ads' },
    });

    rounds.push(
      { calls: [{ name: 'propose_transaction_delete', args: { transactionId: elsewhere.id } }] },
      { text: 'Which one?' },
    );
    const refused = await ask(app, owner.token, 'Delete it');
    expect(refused.actions).toEqual([]);
    expect(outputOf(requests[1]!, 'call_1_0')).toEqual({
      error: expect.stringContaining('No transaction with that id'),
    });

    rounds.push(
      { calls: [{ name: 'propose_transaction_delete', args: { transactionId: target.id } }] },
      { text: 'Ready.' },
    );
    const { actions } = await ask(app, owner.token, 'Delete the search ads');
    expect(actions[0]).toMatchObject({
      action: {
        kind: 'delete_transaction',
        target: { description: 'Search ads', amountCents: 12_550, category: 'Marketing' },
      },
    });
    expect(await db.transaction.count({ where: { id: target.id } })).toBe(1);
  });

  it('turns the provider’s failures into a message the reader can act on', async () => {
    const quota = APIError.generate(
      429,
      { error: { code: 'insufficient_quota', message: 'You exceeded your current quota' } },
      undefined,
      new Headers(),
    );
    const { app } = await setUp([{ fail: quota }]);

    const { res, events } = await ask(app, owner.token, 'Anything?');

    expect(res.statusCode).toBe(200);
    expect(events.at(-1)).toEqual({
      type: 'error',
      code: 'ASSISTANT_BUSY',
      message: 'Ask Montra has reached its spending limit for now.',
    });
  });

  it('refuses a conversation that does not end with a question, and outsiders', async () => {
    const { app } = await setUp();
    const notAQuestion = await app.inject({
      method: 'POST',
      url: `/api/v1/businesses/${business.id}/assistant/chat`,
      headers: { authorization: `Bearer ${owner.token}` },
      payload: { messages: [{ role: 'assistant', text: 'Hi' }], language: 'en' },
    });
    expect(notAQuestion.statusCode).toBe(400);

    const { res } = await ask(app, outsider.token, 'How is Corner Shop doing?');
    expect(res.statusCode).toBe(404);
  });

  it('counts a what-if payment dated today, and tells the model the difference it makes', async () => {
    const scenario = (date: string | null) => ({
      name: 'run_scenario',
      args: {
        incomeChangePct: null,
        expenseChangePct: null,
        category: null,
        categoryChangePct: null,
        monthlyCost: null,
        oneOffType: 'EXPENSE',
        oneOffAmount: 2000,
        oneOffDate: date,
      },
    });
    const { app, requests } = await setUp([
      { calls: [scenario(today), scenario(null)] },
      { text: 'It lowers your balance.' },
    ]);

    await ask(app, owner.token, 'How will a 2000 expense affect the future?');

    // Today and no date alike are counted from tomorrow, never dropped.
    for (const id of ['call_1_0', 'call_1_1']) {
      expect(outputOf(requests[1]!, id)).toMatchObject({
        difference: { in90Days: -2000, lowest: expect.any(Number) },
        note: expect.stringContaining(isoAddDays(today, 1)),
      });
    }
  });

  it('refuses a what-if payment after the forecast, so the model says so', async () => {
    const { app, requests } = await setUp([
      {
        calls: [
          {
            name: 'run_scenario',
            args: {
              incomeChangePct: null,
              expenseChangePct: null,
              category: null,
              categoryChangePct: null,
              monthlyCost: null,
              oneOffType: 'EXPENSE',
              oneOffAmount: 2000,
              oneOffDate: isoAddDays(today, 200),
            },
          },
        ],
      },
      { text: 'That is after the forecast.' },
    ]);

    await ask(app, owner.token, 'What if I pay 2000 in seven months?');

    expect(outputOf(requests[1]!, 'call_1_0')).toMatchObject({
      error: expect.stringContaining('90 days'),
    });
  });

  describe('charts', () => {
    /** show_chart's arguments as strict mode sends them: every field, null when unused. */
    const chart = (args: Record<string, unknown>) => ({
      name: 'show_chart',
      args: {
        kind: 'balance_forecast',
        title: 'Your balance',
        months: null,
        type: null,
        from: null,
        to: null,
        month: null,
        incomeChangePct: null,
        expenseChangePct: null,
        category: null,
        categoryChangePct: null,
        monthlyCost: null,
        oneOffType: null,
        oneOffAmount: null,
        oneOffDate: null,
        ...args,
      },
    });
    const chartsOf = (events: AssistantEvent[]) =>
      events.flatMap((e) => (e.type === 'chart' ? [e.chart] : []));

    it('draws the balance forecast from the ledger, and tells the model what it shows', async () => {
      const { app, requests } = await setUp([
        { calls: [chart({ title: 'Next three months' })] },
        { text: 'Here it is.' },
      ]);

      const { events } = await ask(app, owner.token, 'Show my balance forecast');

      expect(events).toContainEqual({ type: 'step', step: 'charting' });
      const [drawn] = chartsOf(events);
      expect(drawn).toMatchObject({
        kind: 'balance',
        title: 'Next three months',
        scenario: null,
        thresholdCents: null,
      });
      if (drawn?.kind !== 'balance') throw new Error('expected a balance chart');
      // Recent weeks, then the forecast.
      expect(drawn.points.some((p) => !p.projected)).toBe(true);
      expect(drawn.points.some((p) => p.projected)).toBe(true);
      expect(outputOf(requests[1]!, 'call_1_0')).toMatchObject({
        shows: 'balance forecast',
        today: expect.any(Number),
        in90Days: expect.any(Number),
      });
    });

    it('draws a what-if against the current plan over the same dates', async () => {
      const { app } = await setUp([
        { calls: [chart({ title: 'With a new hire', monthlyCost: 2000 })] },
        { text: 'The chart compares both.' },
      ]);

      const { events } = await ask(app, owner.token, 'What if I hire someone for 2000 a month?');

      const [drawn] = chartsOf(events);
      if (drawn?.kind !== 'balance') throw new Error('expected a balance chart');
      expect(drawn.scenario).not.toBeNull();
      expect(drawn.scenario!.map((p) => p.date)).toEqual(drawn.points.map((p) => p.date));
      // The hire costs money, so the what-if ends lower.
      expect(drawn.scenario!.at(-1)!.cents).toBeLessThan(drawn.points.at(-1)!.cents);
    });

    it('holds one payment against the balance today in a ring', async () => {
      const { app, requests } = await setUp([
        {
          calls: [
            chart({
              kind: 'payment_impact',
              title: 'A 2000 payment',
              oneOffType: 'EXPENSE',
              oneOffAmount: 2000,
            }),
          ],
        },
        { text: 'It takes a share of today’s balance.' },
      ]);

      const { events } = await ask(
        app,
        owner.token,
        'How does paying 2000 affect my balance today?',
      );

      const [drawn] = chartsOf(events);
      if (drawn?.kind !== 'impact') throw new Error('expected an impact chart');
      expect(drawn).toMatchObject({ type: 'EXPENSE', amountCents: 200_000, monthly: false });
      expect(drawn.afterCents).toBe(drawn.balanceCents - 200_000);
      expect(drawn.lowestCents).toBeLessThan(drawn.baselineLowestCents);
      expect(outputOf(requests[1]!, 'call_1_0')).toMatchObject({
        payment: 2000,
        difference: { in90Days: -2000 },
      });
    });

    it('breaks spending down by category, merging spellings and summing the rest as other', async () => {
      const { app } = await setUp([
        { calls: [chart({ kind: 'spending_by_category', title: 'Where it went' })] },
        { text: 'Mostly marketing.' },
      ]);
      const day = new Date(`${isoAddDays(today, -2)}T00:00:00.000Z`);
      await db.transaction.createMany({
        data: [
          // "marketing" joins "Marketing"; seven more categories push two into "other".
          {
            businessId: business.id,
            type: 'EXPENSE',
            amountCents: 10_000,
            category: 'marketing',
            description: 'Flyers',
            date: day,
          },
          ...['Rent', 'Wages', 'Stock', 'Fees', 'Tools', 'Travel', 'Snacks'].map((category, i) => ({
            businessId: business.id,
            type: 'EXPENSE' as const,
            amountCents: 9_000 - i * 1_000,
            category,
            description: category,
            date: day,
          })),
          // Too old for the default 30 days.
          {
            businessId: business.id,
            type: 'EXPENSE',
            amountCents: 99_900,
            category: 'Rent',
            description: 'Old rent',
            date: new Date(`${isoAddDays(today, -60)}T00:00:00.000Z`),
          },
        ],
      });

      const { events } = await ask(app, owner.token, 'Where did my money go?');

      const [drawn] = chartsOf(events);
      expect(drawn).toMatchObject({
        kind: 'categories',
        type: 'EXPENSE',
        from: isoAddDays(today, -29),
        to: today,
        items: [
          { category: 'Marketing', cents: 22_550 },
          { category: 'Rent', cents: 9_000 },
          { category: 'Wages', cents: 8_000 },
          { category: 'Stock', cents: 7_000 },
          { category: 'Fees', cents: 6_000 },
          { category: 'Tools', cents: 5_000 },
        ],
        otherCents: 4_000 + 3_000,
      });
    });

    it('draws money in and out by month with the forecast after it', async () => {
      const { app } = await setUp([
        { calls: [chart({ kind: 'money_in_out', title: 'By month', months: 3 })] },
        { text: 'Steady.' },
      ]);

      const { events } = await ask(app, owner.token, 'Show money in and out');

      const [drawn] = chartsOf(events);
      if (drawn?.kind !== 'flow') throw new Error('expected a flow chart');
      expect(drawn.months.filter((m) => !m.projected)).toHaveLength(3);
      expect(drawn.months.filter((m) => m.projected).length).toBeGreaterThan(0);
      expect(drawn.months.at(-1)!.projected).toBe(true);
    });

    it('draws budgets when there are some, and tells the model when there are none', async () => {
      const rounds: Round[] = [
        { calls: [chart({ kind: 'budgets', title: 'This month' })] },
        { text: 'No budgets yet.' },
      ];
      const { app, requests } = await setUp(rounds);
      const none = await ask(app, owner.token, 'Chart my budgets');
      expect(chartsOf(none.events)).toEqual([]);
      expect(outputOf(requests[1]!, 'call_1_0')).toEqual({
        error: expect.stringContaining('no budgets'),
      });

      await db.budget.create({
        data: {
          businessId: business.id,
          category: 'Marketing',
          categoryKey: 'marketing',
          limitCents: 10_000,
        },
      });
      // Spent this month: today's, and the search ads three days ago when that is still this month.
      await db.transaction.create({
        data: {
          businessId: business.id,
          type: 'EXPENSE',
          amountCents: 2_000,
          category: 'Marketing',
          description: 'Flyers',
          date: new Date(`${today}T00:00:00.000Z`),
        },
      });
      const adsDay = isoAddDays(today, -3);
      const spent = 2_000 + (adsDay.slice(0, 7) === today.slice(0, 7) ? 12_550 : 0);
      rounds.push({ calls: [chart({ kind: 'budgets', title: 'This month' })] }, { text: 'Over.' });
      const some = await ask(app, owner.token, 'Chart my budgets');
      expect(chartsOf(some.events)).toEqual([
        {
          kind: 'budgets',
          title: 'This month',
          month: today.slice(0, 7),
          isCurrent: true,
          lines: [
            {
              category: 'Marketing',
              spentCents: spent,
              limitCents: 10_000,
              paceCents: expect.any(Number),
            },
          ],
        },
      ]);
    });

    it('lets a viewer see charts, and draws at most three in one answer', async () => {
      const { app, requests } = await setUp([
        {
          calls: [1, 2, 3, 4].map((n) => chart({ title: `Chart ${n}` })),
        },
        { text: 'Here they are.' },
      ]);

      const { events } = await ask(app, viewer.token, 'Show me everything');

      expect(requests[0]!.tools.map((t) => t.name)).toContain('show_chart');
      expect(chartsOf(events).map((c) => c.title)).toEqual(['Chart 1', 'Chart 2', 'Chart 3']);
      expect(outputOf(requests[1]!, 'call_1_3')).toEqual({
        error: 'At most 3 charts per answer.',
      });
    });
  });
});
