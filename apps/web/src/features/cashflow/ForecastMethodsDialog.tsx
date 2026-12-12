import type { ForecastCategory, ForecastMethod } from '@montra/shared';
import { X } from 'lucide-react';
import { Dialog } from 'radix-ui';
import { useId, useState, type KeyboardEvent } from 'react';
import { errorMessage } from '../../api/client';
import { useForecastMethods, useUpdateForecastMethod } from '../../api/finance';
import { useMessages } from '../../i18n';
import { common } from '../../i18n/common';
import { amountInputText, parseAmount } from '../../lib/amountInput';
import { money } from '../../lib/format';
import { cashFlowMessages } from './messages';

/**
 * How the forecast projects each category it spreads (those that neither
 * repeat monthly nor arrive as payouts). Each row says what the category
 * averages, lets the owner or accountant pick a method, and shows what the
 * forecast now expects over the next 30 days. A change is saved as soon as it
 * is made: the method when it is picked, a value when its field is left.
 */
export function ForecastMethodsDialog({
  open,
  businessId,
  canEdit,
  onOpenChange,
}: {
  open: boolean;
  businessId: string;
  canEdit: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const m = useMessages(cashFlowMessages).methods;
  const c = useMessages(common);
  const { data, isError, refetch } = useForecastMethods(businessId, open);
  const groups = [
    { title: m.income, rows: data?.categories.filter((row) => row.type === 'INCOME') ?? [] },
    { title: m.expenses, rows: data?.categories.filter((row) => row.type === 'EXPENSE') ?? [] },
  ].filter((group) => group.rows.length > 0);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-overlay data-[state=closed]:animate-[fade-out_120ms_ease-in_forwards] data-[state=open]:animate-[fade-in_160ms_ease-out]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-[60] flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-[40rem] -translate-x-1/2 -translate-y-1/2 flex-col overflow-y-auto rounded-panel border border-line bg-raised shadow-pop outline-none data-[state=closed]:animate-[pop-out_120ms_ease-in_forwards] data-[state=open]:animate-[pop-in_160ms_var(--ease-out-soft)]">
          <header className="flex items-start justify-between gap-4 px-6 pt-5">
            <div className="min-w-0">
              <Dialog.Title className="text-title text-ink">{m.title}</Dialog.Title>
              <Dialog.Description className="mt-0.5 text-body-sm text-muted">
                {m.description}
              </Dialog.Description>
            </div>
            <Dialog.Close
              aria-label={c.close}
              className="-mr-2 flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-control text-muted transition-colors hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
            >
              <X className="size-4" strokeWidth={2} />
            </Dialog.Close>
          </header>

          <div className="flex flex-col gap-6 px-6 pt-5 pb-6">
            {!canEdit && <p className="text-body-sm text-muted">{m.viewOnly}</p>}
            {isError ? (
              <p className="text-body-sm text-negative">
                {m.loadError}{' '}
                <button type="button" className="underline" onClick={() => refetch()}>
                  {m.retry}
                </button>
              </p>
            ) : data && groups.length === 0 ? (
              <p className="text-body-sm text-muted">{m.empty}</p>
            ) : (
              groups.map((group) => (
                <section key={group.title} aria-label={group.title}>
                  <h3 className="mb-1 text-caption font-medium text-muted">{group.title}</h3>
                  <ul className="divide-y divide-line-soft">
                    {group.rows.map((row) => (
                      <MethodRow
                        key={`${row.type}|${row.category}|${row.method}|${row.value}`}
                        row={row}
                        currency={data!.currency}
                        businessId={businessId}
                        canEdit={canEdit}
                      />
                    ))}
                  </ul>
                </section>
              ))
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Whole percent from basis points, and back: 250 → "2.5". */
const percentText = (bp: number | null) => (bp === null ? '' : String(bp / 100));

/** What a value field holds for a method, as typed. */
function valueText(row: ForecastCategory): string {
  if (row.method === 'fixed') return amountInputText(row.value);
  if (row.method === 'revenueShare') return percentText(row.value);
  if (row.method === 'lastYear') return row.value === null ? '' : String(row.value);
  return '';
}

function MethodRow({
  row,
  currency,
  businessId,
  canEdit,
}: {
  row: ForecastCategory;
  currency: string;
  businessId: string;
  canEdit: boolean;
}) {
  const m = useMessages(cashFlowMessages).methods;
  const save = useUpdateForecastMethod(businessId);
  const [text, setText] = useState(valueText(row));
  const [error, setError] = useState<string | null>(null);
  const selectId = useId();
  const valueId = useId();
  const fmt = (cents: number) => money(cents, { decimals: 0, currency });

  function send(method: ForecastMethod, value: number | null) {
    setError(null);
    save.mutate(
      { type: row.type, category: row.category, method, value },
      { onError: (err) => setError(errorMessage(err, m.saveFailed)) },
    );
  }

  function choose(method: ForecastMethod) {
    // A fixed amount starts from what the category averages, in whole units.
    send(method, method === 'fixed' ? Math.round(row.averageMonthlyCents / 100) * 100 : null);
  }

  /** The value as typed, in the unit the method stores; undefined when it cannot be read. */
  function parsed(): number | null | undefined {
    const compact = text.replace(/\s/g, '').replace(',', '.');
    if (row.method === 'fixed') {
      const amount = parseAmount(text);
      if (!amount.ok || amount.cents === null) return undefined;
      return amount.cents;
    }
    if (compact === '') return null;
    const number = Number(compact.replace('%', ''));
    if (!Number.isFinite(number)) return undefined;
    if (row.method === 'revenueShare') {
      const bp = Math.round(number * 100);
      return bp >= 0 && bp <= 10_000 ? bp : undefined;
    }
    const pct = Math.round(number);
    return pct >= -90 && pct <= 500 ? pct : undefined;
  }

  function commit() {
    if (text === valueText(row)) return;
    const value = parsed();
    if (value === undefined) {
      setError(row.method === 'fixed' ? m.amountInvalid : m.percentInvalid);
      return;
    }
    send(row.method, value);
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commit();
    }
  };

  const valueLabel =
    row.method === 'fixed'
      ? m.amountLabel(row.category, currency)
      : row.method === 'revenueShare'
        ? m.shareLabel(row.category)
        : m.growthLabel(row.category);
  const placeholder =
    row.method === 'revenueShare'
      ? percentText(row.suggestedShareBp)
      : row.method === 'lastYear' && row.suggestedGrowthPct !== null
        ? String(row.suggestedGrowthPct)
        : row.method === 'lastYear'
          ? '0'
          : undefined;
  const hint =
    row.method === 'revenueShare'
      ? m.shareHint(row.suggestedShareBp === null ? null : percentText(row.suggestedShareBp))
      : row.method === 'lastYear'
        ? row.lastYearAvailable
          ? m.growthHint(row.suggestedGrowthPct)
          : m.lastYearMissing
        : null;

  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <p className="truncate text-body-sm font-medium text-ink">{row.category}</p>
        <p className="mt-0.5 text-caption text-muted tabular">
          {m.averageNote(fmt(row.averageMonthlyCents))}
        </p>
        <p className="mt-0.5 text-caption text-ink-2 tabular">{m.next(fmt(row.nextDaysCents))}</p>
      </div>
      <div className="flex shrink-0 flex-col gap-2 sm:w-64">
        <label htmlFor={selectId} className="sr-only">
          {m.methodLabel(row.category)}
        </label>
        <select
          id={selectId}
          value={row.method}
          disabled={!canEdit || save.isPending}
          onChange={(event) => choose(event.target.value as ForecastMethod)}
          className="h-9 w-full cursor-pointer rounded-control border border-control bg-raised px-2.5 text-body-sm text-ink transition-colors hover:border-ink-2 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <option value="average">{m.options.average}</option>
          <option value="lastYear" disabled={!row.lastYearAvailable && row.method !== 'lastYear'}>
            {row.lastYearAvailable ? m.options.lastYear : m.options.lastYearUnavailable}
          </option>
          {row.type === 'EXPENSE' && <option value="revenueShare">{m.options.revenueShare}</option>}
          <option value="fixed">{m.options.fixed}</option>
        </select>
        {row.method === 'average' && error && <p className="text-caption text-negative">{error}</p>}
        {row.method !== 'average' && (
          <div>
            <label htmlFor={valueId} className="text-caption text-muted">
              {valueLabel}
            </label>
            <input
              id={valueId}
              inputMode="decimal"
              autoComplete="off"
              value={text}
              placeholder={placeholder}
              disabled={!canEdit}
              aria-invalid={error ? true : undefined}
              onChange={(event) => {
                setText(event.target.value);
                setError(null);
              }}
              onBlur={commit}
              onKeyDown={onKeyDown}
              className="mt-1 h-9 w-full rounded-control border border-control bg-raised px-2.5 text-body-sm text-ink tabular transition-colors hover:border-ink-2 aria-invalid:border-negative disabled:opacity-60"
            />
            {error ? (
              <p className="mt-1 text-caption text-negative">{error}</p>
            ) : (
              hint && <p className="mt-1 text-caption text-muted">{hint}</p>
            )}
          </div>
        )}
      </div>
    </li>
  );
}
