import type { AssistantAction } from '@montra/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AnswerData } from './steps';
import { useAssistantStore, type AiAnswer, type LocalAnswer } from './store';

const store = () => useAssistantStore.getState();
const answer = (id: string) =>
  store().messages.find(
    (m): m is LocalAnswer => m.id === id && m.role === 'assistant' && m.kind === 'local',
  )!;
const aiAnswer = (id: string) =>
  store().messages.find(
    (m): m is AiAnswer => m.id === id && m.role === 'assistant' && m.kind === 'ai',
  )!;

/** Stands in for the figures an answer was given; only its identity matters here. */
const figures = { cashFlow: undefined, budgets: undefined } satisfies AnswerData;

beforeEach(() => useAssistantStore.setState({ open: false, businessId: null, messages: [] }));

describe('the Ask Montra conversation', () => {
  it('keeps one conversation per business, and starts over on another', () => {
    store().ask('biz-1', 'When will cash be tightest?', 'lowest');
    store().ask('biz-1', 'What’s due?', 'due');
    expect(store().messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant']);

    store().ask('biz-2', 'How did last month go?', 'month');
    expect(store().businessId).toBe('biz-2');
    expect(store().messages).toHaveLength(2);
    expect(store().messages[0]).toMatchObject({ role: 'user', text: 'How did last month go?' });
  });

  it('keeps the figures an answer was given, and only once it is done', () => {
    const done = store().ask('biz-1', 'What’s due?', 'due');
    store().settle(done, 'done', figures);
    expect(answer(done)).toMatchObject({ state: 'done', data: figures, fresh: true });

    const failed = store().ask('biz-1', 'Am I on budget?', 'budget');
    store().settle(failed, 'failed', figures);
    expect(answer(failed)).toMatchObject({ state: 'failed', data: undefined });
  });

  it('lets a stopped answer stay stopped when the thinking would have finished', () => {
    const id = store().ask('biz-1', 'When will cash be tightest?', 'lowest');
    store().settle(id, 'stopped');
    store().settle(id, 'done', figures);
    expect(answer(id)).toMatchObject({ state: 'stopped', data: undefined });
  });

  it('marks an answer read, and starts a new conversation on reset', () => {
    const id = store().ask('biz-1', 'What’s due?', 'due');
    store().settle(id, 'done', figures);
    store().markRead(id);
    expect(answer(id).fresh).toBe(false);

    store().reset();
    expect(store().messages).toEqual([]);
  });
});

describe('an answer from the language model', () => {
  const budget: AssistantAction = {
    kind: 'set_budgets',
    changes: [{ category: 'Rent', limitCents: 100_00 }],
  };

  it('fills in as its events arrive, then keeps what it wrote', () => {
    const id = store().askAi('biz-1', 'Cap rent at 100');
    expect(aiAnswer(id)).toMatchObject({ state: 'thinking', step: 'reading', text: '' });

    store().receive(id, { type: 'step', step: 'proposing' });
    store().receive(id, { type: 'action', id: 'call_1', action: budget });
    store().receive(id, { type: 'text', delta: 'Ready ' });
    store().receive(id, { type: 'text', delta: 'to apply. ' });
    expect(aiAnswer(id)).toMatchObject({
      state: 'writing',
      step: 'proposing',
      text: 'Ready to apply. ',
    });

    store().endAi(id, 'done');
    expect(aiAnswer(id)).toMatchObject({
      state: 'done',
      text: 'Ready to apply.',
      proposals: [{ id: 'call_1', action: budget, status: 'pending' }],
    });
  });

  it('ignores what arrives after the reader stopped it', () => {
    const id = store().askAi('biz-1', 'Tell me everything');
    store().receive(id, { type: 'text', delta: 'Well' });
    store().endAi(id, 'stopped');
    store().receive(id, { type: 'text', delta: ', and more' });
    store().endAi(id, 'done');
    expect(aiAnswer(id)).toMatchObject({ state: 'stopped', text: 'Well' });
  });

  it('records what the reader did with each proposed change', () => {
    const id = store().askAi('biz-1', 'Cap rent at 100');
    store().receive(id, { type: 'action', id: 'call_1', action: budget });
    store().endAi(id, 'done');

    store().setProposal(id, 'call_1', 'failed', {
      error: 'Only the business owner can make changes.',
    });
    expect(aiAnswer(id).proposals[0]).toMatchObject({
      status: 'failed',
      error: 'Only the business owner can make changes.',
    });
    store().setProposal(id, 'call_1', 'applied');
    expect(aiAnswer(id).proposals[0]).toMatchObject({ status: 'applied', error: undefined });
  });

  it('gives way to a built-in reply when the model cannot answer', () => {
    const id = store().askAi('biz-1', 'What’s due next month?');
    store().standIn(id, 'due');
    expect(answer(id)).toMatchObject({
      kind: 'local',
      intent: 'due',
      state: 'thinking',
      standIn: true,
    });
  });
});
