import { beforeEach, describe, expect, it } from 'vitest';
import type { AnswerData } from './steps';
import { useAssistantStore, type ChatMessage } from './store';

const store = () => useAssistantStore.getState();
const answer = (id: string) =>
  store().messages.find(
    (m): m is Extract<ChatMessage, { role: 'assistant' }> => m.id === id && m.role === 'assistant',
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
