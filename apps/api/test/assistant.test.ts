import {
  assistantEventSchema,
  assistantStatusSchema,
  authResponseSchema,
  isoAddDays,
  todayIn,
  type AssistantEvent,
} from '@montra/shared';
import { APIError } from 'openai';
import { afterAll, describe, expect, it } from 'vitest';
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

  const opened: App[] = [];
  afterAll(async () => {
    await Promise.all(opened.map((app) => app.close()));
  });

  async function ask(app: App, token: string, question: string, history: object[] = []) {
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/businesses/${business.id}/assistant/chat`,
      headers: { authorization: `Bearer ${token}` },
      payload: { messages: [...history, { role: 'user', text: question }], language: 'en' },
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
    expect(request!.input).toEqual([
      { role: 'user', content: 'Hi' },
      { role: 'assistant', content: 'Hello! Ask me about your cash.' },
      { role: 'user', content: 'How are sales?' },
    ]);
    const tools = request!.tools.map((t) => t.name);
    expect(tools).toContain('search_transactions');
    expect(tools).toContain('propose_budget_changes');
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
      error: 'Only the business owner can make changes.',
    });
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
      items: [{ description: 'Search ads', amount: 125.5, type: 'EXPENSE', category: 'Marketing' }],
    });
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
});
