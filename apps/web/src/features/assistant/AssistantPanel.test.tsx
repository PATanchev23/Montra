import type { AssistantChatRequest } from '@montra/shared';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetSessionForTests } from '../../api/session';
import { TopBar } from '../../app/TopBar';
import { useUiStore } from '../../stores/ui';
import { apiError } from '../../test/authApi';
import { ledgerServer, transaction } from '../../test/ledgerApi';
import { polyfillRadix, renderTransactions } from '../../test/renderTransactions';
import { useAssistantStore } from './store';

/*
 * The panel's own behaviour, whatever writes the answers: what it does when
 * the figures cannot be loaded, stopping, and keeping the conversation.
 * Opened on the account page stand-in, so nothing else on the page reads
 * the cash flow or the budgets.
 */

const topBar = <TopBar onOpenNavigation={() => {}} />;
const FAILED = 'I couldn’t reach your figures just now.';

/** Rent every month and a sale every week, so there is a month to read and payments due. */
const shop = () => [
  ...['2026-08-01', '2026-09-01', '2026-10-01', '2026-11-01'].map((date, i) =>
    transaction({
      id: `rent-${i}`,
      type: 'EXPENSE',
      amountCents: 120_000,
      description: 'Shop rent',
      category: 'Rent',
      date,
    }),
  ),
  ...Array.from({ length: 12 }, (_, i) =>
    transaction({
      id: `sale-${i}`,
      type: 'INCOME',
      amountCents: 80_000,
      description: `Order ${i}`,
      category: 'Sales',
      date: new Date(Date.UTC(2026, 10, 9 - 7 * i)).toISOString().slice(0, 10),
    }),
  ),
];

// Reduced motion: the thinking steps pass quickly and answers render whole.
const matchMedia = window.matchMedia;
beforeAll(() => {
  polyfillRadix();
  // jsdom does not scroll elements; the panel follows the conversation with scrollTo.
  Element.prototype.scrollTo ??= () => {};
  window.matchMedia = (query: string) => ({
    ...matchMedia(query),
    matches: query.includes('prefers-reduced-motion'),
  });
});
afterAll(() => {
  window.matchMedia = matchMedia;
});
beforeEach(() => {
  resetSessionForTests();
  useAssistantStore.setState({ open: false, businessId: null, messages: [] });
});
afterEach(resetSessionForTests);

async function openPanel() {
  const u = userEvent.setup();
  await u.click(await screen.findByRole('button', { name: 'MAI' }));
  return { u, panel: await screen.findByRole('dialog', { name: 'MAI' }) };
}

describe('MAI', () => {
  it('offers to try again when the budgets cannot be loaded, instead of thinking forever', async () => {
    const api = ledgerServer({
      transactions: shop(),
      budgets: [{ category: 'Rent', limitCents: 150_000 }],
    });
    api.state.override = (method, url) =>
      method === 'GET' && url.pathname.endsWith('/budgets')
        ? apiError(404, 'NOT_FOUND', 'Budgets not found.')
        : undefined;
    renderTransactions('/settings', topBar);
    const { u, panel } = await openPanel();

    await u.click(within(panel).getByRole('button', { name: 'Am I on budget this month?' }));
    expect(await within(panel).findByText(FAILED, {}, { timeout: 3000 })).toBeInTheDocument();
    // No longer busy: the composer can send again.
    expect(within(panel).getByRole('button', { name: 'Send' })).toBeInTheDocument();

    api.state.override = null;
    await u.click(within(panel).getByRole('button', { name: 'Try again' }));
    expect(
      await within(panel).findByRole('link', { name: 'Open Budgets' }, { timeout: 3000 }),
    ).toBeInTheDocument();
    // The earlier answer stays as it was; only the new one succeeded.
    expect(within(panel).getAllByText(FAILED)).toHaveLength(1);
  });

  it('says it cannot reach the figures when the cash flow fails', async () => {
    const api = ledgerServer({ transactions: shop() });
    api.state.override = (method, url) =>
      method === 'GET' && url.pathname.endsWith('/cash-flow')
        ? apiError(404, 'NOT_FOUND', 'Cash flow not found.')
        : undefined;
    renderTransactions('/settings', topBar);
    const { u, panel } = await openPanel();

    expect(await within(panel).findByText('Can’t reach your figures')).toBeInTheDocument();
    await u.click(within(panel).getByRole('button', { name: 'When will cash be tightest?' }));
    expect(await within(panel).findByText(FAILED, {}, { timeout: 3000 })).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('stops a question while it is still reading the figures', async () => {
    const api = ledgerServer({ transactions: shop() });
    // The cash flow never arrives, so the question waits until it is stopped.
    api.state.override = (method, url) =>
      method === 'GET' && url.pathname.endsWith('/cash-flow')
        ? (new Promise<Response>(() => {}) as unknown as Response)
        : undefined;
    renderTransactions('/settings', topBar);
    const { u, panel } = await openPanel();

    await u.click(within(panel).getByRole('button', { name: 'When will cash be tightest?' }));
    await u.click(await within(panel).findByRole('button', { name: 'Stop answering' }));

    expect(await within(panel).findByText('Stopped.')).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Send' })).toBeDisabled();
    expect(within(panel).getByRole('button', { name: 'New conversation' })).toBeEnabled();
  });

  it('stays on the page while it animates closed, then goes', async () => {
    ledgerServer({ transactions: shop() });
    // The browser's view of the panel's animation: sliding in while open, folding away once closed.
    const computed = window.getComputedStyle;
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
      const style = computed(element, pseudo);
      if (element instanceof HTMLElement && element.getAttribute('role') === 'dialog') {
        return new Proxy(style, {
          get: (target, key) => {
            // Live, as a browser's computed style is: it follows the panel's state.
            if (key === 'animationName') {
              return element.dataset.state === 'closed' ? 'mai-out' : 'slide-in-right';
            }
            if (key === 'display') return 'flex';
            const value: unknown = Reflect.get(target, key);
            return typeof value === 'function' ? value.bind(target) : value;
          },
        });
      }
      return style;
    });
    renderTransactions('/settings', topBar);
    const { u, panel } = await openPanel();

    await u.click(within(panel).getByRole('button', { name: 'Close MAI' }));
    // Still there, closing, until its animation ends.
    expect(panel).toBeInTheDocument();
    expect(panel).toHaveAttribute('data-state', 'closed');
    // jsdom's events carry no animation name, which Radix checks against the panel's.
    const ended = new Event('animationend', { bubbles: true });
    Object.defineProperty(ended, 'animationName', { value: 'mai-out' });
    fireEvent(panel, ended);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('closes beside the page when the reader touches outside it', async () => {
    ledgerServer({ transactions: shop() });
    // A desktop window: the panel floats beside the page, with no scrim.
    window.matchMedia = (query: string) => ({
      ...matchMedia(query),
      matches: query.includes('prefers-reduced-motion') || query.includes('min-width'),
    });
    try {
      renderTransactions('/settings', topBar);
      const { u, panel } = await openPanel();

      // Inside, it stays open.
      await u.click(within(panel).getByRole('textbox'));
      expect(screen.getByRole('dialog', { name: 'MAI' })).toBeInTheDocument();

      await u.click(document.body);
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    } finally {
      window.matchMedia = (query: string) => ({
        ...matchMedia(query),
        matches: query.includes('prefers-reduced-motion'),
      });
    }
  });

  it('keeps the conversation when the panel closes, and starts over on New conversation', async () => {
    ledgerServer({ transactions: shop() });
    renderTransactions('/settings', topBar);
    const { u, panel } = await openPanel();
    const question = /What’s due in the next 30 days\?/;

    await u.click(within(panel).getByRole('button', { name: question }));
    const newConversation = within(panel).getByRole('button', { name: 'New conversation' });
    await waitFor(() => expect(newConversation).toBeEnabled(), { timeout: 3000 });

    await u.click(within(panel).getByRole('button', { name: 'Close MAI' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    const reopened = (await openPanel()).panel;
    expect(within(within(reopened).getByRole('log')).getByText(question)).toBeInTheDocument();

    await u.click(within(reopened).getByRole('button', { name: 'New conversation' }));
    expect(within(reopened).queryByRole('log')).not.toBeInTheDocument();
    expect(within(reopened).getByRole('button', { name: question })).toBeInTheDocument();
  });
});

describe('MAI with the language model', () => {
  afterEach(() => useUiStore.setState({ scenarios: {} }));

  /** Opens the panel once it knows the model is on, and types a question. */
  async function askAi(question: string) {
    const opened = await openPanel();
    const composer = await within(opened.panel).findByPlaceholderText(
      'Ask anything, or ask for a change…',
    );
    await opened.u.type(composer, `${question}{Enter}`);
    return opened;
  }

  /** The bodies the panel sent to the model, in order. */
  const chats = (api: ReturnType<typeof ledgerServer>) =>
    api.bodies('POST', /\/assistant\/chat$/) as AssistantChatRequest[];

  it('sends free text with the conversation and shows the streamed answer', async () => {
    const api = ledgerServer({
      transactions: shop(),
      assistant: {
        answer: () => [
          { type: 'step', step: 'searching' },
          { type: 'text', delta: 'Sales came to **€9,600** over twelve weeks:\n\n' },
          { type: 'text', delta: '- 12 orders\n- €800 each' },
          { type: 'done' },
        ],
      },
    });
    renderTransactions('/settings', topBar);
    const { panel } = await askAi('How are sales going?');

    const log = within(panel).getByRole('log');
    expect(await within(log).findByText('€9,600')).toBeInTheDocument();
    expect(within(log).getByText('12 orders')).toBeInTheDocument();
    expect(within(panel).getByText(/AI answers from your figures/)).toBeInTheDocument();
    expect(chats(api)).toEqual([
      {
        messages: [{ role: 'user', text: 'How are sales going?' }],
        language: 'en',
        page: '/settings',
      },
    ]);
  });

  it('applies a proposed budget on the reader’s word, keeping the budgets already set', async () => {
    const api = ledgerServer({
      transactions: shop(),
      budgets: [{ category: 'Rent', limitCents: 150_000 }],
      assistant: {
        answer: () => [
          {
            type: 'action',
            id: 'call_1',
            action: {
              kind: 'set_budgets',
              changes: [{ category: 'Sales ads', limitCents: 30_000 }],
            },
          },
          { type: 'text', delta: 'I’ve prepared a €300 budget for you to apply.' },
          { type: 'done' },
        ],
      },
    });
    renderTransactions('/settings', topBar);
    const { u, panel } = await askAi('Cap ads at 300 a month');

    const card = await within(panel).findByRole('region', {
      name: 'Proposed change: Change budgets',
    });
    expect(within(card).getByText('Sales ads')).toBeInTheDocument();
    expect(within(card).getByText('No budget')).toBeInTheDocument();
    expect(within(card).getByText('€300.00 a month')).toBeInTheDocument();
    // Nothing changes until the reader applies it.
    expect(api.bodies('PUT', /\/budgets$/)).toEqual([]);

    await u.click(within(card).getByRole('button', { name: 'Apply' }));

    expect(await within(card).findByText('Applied')).toBeInTheDocument();
    expect(api.bodies('PUT', /\/budgets$/)).toEqual([
      {
        limits: [
          { category: 'Rent', limitCents: 150_000 },
          { category: 'Sales ads', limitCents: 30_000 },
        ],
      },
    ]);
    expect(within(card).getByRole('link', { name: 'Open Budgets' })).toHaveAttribute(
      'href',
      '/budgets',
    );
    // Once the budgets are read again, the card still shows what the change replaced.
    const put = api.requests().findIndex((r) => r.startsWith('PUT'));
    await waitFor(() =>
      expect(
        api
          .requests()
          .slice(put)
          .some((r) => /^GET .*\/budgets(\?|$)/.test(r)),
      ).toBe(true),
    );
    await waitFor(() => expect(within(card).getByText('No budget')).toBeInTheDocument());
  });

  it('shows lists that follow a lead-in line, and never the notes the app keeps for the model', async () => {
    ledgerServer({
      transactions: shop(),
      assistant: {
        answer: () => [
          {
            type: 'text',
            delta:
              'By month:\n- August: €2,200\n  - Rent: €2,200\n- September: €2,200\n[Chart shown: Money in and out]',
          },
          { type: 'done' },
        ],
      },
    });
    renderTransactions('/settings', topBar);
    const { panel } = await askAi('Write an overview of my year');

    const august = await within(panel).findByText('August: €2,200');
    expect(august.closest('ul')).toContainElement(within(panel).getByText('September: €2,200'));
    expect(within(panel).getByText('Rent: €2,200').closest('li')).toHaveClass('pl-4');
    expect(within(panel).getByText('By month:').tagName).toBe('P');
    expect(within(panel).queryByText(/Chart shown/)).not.toBeInTheDocument();
  });

  it('tells the model which changes were dismissed when the conversation goes on', async () => {
    const api = ledgerServer({
      transactions: shop(),
      assistant: {
        answer: ({ messages }) =>
          messages.length === 1
            ? [
                {
                  type: 'action',
                  id: 'call_1',
                  action: {
                    kind: 'add_transaction',
                    transaction: {
                      type: 'EXPENSE',
                      amountCents: 4_000,
                      description: 'Printer paper',
                      category: 'Office',
                      date: '2026-11-09',
                    },
                  },
                },
                { type: 'text', delta: 'Ready to add.' },
                { type: 'done' },
              ]
            : [{ type: 'text', delta: 'Understood.' }, { type: 'done' }],
      },
    });
    renderTransactions('/settings', topBar);
    const { u, panel } = await askAi('Add €40 of paper');

    const card = await within(panel).findByRole('region', {
      name: 'Proposed change: Add a transaction',
    });
    expect(within(card).getByText('Printer paper')).toBeInTheDocument();
    await u.click(within(card).getByRole('button', { name: 'Dismiss' }));
    expect(within(card).getByText('Dismissed')).toBeInTheDocument();
    expect(api.bodies('POST', /\/transactions$/)).toEqual([]);

    await u.type(within(panel).getByRole('textbox'), 'Never mind{Enter}');
    expect(await within(panel).findByText('Understood.')).toBeInTheDocument();
    expect(chats(api)[1]!.messages).toEqual([
      { role: 'user', text: 'Add €40 of paper' },
      {
        role: 'assistant',
        text: 'Ready to add.\n[Change dismissed: add expense "Printer paper" (Office) of 40.00 on 2026-11-09]',
      },
      { role: 'user', text: 'Never mind' },
    ]);
  });

  it('adds a transaction from a receipt in the conversation, with the receipt kept on it', async () => {
    const api = ledgerServer({
      transactions: shop(),
      receiptSuggestion: {
        type: 'EXPENSE',
        amountCents: 4_260,
        description: 'Office Depot, printer paper',
        category: 'Supplies',
        date: '2026-11-08',
        currency: 'EUR',
      },
      assistant: { answer: () => [{ type: 'text', delta: 'Done.' }, { type: 'done' }] },
    });
    renderTransactions('/settings', topBar);
    const { u, panel } = await openPanel();

    const pdf = new File(['%PDF-1.4 receipt'], 'receipt.pdf', { type: 'application/pdf' });
    expect(within(panel).getByRole('button', { name: 'Add a receipt' })).toBeInTheDocument();
    await u.upload(panel.querySelector<HTMLInputElement>('input[type=file]')!, pdf);

    expect(within(panel).getByText('Add this receipt')).toBeInTheDocument();
    const card = await within(panel).findByRole('region', {
      name: 'Proposed change: Add a transaction',
    });
    expect(within(card).getByText('Office Depot, printer paper')).toBeInTheDocument();
    expect(within(card).getByText('Kept with it')).toBeInTheDocument();
    // The receipt was read, not yet saved as a transaction.
    expect(api.bodies('POST', /\/receipts$/)).toHaveLength(1);
    expect(api.bodies('POST', /\/transactions$/)).toEqual([]);

    await u.click(within(card).getByRole('button', { name: 'Apply' }));
    expect(await within(card).findByText('Applied')).toBeInTheDocument();
    expect(api.bodies('POST', /\/transactions$/)).toEqual([
      {
        type: 'EXPENSE',
        amountCents: 4_260,
        description: 'Office Depot, printer paper',
        category: 'Supplies',
        date: '2026-11-08',
        receiptId: 'rcpt-1',
      },
    ]);

    // The model hears about the receipt, so a correction can keep it attached.
    await u.type(within(panel).getByRole('textbox', { name: 'Ask a question' }), 'Thanks{Enter}');
    await within(panel).findByText('Done.');
    const history = chats(api)[0]!
      .messages.map((turn) => turn.text)
      .join('\n');
    expect(history).toContain('[Receipt added: receiptId rcpt-1;');
    expect(history).toContain('[Change applied: add expense "Office Depot, printer paper"');
  });

  it('offers no receipt button to a viewer', async () => {
    ledgerServer({ transactions: shop(), role: 'VIEWER', assistant: { answer: () => [] } });
    renderTransactions('/settings', topBar);
    const { panel } = await openPanel();
    await within(panel).findByPlaceholderText('Ask anything, or ask for a change…');
    expect(within(panel).queryByRole('button', { name: 'Add a receipt' })).not.toBeInTheDocument();
  });

  it('saves a proposed scenario for the Simulations page', async () => {
    ledgerServer({
      transactions: shop(),
      assistant: {
        answer: () => [
          {
            type: 'action',
            id: 'call_1',
            action: {
              kind: 'create_scenario',
              name: 'Hire a designer',
              rule: { monthlyCostCents: 250_000, incomeChangePct: 10 },
            },
          },
          { type: 'done' },
        ],
      },
    });
    renderTransactions('/settings', topBar);
    const { u, panel } = await askAi('What if I hire a designer?');

    const card = await within(panel).findByRole('region', {
      name: 'Proposed change: Save a scenario',
    });
    expect(within(card).getByText('Income +10%')).toBeInTheDocument();
    expect(within(card).getByText('A new cost of €2,500.00 a month')).toBeInTheDocument();
    const saved = 'Saved as your own scenario on Simulations.';
    expect(within(card).getByText(saved)).toBeInTheDocument();
    await u.click(within(card).getByRole('button', { name: 'Apply' }));

    expect(await within(card).findByText('Applied')).toBeInTheDocument();
    // It did not replace one: the scenario it just saved is not an earlier one.
    expect(within(card).getByText(saved)).toBeInTheDocument();
    expect(within(card).queryByText(/Replaces your own scenario/)).not.toBeInTheDocument();
    expect(useUiStore.getState().scenarios['biz-1']).toMatchObject({
      custom: { monthlyCostCents: 250_000, incomeChangePct: 10 },
      customName: 'Hire a designer',
    });
    expect(within(card).getByRole('link', { name: 'Open the scenario' })).toHaveAttribute(
      'href',
      '/simulations?scenario=custom&incomeChangePct=10&monthlyCostCents=250000',
    );
  });

  it('says why a change could not be applied, and lets the reader try again', async () => {
    const api = ledgerServer({
      transactions: shop(),
      assistant: {
        answer: () => [
          {
            type: 'action',
            id: 'call_1',
            action: { kind: 'update_cash_settings', lowBalanceThresholdCents: 500_000 },
          },
          { type: 'done' },
        ],
      },
    });
    renderTransactions('/settings', topBar);
    const { u, panel } = await askAi('Warn me below €5,000');

    const card = await within(panel).findByRole('region', {
      name: 'Proposed change: Update cash settings',
    });
    api.state.refuseWrites = true;
    await u.click(within(card).getByRole('button', { name: 'Apply' }));
    expect(await within(card).findByRole('alert')).toHaveTextContent(
      'This change couldn’t be applied. Only the business owner can make changes.',
    );

    api.state.refuseWrites = false;
    await u.click(within(card).getByRole('button', { name: 'Try again' }));
    expect(await within(card).findByText('Applied')).toBeInTheDocument();
    expect(api.state.cashSettings.lowBalanceThresholdCents).toBe(500_000);
  });

  it('falls back to the built-in answer when the model cannot answer', async () => {
    ledgerServer({
      transactions: shop(),
      assistant: {
        answer: () => [{ type: 'error', code: 'ASSISTANT_BUSY', message: 'Busy.' }],
      },
    });
    renderTransactions('/settings', topBar);
    const { panel } = await askAi('Which bills are due?');

    expect(
      await within(panel).findByText(/AI assistant isn’t available right now/),
    ).toBeInTheDocument();
    expect(
      await within(panel).findByRole('link', { name: 'See upcoming payments' }, { timeout: 3000 }),
    ).toBeInTheDocument();
  });

  it('says so, and offers to ask again, when there is no built-in answer to fall back on', async () => {
    let calls = 0;
    ledgerServer({
      transactions: shop(),
      assistant: {
        answer: () =>
          ++calls === 1
            ? [{ type: 'error', code: 'ASSISTANT_BUSY', message: 'Busy.' }]
            : [{ type: 'text', delta: 'Here it is.' }, { type: 'done' }],
      },
    });
    renderTransactions('/settings', topBar);
    const { u, panel } = await askAi('Write me a poem about cash');

    expect(
      await within(panel).findByText('MAI is busy right now. Try again in a moment.'),
    ).toBeInTheDocument();
    await u.click(within(panel).getByRole('button', { name: 'Try again' }));
    expect(await within(panel).findByText('Here it is.')).toBeInTheDocument();
  });

  it('stops an answer that is still arriving', async () => {
    ledgerServer({
      transactions: shop(),
      assistant: {
        // The first words, then nothing more until the reader stops it.
        answer: () =>
          new Response(
            new ReadableStream({
              start(controller) {
                controller.enqueue(
                  new TextEncoder().encode(
                    `${JSON.stringify({ type: 'text', delta: 'Let me see' })}\n`,
                  ),
                );
              },
            }),
          ),
      },
    });
    renderTransactions('/settings', topBar);
    const { u, panel } = await askAi('Anything unusual this month?');

    expect(await within(panel).findByText('Let me see')).toBeInTheDocument();
    await u.click(within(panel).getByRole('button', { name: 'Stop answering' }));

    expect(await within(panel).findByText('Stopped.')).toBeInTheDocument();
    expect(within(panel).getByText('Let me see')).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Send' })).toBeInTheDocument();
  });

  describe('charts', () => {
    it('shows where the money went, with each category’s share', async () => {
      ledgerServer({
        transactions: shop(),
        assistant: {
          answer: () => [
            { type: 'step', step: 'charting' },
            {
              type: 'chart',
              id: 'call_1',
              chart: {
                kind: 'categories',
                title: 'Where your money went',
                type: 'EXPENSE',
                from: '2026-10-11',
                to: '2026-11-09',
                items: [
                  { category: 'Rent', cents: 90_000 },
                  { category: 'Marketing', cents: 45_000 },
                ],
                otherCents: 15_000,
              },
            },
            { type: 'text', delta: 'Rent is most of it, as the chart below shows.' },
            { type: 'done' },
          ],
        },
      });
      renderTransactions('/settings', topBar);
      const { panel } = await askAi('Where did my money go?');

      const figure = await within(panel).findByRole('figure', { name: 'Where your money went' });
      const rows = within(figure).getAllByRole('listitem');
      expect(rows.map((row) => row.textContent)).toEqual([
        'Rent€90060%',
        'Marketing€45030%',
        'Other€15010%',
      ]);
      expect(within(figure).getByText('11 Oct – 9 Nov 2026')).toBeInTheDocument();
      expect(
        within(figure).getByRole('img', { name: 'Where your money went' }),
      ).toBeInTheDocument();
    });

    it('compares a what-if with the current plan on one balance chart', async () => {
      ledgerServer({
        transactions: shop(),
        assistant: {
          answer: () => [
            {
              type: 'chart',
              id: 'call_1',
              chart: {
                kind: 'balance',
                title: 'With a new hire',
                points: [
                  { date: '2026-11-09', cents: 500_000, projected: true },
                  { date: '2026-11-16', cents: 520_000, projected: true },
                ],
                scenario: [
                  { date: '2026-11-09', cents: 500_000 },
                  { date: '2026-11-16', cents: 470_000 },
                ],
                thresholdCents: 100_000,
              },
            },
            { type: 'done' },
          ],
        },
      });
      renderTransactions('/settings', topBar);
      const { panel } = await askAi('What if I hire someone?');

      const figure = await within(panel).findByRole('figure', { name: 'With a new hire' });
      expect(within(figure).getByText('Current plan')).toBeInTheDocument();
      expect(within(figure).getByText('With the change')).toBeInTheDocument();
    });

    it('marks forecast months, and tells the model later which charts it showed', async () => {
      const api = ledgerServer({
        transactions: shop(),
        assistant: {
          answer: ({ messages }) =>
            messages.length > 1
              ? [{ type: 'text', delta: 'December is a forecast.' }, { type: 'done' }]
              : [
                  {
                    type: 'chart',
                    id: 'call_1',
                    chart: {
                      kind: 'flow',
                      title: 'Money in and out',
                      months: [
                        {
                          month: '2026-10',
                          incomeCents: 320_000,
                          expenseCents: 120_000,
                          projected: false,
                        },
                        {
                          month: '2026-11',
                          incomeCents: 300_000,
                          expenseCents: 130_000,
                          projected: false,
                        },
                        {
                          month: '2026-12',
                          incomeCents: 310_000,
                          expenseCents: 125_000,
                          projected: true,
                        },
                      ],
                    },
                  },
                  { type: 'text', delta: 'Steady month to month.' },
                  { type: 'done' },
                ],
        },
      });
      renderTransactions('/settings', topBar);
      const { u, panel } = await askAi('Show money in and out by month');

      const figure = await within(panel).findByRole('figure', { name: 'Money in and out' });
      expect(within(figure).getByText('Hatched months are a forecast.')).toBeInTheDocument();
      expect(within(figure).getByRole('columnheader', { name: 'Money in' })).toBeInTheDocument();

      await u.type(within(panel).getByRole('textbox'), 'Which one is a forecast?{Enter}');
      expect(await within(panel).findByText('December is a forecast.')).toBeInTheDocument();
      expect(chats(api)[1]!.messages[1]).toEqual({
        role: 'assistant',
        text: 'Steady month to month.\n[Chart shown: Money in and out]',
      });
    });
  });
});
