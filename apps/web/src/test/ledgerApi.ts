import {
  canEditBooks,
  budgetQuerySchema,
  budgetRecommendationQuerySchema,
  recommendBudget,
  buildAlerts,
  buildBudgetMonth,
  buildCashFlow,
  buildForecastMethods,
  buildReport,
  buildVatThreshold,
  isDefaultCounted,
  vatSettingsRequestSchema,
  type VatSettings,
  cashSettingsRequestSchema,
  createCategoryRuleRequestSchema,
  mergeCategoriesRequestSchema,
  similarCategories,
  updateForecastMethodRequestSchema,
  type CategoryRule,
  type CategoryMethod,
  categoryKey,
  Ledger,
  reportQuerySchema,
  scenarioPresets,
  scenarioQuerySchema,
  simulate,
  updateBudgetsRequestSchema,
  type Activity,
  type BudgetLimit,
  type CashSettings,
  columnMappingSchema,
  confirmImportRequestSchema,
  newTransactionRequestSchema,
  receiptUploadRequestSchema,
  type ReceiptSuggestion,
  dashboardQuerySchema,
  isoDaysBetween,
  resolvePeriod,
  shareBasisPoints,
  trendBuckets,
  transactionListQuerySchema,
  updateTransactionRequestSchema,
  BUSINESS_LIMITS,
  createBusinessRequestSchema,
  type MembershipSummary,
  type PlanId,
  type ColumnMapping,
  type CurrentUserResponse,
  type DashboardResponse,
  type ImportDetail,
  type ImportSource,
  type MembershipRole,
  type Transaction,
  searchAmountCents,
  assistantChatRequestSchema,
  type AssistantChatRequest,
  type AssistantEvent,
} from '@montra/shared';
import { vi } from 'vitest';
import { apiError, authBody, jsonResponse, profile } from './authApi';

/*
 * A stand-in for the transactions and imports API, for page tests. It keeps
 * state between requests as the database would, validates requests with the
 * shared schemas, and refuses writes from viewers as the real API does.
 */

export const BUSINESS_ID = 'biz-1';
/** "Today" for the fake's dashboard, in the business's time zone. */
export const FAKE_TODAY = '2026-11-09';
const BASE = `/api/v1/businesses/${BUSINESS_ID}`;

export function transaction(overrides: Partial<Transaction> & { id: string }): Transaction {
  return {
    type: 'EXPENSE',
    amountCents: 1000,
    description: 'Payment',
    category: 'Other',
    date: '2026-10-01',
    importSource: null,
    importBatchId: null,
    externalId: null,
    createdAt: '2026-10-01T08:00:00.000Z',
    updatedAt: '2026-10-01T08:00:00.000Z',
    createdBy: null,
    updatedBy: null,
    receiptId: null,
    transfer: false,
    categorySource: 'MANUAL',
    ...overrides,
  };
}

/** The signed-in fake user, as the API names who recorded or edited a transaction. */
const ME = { id: 'user-1', name: 'Ana Petrova' };

export interface LedgerOptions {
  role?: MembershipRole;
  /** What the account signed up as (a business by default). */
  accountType?: CurrentUserResponse['user']['accountType'];
  /** What other people did lately, for the notification bell. */
  activity?: Activity[];
  currency?: CurrentUserResponse['memberships'][number]['business']['currency'];
  transactions?: Transaction[];
  imports?: ImportDetail[];
  /** The detail a new upload produces; or a Response to send instead (an error). */
  onUpload?: (file: File, source: ImportSource, fileName: string) => ImportDetail | Response;
  /** The detail after the mapping changes. */
  onMapping?: (detail: ImportDetail, mapping: ColumnMapping) => ImportDetail;
  /** The bank balance and warning level, as the owner saved them. */
  cashSettings?: CashSettings;
  /** VAT settings as saved (not registered, no opening figure, no choices by default). */
  vat?: Partial<Omit<VatSettings, 'currency'>>;
  budgets?: BudgetLimit[];
  /** What the business sells, as answered in onboarding. */
  industry?: string | null;
  /** The account's plan, as GET /billing reports it (Free by default). */
  plan?: PlanId;
  /** More businesses the account can open, after TechStore. */
  otherBusinesses?: MembershipSummary[];
  /**
   * Ask Montra's language model. Without it the API reports the model off,
   * and the panel answers from its own replies. `answer` scripts the events
   * streamed back for each question.
   */
  assistant?: {
    answer: (request: AssistantChatRequest) => AssistantEvent[] | Response;
  };
  /** What the fake reads off any receipt; without it, reading receipts is not set up. */
  receiptSuggestion?: ReceiptSuggestion;
}

/** A streamed Ask Montra answer: one event per line. */
export const ndjson = (events: AssistantEvent[]) =>
  new Response(events.map((event) => `${JSON.stringify(event)}\n`).join(''), {
    headers: { 'Content-Type': 'application/x-ndjson' },
  });

type Handler = (url: URL, init: RequestInit) => Response | Promise<Response>;

const forbidden = () => apiError(403, 'FORBIDDEN', 'Only the business owner can make changes.');

export function ledgerServer(options: LedgerOptions = {}) {
  const role = options.role ?? 'OWNER';
  const currency = options.currency ?? 'EUR';
  const state = {
    transactions: [...(options.transactions ?? [])],
    imports: new Map((options.imports ?? []).map((detail) => [detail.batch.id, detail])),
    /** Set to make every write fail as if the role had changed on the server. */
    refuseWrites: false,
    /** Answers a request instead of the fake when it returns a response. */
    override: null as
      ((method: string, url: URL, init: RequestInit) => Response | undefined) | null,
    activity: options.activity ?? [],
    cashSettings: options.cashSettings ?? {
      balanceCents: null,
      balanceDate: null,
      lowBalanceThresholdCents: null,
    },
    budgets: [...(options.budgets ?? [])],
    /** Forecast methods set through PUT /forecast-methods. */
    methods: [] as CategoryMethod[],
    /** VAT settings, as PUT /vat-settings saves them. */
    vat: {
      registered: false,
      opening: null,
      categories: [],
      ...options.vat,
      currency,
    } as VatSettings,
    /** Category rules, oldest first. */
    rules: [] as Omit<CategoryRule, 'matches'>[],
    /** Receipts sent, by id. */
    receipts: new Map<string, { mimeType: string; data: string }>(),
  };
  /** The shared forecasting engine over the fake's transactions, as the API runs it. */
  const ledger = () =>
    new Ledger(
      state.transactions.map(({ date, type, amountCents, category, description, transfer }) => ({
        date,
        type,
        amountCents,
        category,
        description,
        transfer,
      })),
      FAKE_TODAY,
      state.cashSettings,
      state.methods,
    );
  const invalid = () => apiError(400, 'VALIDATION_ERROR', 'The request is invalid.');
  let nextId = 1;

  const me = profile({
    memberships: [
      {
        role,
        business: {
          id: BUSINESS_ID,
          slug: 'techstore',
          name: 'TechStore',
          currency,
          timezone: 'Europe/Sofia',
        },
      },
      ...(options.otherBusinesses ?? []),
    ],
  });
  if (options.accountType) me.user = { ...me.user, accountType: options.accountType };
  const plan = options.plan ?? 'free';

  const canWrite = () => canEditBooks(role) && !state.refuseWrites;
  const bodyOf = (init: RequestInit) => JSON.parse((init.body as string | undefined) ?? 'null');

  function list(url: URL) {
    const query = transactionListQuerySchema.safeParse(Object.fromEntries(url.searchParams));
    if (!query.success) return apiError(400, 'VALIDATION_ERROR', 'The request is invalid.');
    const { page, pageSize, type, category, from, to, sort, q } = query.data;
    // The API's search: description or category containing the text, or the amount it reads as.
    const needle = q?.toLowerCase();
    const amount = q ? searchAmountCents(q) : null;
    const items = state.transactions
      .filter(
        (t) =>
          (!needle ||
            t.description.toLowerCase().includes(needle) ||
            t.category.toLowerCase().includes(needle) ||
            t.amountCents === amount) &&
          (!type || t.type === type) &&
          (!category || t.category.toLowerCase() === category.toLowerCase()) &&
          (!from || t.date >= from) &&
          (!to || t.date <= to),
      )
      .sort((a, b) => {
        const [key, direction] = sort.split('_') as ['date' | 'amount', 'asc' | 'desc'];
        const diff = key === 'date' ? a.date.localeCompare(b.date) : a.amountCents - b.amountCents;
        return (direction === 'asc' ? diff : -diff) || a.id.localeCompare(b.id);
      });
    return jsonResponse({
      items: items.slice((page - 1) * pageSize, page * pageSize),
      page,
      pageSize,
      total: items.length,
      pageCount: Math.ceil(items.length / pageSize),
    });
  }

  function categories() {
    const byName = new Map<string, { name: string; incomeCount: number; expenseCount: number }>();
    for (const t of state.transactions) {
      const entry = byName.get(t.category.toLowerCase()) ?? {
        name: t.category,
        incomeCount: 0,
        expenseCount: 0,
      };
      if (t.type === 'INCOME') entry.incomeCount++;
      else entry.expenseCount++;
      byName.set(t.category.toLowerCase(), entry);
    }
    const items = [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
    return jsonResponse({ items, similar: similarCategories(items.map((item) => item.name)) });
  }

  /** As the API: transactions a rule matches that are filed elsewhere. */
  const ruleMatches = (rule: Omit<CategoryRule, 'matches'>) =>
    state.transactions.filter(
      (t) =>
        !t.transfer &&
        (rule.type === null || t.type === rule.type) &&
        t.description.toLowerCase().includes(rule.contains.toLowerCase()) &&
        t.category.toLowerCase() !== rule.category.toLowerCase(),
    );
  const ruleList = () =>
    jsonResponse({ items: state.rules.map((r) => ({ ...r, matches: ruleMatches(r).length })) });

  function confirmImport(detail: ImportDetail, include: number[]): ImportDetail {
    const entries = detail.preview?.entries ?? [];
    const chosen = entries.filter(
      (e) =>
        e.status === 'VALID' || (e.status === 'POSSIBLE_DUPLICATE' && include.includes(e.index)),
    );
    for (const entry of chosen) {
      state.transactions.push(
        transaction({
          id: `imported-${nextId++}`,
          ...entry.transaction!,
          importSource: detail.batch.source,
          importBatchId: detail.batch.id,
        }),
      );
    }
    const failed = entries.filter((e) => e.status === 'INVALID').length;
    return {
      ...detail,
      batch: {
        ...detail.batch,
        status: chosen.length > 0 || failed === 0 ? 'COMPLETED' : 'FAILED',
        totalRecords: entries.length,
        importedRecords: chosen.length,
        failedRecords: failed,
        skippedRecords: entries.length - chosen.length - failed,
        completedAt: '2026-11-09T10:00:00.000Z',
        expiresAt: null,
      },
      columns: [],
      sampleRows: [],
      missing: [],
      preview: null,
      notices: [],
    };
  }

  /** The dashboard, computed from the fake's transactions as the API computes it. */
  function dashboard(url: URL) {
    const query = dashboardQuerySchema.safeParse(Object.fromEntries(url.searchParams));
    if (!query.success) return apiError(400, 'VALIDATION_ERROR', 'The request is invalid.');
    const p = resolvePeriod(query.data, FAKE_TODAY);
    const between = (from: string, to: string) =>
      state.transactions.filter((t) => t.date >= from && t.date <= to);
    const sum = (list: Transaction[], type: Transaction['type']) =>
      list.filter((t) => t.type === type).reduce((total, t) => total + t.amountCents, 0);
    const now = between(p.from, p.to);
    const before = between(p.previousFrom, p.previousTo);
    const compared = (cents: number, previousCents: number) => ({
      cents,
      previousCents,
      changeCents: cents - previousCents,
      changeRatio: previousCents === 0 ? null : (cents - previousCents) / Math.abs(previousCents),
    });
    const byCategory = new Map<string, { cents: number; transactionCount: number }>();
    for (const t of now.filter((t) => t.type === 'EXPENSE')) {
      const entry = byCategory.get(t.category) ?? { cents: 0, transactionCount: 0 };
      byCategory.set(t.category, {
        cents: entry.cents + t.amountCents,
        transactionCount: entry.transactionCount + 1,
      });
    }
    const categories = [...byCategory.entries()]
      .map(([category, entry]) => ({ category, ...entry }))
      .sort((a, b) => b.cents - a.cents);
    const shares = shareBasisPoints(categories.map((c) => c.cents));
    const response: DashboardResponse = {
      currency,
      today: FAKE_TODAY,
      period: {
        period: p.period,
        from: p.from,
        to: p.to,
        days: isoDaysBetween(p.from, p.to) + 1,
        previousFrom: p.previousFrom,
        previousTo: p.previousTo,
      },
      overview: {
        income: compared(sum(now, 'INCOME'), sum(before, 'INCOME')),
        expenses: compared(sum(now, 'EXPENSE'), sum(before, 'EXPENSE')),
        net: compared(
          sum(now, 'INCOME') - sum(now, 'EXPENSE'),
          sum(before, 'INCOME') - sum(before, 'EXPENSE'),
        ),
        transactionCount: now.length,
        previousTransactionCount: before.length,
        totalTransactionCount: state.transactions.length,
      },
      trend: {
        interval: p.interval,
        points: trendBuckets(p.from, p.to, p.interval).map(({ start, end }) => {
          const inside = between(start, end);
          const incomeCents = sum(inside, 'INCOME');
          const expenseCents = sum(inside, 'EXPENSE');
          return { start, end, incomeCents, expenseCents, netCents: incomeCents - expenseCents };
        }),
      },
      expenseBreakdown: {
        totalCents: sum(now, 'EXPENSE'),
        items: categories.map((c, i) => ({ ...c, shareBasisPoints: shares[i]! })),
      },
      recent: [...state.transactions]
        .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
        .slice(0, 6),
    };
    return jsonResponse(response);
  }

  const routes: [string, RegExp, Handler][] = [
    ['POST', /^\/api\/v1\/auth\/refresh$/, () => jsonResponse(authBody(me))],
    ['GET', /^\/api\/v1\/auth\/me$/, () => jsonResponse(me)],
    [
      'GET',
      /^\/api\/v1\/billing$/,
      () =>
        jsonResponse({
          plan,
          status: null,
          cancelAtPeriodEnd: false,
          currentPeriodEnd: null,
          configured: false,
          testMode: false,
          canSubscribe: role === 'OWNER',
          canManage: false,
        }),
    ],
    [
      'POST',
      /^\/api\/v1\/businesses$/,
      (_url, init) => {
        // The API's rule: owners only, within the plan's limit of owned businesses.
        const body = createBusinessRequestSchema.safeParse(bodyOf(init));
        if (!body.success) return invalid();
        const owned = me.memberships.filter((m) => m.role === 'OWNER').length;
        if (owned === 0)
          return apiError(409, 'BUSINESS_ONBOARD_FIRST', 'Set up your first business.');
        if (owned >= BUSINESS_LIMITS[plan]) {
          return apiError(403, 'BUSINESS_LIMIT_REACHED', 'Your plan’s business limit is reached.');
        }
        const details = body.data.businessDetails;
        const membership: MembershipSummary = {
          role: 'OWNER',
          business: {
            id: `biz-new-${nextId++}`,
            slug: details.name.toLowerCase().replace(/\W+/g, '-'),
            name: details.name,
            currency: details.currency,
            timezone: details.timezone,
          },
        };
        me.memberships.push(membership);
        return jsonResponse({ membership }, 201);
      },
    ],
    ['GET', new RegExp(`^${BASE}/transactions$`), (url) => list(url)],
    ['GET', new RegExp(`^${BASE}/transactions/categories$`), () => categories()],
    // Changes whenever the books do, as the API's version does.
    [
      'GET',
      new RegExp(`^${BASE}/transactions/version$`),
      () =>
        jsonResponse({
          version: String(JSON.stringify([state.transactions, state.budgets]).length),
        }),
    ],
    [
      'POST',
      new RegExp(`^${BASE}/categories/merge$`),
      (_url, init) => {
        if (!canWrite()) return forbidden();
        const body = mergeCategoriesRequestSchema.safeParse(bodyOf(init));
        if (!body.success) return invalid();
        const keys = new Set([...body.data.from, body.data.into].map((c) => c.toLowerCase()));
        let updated = 0;
        state.transactions = state.transactions.map((t) => {
          if (!keys.has(t.category.toLowerCase())) return t;
          updated++;
          return { ...t, category: body.data.into };
        });
        return jsonResponse({ updated });
      },
    ],
    ['GET', new RegExp(`^${BASE}/categories/rules$`), () => ruleList()],
    [
      'POST',
      new RegExp(`^${BASE}/categories/rules$`),
      (_url, init) => {
        if (!canWrite()) return forbidden();
        const body = createCategoryRuleRequestSchema.safeParse(bodyOf(init));
        if (!body.success) return invalid();
        const { applyToExisting, ...fields } = body.data;
        const rule = { id: `rule-${nextId++}`, ...fields, createdAt: '2026-11-09T10:00:00.000Z' };
        state.rules.push(rule);
        const matched = new Set(ruleMatches(rule).map((t) => t.id));
        if (applyToExisting) {
          state.transactions = state.transactions.map((t) =>
            matched.has(t.id) ? { ...t, category: rule.category, categorySource: 'RULE' } : t,
          );
        }
        return jsonResponse(
          {
            rule: { ...rule, matches: ruleMatches(rule).length },
            updated: applyToExisting ? matched.size : 0,
          },
          201,
        );
      },
    ],
    [
      'DELETE',
      new RegExp(`^${BASE}/categories/rules/([^/]+)$`),
      (url) => {
        if (!canWrite()) return forbidden();
        const id = decodeURIComponent(url.pathname.split('/').pop()!);
        if (!state.rules.some((r) => r.id === id)) {
          return apiError(404, 'NOT_FOUND', 'Rule not found.');
        }
        state.rules = state.rules.filter((r) => r.id !== id);
        return new Response(null, { status: 204 });
      },
    ],
    ['GET', new RegExp(`^${BASE}/dashboard$`), (url) => dashboard(url)],
    [
      'GET',
      new RegExp(`^${BASE}$`),
      () =>
        jsonResponse({
          role,
          business: {
            ...me.memberships[0]!.business,
            industry: 'Consumer electronics',
            fiscalYearStartMonth: 1,
            lowBalanceThresholdCents: state.cashSettings.lowBalanceThresholdCents,
          },
        }),
    ],
    [
      'GET',
      new RegExp(`^${BASE}/cash-flow$`),
      () =>
        jsonResponse({
          currency,
          ...buildCashFlow(ledger()),
          vatRegistered: state.vat.registered,
          vatOpening: state.vat.opening,
          vat: buildVatThreshold(ledger(), state.vat),
        }),
    ],
    [
      'GET',
      new RegExp(`^${BASE}/forecast-methods$`),
      () => jsonResponse({ currency, categories: buildForecastMethods(ledger()) }),
    ],
    [
      'PUT',
      new RegExp(`^${BASE}/forecast-methods$`),
      (_url, init) => {
        if (!canWrite()) return forbidden();
        const body = updateForecastMethodRequestSchema.safeParse(bodyOf(init));
        if (!body.success) return invalid();
        const same = (m: CategoryMethod) =>
          m.type === body.data.type && categoryKey(m.category) === categoryKey(body.data.category);
        state.methods = state.methods.filter((m) => !same(m));
        if (body.data.method !== 'average') state.methods.push(body.data);
        return jsonResponse({ currency, categories: buildForecastMethods(ledger()) });
      },
    ],
    [
      'GET',
      new RegExp(`^${BASE}/assistant$`),
      () => jsonResponse({ enabled: options.assistant !== undefined, canAct: canEditBooks(role) }),
    ],
    [
      'POST',
      new RegExp(`^${BASE}/assistant/chat$`),
      (_url, init) => {
        if (!options.assistant) {
          return apiError(
            503,
            'ASSISTANT_DISABLED',
            'Ask Montra is not switched on for this server.',
          );
        }
        const body = assistantChatRequestSchema.safeParse(bodyOf(init));
        if (!body.success) return invalid();
        const answer = options.assistant.answer(body.data);
        return answer instanceof Response ? answer : ndjson(answer);
      },
    ],
    [
      'PUT',
      new RegExp(`^${BASE}/cash-settings$`),
      (_url, init) => {
        if (!canWrite()) return forbidden();
        const body = cashSettingsRequestSchema.safeParse(bodyOf(init));
        if (!body.success) return invalid();
        state.cashSettings = {
          balanceCents: body.data.balanceCents,
          // As the API: no balance or the starting balance (null) keeps no date; omitted is today.
          balanceDate:
            body.data.balanceCents === null || body.data.balanceDate === null
              ? null
              : (body.data.balanceDate ?? FAKE_TODAY),
          lowBalanceThresholdCents: body.data.lowBalanceThresholdCents,
        };
        return jsonResponse(state.cashSettings);
      },
    ],
    [
      'PUT',
      new RegExp(`^${BASE}/vat-settings$`),
      (_url, init) => {
        if (!canWrite()) return forbidden();
        const body = vatSettingsRequestSchema.safeParse(bodyOf(init));
        if (!body.success) return invalid();
        // As the API: a choice is kept only when it differs from the suggestion.
        const choices = new Map(state.vat.categories.map((c) => [categoryKey(c.category), c]));
        for (const c of body.data.categories) {
          const category = c.category.trim();
          if (c.counted === isDefaultCounted(category)) choices.delete(categoryKey(category));
          else choices.set(categoryKey(category), { category, counted: c.counted });
        }
        state.vat = {
          ...state.vat,
          registered: body.data.registered,
          opening: body.data.opening,
          categories: [...choices.values()],
        };
        const { currency: _c, ...saved } = state.vat;
        return jsonResponse(saved);
      },
    ],
    [
      'GET',
      new RegExp(`^${BASE}/budgets$`),
      (url) => {
        const query = budgetQuerySchema.safeParse(Object.fromEntries(url.searchParams));
        if (!query.success) return invalid();
        const month = query.data.month ?? FAKE_TODAY.slice(0, 7);
        return jsonResponse({ currency, ...buildBudgetMonth(ledger(), state.budgets, month) });
      },
    ],
    [
      'GET',
      new RegExp(`^${BASE}/budgets/recommendation$`),
      (url) => {
        const query = budgetRecommendationQuerySchema.safeParse(
          Object.fromEntries(url.searchParams),
        );
        if (!query.success) return invalid();
        return jsonResponse({ currency, ...recommendBudget(ledger(), query.data.goal) });
      },
    ],
    [
      'PUT',
      new RegExp(`^${BASE}/budgets$`),
      (_url, init) => {
        if (!canWrite()) return forbidden();
        const body = updateBudgetsRequestSchema.safeParse(bodyOf(init));
        if (!body.success) return invalid();
        state.budgets = body.data.limits.map((l) => ({ ...l, category: l.category.trim() }));
        return jsonResponse({
          limits: [...state.budgets].sort((a, b) =>
            categoryKey(a.category).localeCompare(categoryKey(b.category)),
          ),
        });
      },
    ],
    [
      'GET',
      new RegExp(`^${BASE}/simulations$`),
      () => jsonResponse(scenarioPresets(ledger(), { industry: options.industry ?? null })),
    ],
    [
      'GET',
      new RegExp(`^${BASE}/simulations/run$`),
      (url) => {
        const rule = scenarioQuerySchema.safeParse(Object.fromEntries(url.searchParams));
        if (!rule.success) return invalid();
        return jsonResponse({ currency, ...simulate(ledger(), rule.data) });
      },
    ],
    [
      'GET',
      new RegExp(`^${BASE}/reports$`),
      (url) => {
        const query = reportQuerySchema.safeParse(Object.fromEntries(url.searchParams));
        if (!query.success) return invalid();
        const year = query.data.year ?? Number(FAKE_TODAY.slice(0, 4));
        return jsonResponse({ currency, ...buildReport(ledger(), year) });
      },
    ],
    [
      'GET',
      new RegExp(`^${BASE}/alerts$`),
      () =>
        jsonResponse({
          today: FAKE_TODAY,
          alerts: buildAlerts(ledger(), state.budgets, buildVatThreshold(ledger(), state.vat)),
        }),
    ],
    ['GET', new RegExp(`^${BASE}/activity$`), () => jsonResponse({ activity: state.activity })],
    [
      'POST',
      new RegExp(`^${BASE}/transactions$`),
      (_url, init) => {
        if (!canWrite()) return forbidden();
        const body = newTransactionRequestSchema.safeParse(bodyOf(init));
        if (!body.success) return apiError(400, 'VALIDATION_ERROR', 'The request is invalid.');
        if (body.data.currency && body.data.currency !== currency) {
          return apiError(
            422,
            'CURRENCY_MISMATCH',
            `This business records amounts in ${currency}.`,
          );
        }
        const { currency: _currency, receiptId, ...fields } = body.data;
        if (receiptId && !state.receipts.has(receiptId)) return invalid();
        const created = transaction({
          id: `new-${nextId++}`,
          ...fields,
          receiptId: receiptId ?? null,
          createdBy: ME,
        });
        state.transactions.push(created);
        return jsonResponse(created, 201);
      },
    ],
    [
      'POST',
      new RegExp(`^${BASE}/receipts$`),
      (_url, init) => {
        if (!canWrite()) return forbidden();
        const body = receiptUploadRequestSchema.safeParse(bodyOf(init));
        if (!body.success) return invalid();
        const receiptId = `rcpt-${nextId++}`;
        state.receipts.set(receiptId, { mimeType: body.data.mimeType, data: body.data.data });
        const suggestion = options.receiptSuggestion ?? null;
        return jsonResponse({ receiptId, suggestion, unread: suggestion ? null : 'DISABLED' }, 201);
      },
    ],
    [
      'GET',
      new RegExp(`^${BASE}/receipts/([^/]+)$`),
      (url) => {
        const receipt = state.receipts.get(decodeURIComponent(url.pathname.split('/').pop()!));
        if (!receipt) return apiError(404, 'NOT_FOUND', 'Receipt not found.');
        const bytes = Uint8Array.from(atob(receipt.data), (c) => c.charCodeAt(0));
        return new Response(new Blob([bytes], { type: receipt.mimeType }), {
          headers: { 'Content-Type': receipt.mimeType },
        });
      },
    ],
    [
      'PATCH',
      new RegExp(`^${BASE}/transactions/([^/]+)$`),
      (url, init) => {
        if (!canWrite()) return forbidden();
        const id = decodeURIComponent(url.pathname.split('/').pop()!);
        const index = state.transactions.findIndex((t) => t.id === id);
        if (index < 0) return apiError(404, 'NOT_FOUND', 'Transaction not found.');
        const body = updateTransactionRequestSchema.safeParse(bodyOf(init));
        if (!body.success) return apiError(400, 'VALIDATION_ERROR', 'The request is invalid.');
        const { currency: _currency, ...fields } = body.data;
        const updated = {
          ...state.transactions[index]!,
          ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)),
          updatedAt: '2026-11-09T10:00:00.000Z',
          updatedBy: ME,
        };
        state.transactions[index] = updated;
        return jsonResponse(updated);
      },
    ],
    [
      'DELETE',
      new RegExp(`^${BASE}/transactions/([^/]+)$`),
      (url) => {
        if (!canWrite()) return forbidden();
        const id = decodeURIComponent(url.pathname.split('/').pop()!);
        const before = state.transactions.length;
        state.transactions = state.transactions.filter((t) => t.id !== id);
        if (state.transactions.length === before) {
          return apiError(404, 'NOT_FOUND', 'Transaction not found.');
        }
        return new Response(null, { status: 204 });
      },
    ],
    [
      'GET',
      new RegExp(`^${BASE}/imports$`),
      () =>
        jsonResponse({
          items: [...state.imports.values()]
            .map((detail) => detail.batch)
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
        }),
    ],
    [
      'POST',
      new RegExp(`^${BASE}/imports$`),
      (url, init) => {
        if (!canWrite()) return forbidden();
        const file = init.body as File;
        const source = url.searchParams.get('source') as ImportSource;
        const fileName = url.searchParams.get('fileName')!;
        const result = options.onUpload?.(file, source, fileName);
        if (!result) throw new Error('No onUpload handler for this test');
        if (result instanceof Response) return result;
        state.imports.set(result.batch.id, result);
        return jsonResponse(result, 201);
      },
    ],
    [
      'GET',
      new RegExp(`^${BASE}/imports/([^/]+)$`),
      (url) => {
        const detail = state.imports.get(decodeURIComponent(url.pathname.split('/').pop()!));
        return detail ? jsonResponse(detail) : apiError(404, 'NOT_FOUND', 'Import not found.');
      },
    ],
    [
      'PUT',
      new RegExp(`^${BASE}/imports/([^/]+)/mapping$`),
      (url, init) => {
        if (!canWrite()) return forbidden();
        const id = url.pathname.split('/').at(-2)!;
        const detail = state.imports.get(id)!;
        const { mapping } = bodyOf(init);
        if (!columnMappingSchema.safeParse(mapping).success) {
          return apiError(400, 'VALIDATION_ERROR', 'The request is invalid.');
        }
        const next = options.onMapping!(detail, mapping);
        state.imports.set(id, next);
        return jsonResponse(next);
      },
    ],
    [
      'POST',
      new RegExp(`^${BASE}/imports/([^/]+)/confirm$`),
      (url, init) => {
        if (!canWrite()) return forbidden();
        const id = url.pathname.split('/').at(-2)!;
        const detail = state.imports.get(id)!;
        if (detail.batch.status !== 'READY') {
          return apiError(409, 'IMPORT_NOT_PENDING', 'This import can no longer change.');
        }
        const body = confirmImportRequestSchema.parse(bodyOf(init) ?? {});
        const next = confirmImport(detail, body.includePossibleDuplicates);
        state.imports.set(id, next);
        return jsonResponse(next);
      },
    ],
    [
      'DELETE',
      new RegExp(`^${BASE}/imports/([^/]+)/transactions$`),
      (url) => {
        if (!canWrite()) return forbidden();
        const id = url.pathname.split('/').at(-2)!;
        if (!state.imports.has(id)) return apiError(404, 'NOT_FOUND', 'Import not found.');
        const before = state.transactions.length;
        state.transactions = state.transactions.filter((t) => t.importBatchId !== id);
        state.imports.delete(id);
        return jsonResponse({ removedTransactions: before - state.transactions.length });
      },
    ],
    [
      'DELETE',
      new RegExp(`^${BASE}/imports/([^/]+)$`),
      (url) => {
        if (!canWrite()) return forbidden();
        const id = url.pathname.split('/').pop()!;
        const detail = state.imports.get(id)!;
        const next: ImportDetail = {
          ...detail,
          batch: { ...detail.batch, status: 'CANCELLED', expiresAt: null },
          columns: [],
          sampleRows: [],
          preview: null,
          missing: [],
          notices: [],
        };
        state.imports.set(id, next);
        return jsonResponse(next);
      },
    ],
  ];

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input), 'http://montra.test');
    const method = init.method ?? 'GET';
    const overridden = state.override?.(method, url, init);
    if (overridden) return overridden;
    const route = routes.find(([m, pattern]) => m === method && pattern.test(url.pathname));
    if (!route) throw new Error(`Unexpected request: ${method} ${url.pathname}${url.search}`);
    return route[2](url, init);
  });
  vi.stubGlobal('fetch', fetchMock);

  return {
    state,
    fetchMock,
    /** Requests made, as "METHOD /path?query". */
    requests: () =>
      fetchMock.mock.calls.map(([input, init]) => `${init?.method ?? 'GET'} ${String(input)}`),
    /** The query of every dashboard request, in order. */
    dashboardQueries: () =>
      fetchMock.mock.calls
        .map(([input]) => new URL(String(input), 'http://montra.test'))
        .filter((url) => url.pathname === `${BASE}/dashboard`)
        .map((url) => Object.fromEntries(url.searchParams)),
    /** The query of every list request, in order. */
    listQueries: () =>
      fetchMock.mock.calls
        .map(([input, init]) => ({ url: new URL(String(input), 'http://montra.test'), init }))
        .filter(
          ({ url, init }) =>
            (init?.method ?? 'GET') === 'GET' && url.pathname === `${BASE}/transactions`,
        )
        .map(({ url }) => Object.fromEntries(url.searchParams)),
    /** Parsed JSON bodies of requests matching method and path suffix. */
    bodies: (method: string, suffix: RegExp) =>
      fetchMock.mock.calls
        .filter(
          ([input, init]) =>
            (init?.method ?? 'GET') === method &&
            suffix.test(new URL(String(input), 'http://montra.test').pathname),
        )
        .map(([, init]) => bodyOf(init!)),
  };
}
