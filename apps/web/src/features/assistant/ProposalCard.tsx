import type { AssistantAction, CashSettingsRequest, ScenarioRule } from '@montra/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Check, Loader2 } from 'lucide-react';
import { Link } from 'react-router';
import { errorMessage } from '../../api/client';
import {
  budgetsQuery,
  cashFlowQuery,
  ruleQuery,
  useUpdateBudgets,
  useUpdateCashSettings,
} from '../../api/finance';
import {
  useCreateTransaction,
  useDeleteTransaction,
  useUpdateTransaction,
} from '../../api/transactions';
import { Button } from '../../components/ui/Button';
import { useMessages, type Translation } from '../../i18n';
import { cn } from '../../lib/cn';
import { formatDate, money } from '../../lib/format';
import { useUiStore } from '../../stores/ui';
import { assistantMessages } from './messages';
import { useAssistantStore, type Proposal, type ProposalBefore } from './store';

type M = Translation<(typeof assistantMessages)['en']>;

/** Where the reader can see a change once it is made. */
function linkFor(action: AssistantAction, m: M): { to: string; label: string } {
  switch (action.kind) {
    case 'set_budgets':
      return { to: '/budgets', label: m.proposal.open.budgets };
    case 'add_transaction':
    case 'update_transaction':
    case 'delete_transaction': {
      const description =
        action.kind === 'add_transaction'
          ? action.transaction.description
          : action.kind === 'update_transaction'
            ? (action.changes.description ?? action.target.description)
            : null;
      return {
        to: description
          ? `/transactions?q=${encodeURIComponent(description)}&range=all`
          : '/transactions',
        label: m.proposal.open.transactions,
      };
    }
    case 'update_cash_settings':
      return { to: '/cash-flow', label: m.proposal.open.cashFlow };
    case 'create_scenario':
      return {
        to: `/simulations?scenario=custom&${ruleQuery(action.rule)}`,
        label: m.proposal.open.scenario,
      };
  }
}

/**
 * Makes a proposed change through the same endpoints (and hooks) the pages
 * use, so the API checks the role and the values again. Budgets and the cash
 * settings are read fresh first: their endpoints replace the whole set, and
 * the change must not undo an edit made since it was proposed.
 */
function useApply(businessId: string) {
  const queryClient = useQueryClient();
  const updateBudgets = useUpdateBudgets(businessId);
  const updateCashSettings = useUpdateCashSettings(businessId);
  const createTransaction = useCreateTransaction(businessId);
  const updateTransaction = useUpdateTransaction(businessId);
  const deleteTransaction = useDeleteTransaction(businessId);
  const saveCustomScenario = useUiStore((s) => s.saveCustomScenario);

  return async (action: AssistantAction) => {
    switch (action.kind) {
      case 'set_budgets': {
        const current = await queryClient.fetchQuery({
          ...budgetsQuery(businessId, undefined),
          staleTime: 0,
        });
        const limits = new Map(
          current.categories
            .filter((c) => c.limitCents !== null)
            .map((c) => [
              c.category.toLocaleLowerCase('en'),
              { category: c.category, limitCents: c.limitCents! },
            ]),
        );
        for (const change of action.changes) {
          const key = change.category.trim().toLocaleLowerCase('en');
          if (change.limitCents === null) limits.delete(key);
          else
            limits.set(key, {
              // An existing budget keeps its spelling.
              category: limits.get(key)?.category ?? change.category.trim(),
              limitCents: change.limitCents,
            });
        }
        await updateBudgets.mutateAsync({ limits: [...limits.values()] });
        return;
      }
      case 'add_transaction':
        await createTransaction.mutateAsync({
          ...action.transaction,
          ...(action.receiptId && { receiptId: action.receiptId }),
        });
        return;
      case 'update_transaction':
        await updateTransaction.mutateAsync({ id: action.target.id, changes: action.changes });
        return;
      case 'delete_transaction':
        await deleteTransaction.mutateAsync(action.target.id);
        return;
      case 'update_cash_settings': {
        const { settings } = await queryClient.fetchQuery({
          ...cashFlowQuery(businessId),
          staleTime: 0,
        });
        const balanceChanges = action.balanceCents !== undefined;
        const request: CashSettingsRequest = {
          balanceCents: balanceChanges ? action.balanceCents! : settings.balanceCents,
          // A new balance is as of the day given (today when none); an unchanged one keeps its day.
          balanceDate: balanceChanges ? action.balanceDate : settings.balanceDate,
          lowBalanceThresholdCents:
            action.lowBalanceThresholdCents !== undefined
              ? action.lowBalanceThresholdCents
              : settings.lowBalanceThresholdCents,
        };
        await updateCashSettings.mutateAsync(request);
        return;
      }
      case 'create_scenario':
        saveCustomScenario(businessId, action.rule, action.name);
        return;
    }
  };
}

const pct = (value: number) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value)}%`;

function ruleLines(rule: ScenarioRule, m: M, fmt: (cents: number) => string): string[] {
  const r = m.proposal.rule;
  return [
    rule.incomeChangePct !== undefined && r.income(pct(rule.incomeChangePct)),
    rule.expenseChangePct !== undefined && r.expenses(pct(rule.expenseChangePct)),
    rule.category !== undefined &&
      rule.categoryChangePct !== undefined &&
      r.category(rule.category, pct(rule.categoryChangePct)),
    rule.monthlyCostCents !== undefined && r.monthlyCost(fmt(rule.monthlyCostCents)),
    rule.oneOffCents !== undefined &&
      rule.oneOffDate !== undefined &&
      (rule.oneOffType === 'INCOME' ? r.oneOffIn : r.oneOffOut)(
        fmt(rule.oneOffCents),
        formatDate(rule.oneOffDate),
      ),
  ].filter((line): line is string => typeof line === 'string');
}

/** One row of a change: what it is about, what it is now (when known), and what it becomes. */
function Row({ label, from, to }: { label: string; from?: string; to: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5">
      <dt className="shrink-0 text-body-sm text-ink-2">{label}</dt>
      {/* A long description (from a receipt, say) wraps under itself, inside the card. */}
      <dd className="tabular min-w-0 text-right text-body-sm break-words text-ink">
        {from !== undefined && (
          <>
            <span className="text-muted line-through decoration-1">{from}</span>
            <span className="text-muted"> → </span>
          </>
        )}
        <span className="font-medium">{to}</span>
      </dd>
    </div>
  );
}

function Details({
  action,
  m,
  currency,
  before,
}: {
  action: AssistantAction;
  m: M;
  currency: string;
  /** What the change replaces. */
  before: ProposalBefore;
}) {
  const p = m.proposal;
  const fmt = (cents: number) => money(cents, { currency });
  const type = (t: 'INCOME' | 'EXPENSE') => (t === 'INCOME' ? p.income : p.expense);

  switch (action.kind) {
    case 'set_budgets':
      return (
        <dl className="divide-y divide-line-soft">
          {action.changes.map((c) => {
            const now = before.budgets[c.category.trim().toLocaleLowerCase('en')];
            return (
              <Row
                key={c.category}
                label={c.category}
                from={now !== undefined ? p.perMonth(fmt(now)) : p.noBudget}
                to={c.limitCents === null ? p.removeBudget : p.perMonth(fmt(c.limitCents))}
              />
            );
          })}
        </dl>
      );
    case 'add_transaction': {
      const t = action.transaction;
      return (
        <dl className="divide-y divide-line-soft">
          <Row
            label={t.description}
            to={fmt(t.type === 'EXPENSE' ? -t.amountCents : t.amountCents)}
          />
          <Row label={type(t.type)} to={`${t.category} · ${formatDate(t.date)}`} />
          {action.receiptId && <Row label={m.receipt.attached} to={m.receipt.kept} />}
        </dl>
      );
    }
    case 'update_transaction': {
      const { target, changes } = action;
      const f = p.fields;
      const rows: { label: string; from: string; to: string }[] = [];
      if (changes.description !== undefined)
        rows.push({ label: f.description, from: target.description, to: changes.description });
      if (changes.amountCents !== undefined)
        rows.push({ label: f.amount, from: fmt(target.amountCents), to: fmt(changes.amountCents) });
      if (changes.type !== undefined)
        rows.push({ label: f.type, from: type(target.type), to: type(changes.type) });
      if (changes.category !== undefined)
        rows.push({ label: f.category, from: target.category, to: changes.category });
      if (changes.date !== undefined)
        rows.push({ label: f.date, from: formatDate(target.date), to: formatDate(changes.date) });
      return (
        <>
          <p className="truncate text-body-sm font-medium text-ink" title={target.description}>
            {target.description}
            <span className="font-normal text-muted"> · {formatDate(target.date)}</span>
          </p>
          <dl className="mt-1 divide-y divide-line-soft">
            {rows.map((row, i) => (
              <Row key={i} label={row.label} from={row.from} to={row.to} />
            ))}
          </dl>
        </>
      );
    }
    case 'delete_transaction': {
      const t = action.target;
      return (
        <dl className="divide-y divide-line-soft">
          <Row
            label={t.description}
            to={fmt(t.type === 'EXPENSE' ? -t.amountCents : t.amountCents)}
          />
          <Row label={type(t.type)} to={`${t.category} · ${formatDate(t.date)}`} />
        </dl>
      );
    }
    case 'update_cash_settings': {
      const cash = before.cash;
      return (
        <dl className="divide-y divide-line-soft">
          {action.balanceCents !== undefined && (
            <Row
              label={p.balance}
              from={
                cash === undefined
                  ? undefined
                  : cash.balanceCents === null
                    ? p.notSet
                    : fmt(cash.balanceCents)
              }
              to={
                action.balanceCents === null
                  ? p.notSet
                  : `${fmt(action.balanceCents)}${action.balanceDate ? ` ${p.balanceOn(formatDate(action.balanceDate))}` : ''}`
              }
            />
          )}
          {action.lowBalanceThresholdCents !== undefined && (
            <Row
              label={p.warning}
              from={
                cash === undefined
                  ? undefined
                  : cash.lowBalanceThresholdCents === null
                    ? p.off
                    : fmt(cash.lowBalanceThresholdCents)
              }
              to={
                action.lowBalanceThresholdCents === null
                  ? p.off
                  : fmt(action.lowBalanceThresholdCents)
              }
            />
          )}
        </dl>
      );
    }
    case 'create_scenario':
      return (
        <>
          <p className="text-body-sm font-medium text-ink">{action.name}</p>
          <ul className="mt-1 space-y-0.5">
            {ruleLines(action.rule, m, fmt).map((line) => (
              <li key={line} className="text-body-sm text-ink-2">
                {line}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-caption text-muted">
            {before.customExists ? p.replacesScenario : p.savesScenario}
          </p>
        </>
      );
  }
}

const TITLE: Record<AssistantAction['kind'], keyof M['proposal']> = {
  set_budgets: 'setBudgets',
  add_transaction: 'addTransaction',
  update_transaction: 'updateTransaction',
  delete_transaction: 'deleteTransaction',
  update_cash_settings: 'cashSettings',
  create_scenario: 'scenario',
};

/**
 * A change the assistant proposed, waiting for the reader: what it would
 * change, and Apply or Dismiss. Nothing happens until Apply; then the link
 * opens the page where the change shows.
 */
export function ProposalCard({
  messageId,
  proposal,
  businessId,
  currency,
  budgets,
  cash,
  onNavigate,
}: {
  messageId: string;
  proposal: Proposal;
  businessId: string;
  currency: string;
  /** Today's limits by lower-case category, to show what a change replaces. */
  budgets: Map<string, number>;
  /** Today's bank balance and warning level, once loaded. */
  cash?: ProposalBefore['cash'];
  /** Called as the reader follows the link (the panel closes on small screens). */
  onNavigate?: () => void;
}) {
  const m = useMessages(assistantMessages);
  const p = m.proposal;
  const setProposal = useAssistantStore((s) => s.setProposal);
  const customExists = useUiStore((s) => !!s.scenarios[businessId]?.custom);
  const apply = useApply(businessId);
  const { action, status } = proposal;
  const link = linkFor(action, m);
  const today: ProposalBefore = { budgets: Object.fromEntries(budgets), cash, customExists };
  // Once Apply is pressed, the card keeps what it replaced; today's values would be the new ones.
  const before =
    (status === 'applying' || status === 'applied') && proposal.before ? proposal.before : today;

  const run = async () => {
    setProposal(messageId, proposal.id, 'applying', { before: today });
    try {
      await apply(action);
      setProposal(messageId, proposal.id, 'applied');
    } catch (err) {
      setProposal(messageId, proposal.id, 'failed', { error: errorMessage(err) });
    }
  };

  return (
    <section
      aria-label={`${p.label}: ${p[TITLE[action.kind]] as string}`}
      className={cn(
        'rounded-[14px] border bg-raised px-4 py-3.5 transition-opacity duration-200',
        status === 'dismissed' ? 'border-line-soft opacity-60' : 'border-line',
      )}
    >
      <p className="text-caption font-medium text-muted">{p.label}</p>
      <h4 className="mt-0.5 text-body font-semibold text-ink">{p[TITLE[action.kind]] as string}</h4>
      <div className="mt-2">
        <Details action={action} m={m} currency={currency} before={before} />
      </div>

      {status === 'failed' && proposal.error && (
        <p role="alert" className="mt-2 text-body-sm text-negative">
          {p.failed} {proposal.error}
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {status === 'applied' ? (
          <>
            <span className="inline-flex items-center gap-1.5 text-body-sm font-medium text-ink">
              <Check aria-hidden className="size-4" strokeWidth={2.25} />
              {p.applied}
            </span>
            <Button asChild size="sm" variant="secondary">
              <Link to={link.to} onClick={onNavigate}>
                {link.label}
              </Link>
            </Button>
          </>
        ) : status === 'dismissed' ? (
          <span className="text-body-sm text-muted">{p.dismissed}</span>
        ) : (
          <>
            <Button
              size="sm"
              variant="primary"
              onClick={() => void run()}
              disabled={status === 'applying'}
            >
              {status === 'applying' && <Loader2 aria-hidden className="animate-spin" />}
              {status === 'applying' ? p.applying : status === 'failed' ? p.retry : p.apply}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setProposal(messageId, proposal.id, 'dismissed')}
              disabled={status === 'applying'}
            >
              {p.dismiss}
            </Button>
          </>
        )}
      </div>
    </section>
  );
}
