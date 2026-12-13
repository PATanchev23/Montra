import type { CashFlowResponse } from '@montra/shared';
import { X } from 'lucide-react';
import { Dialog } from 'radix-ui';
import { useState, type FormEvent } from 'react';
import { errorMessage } from '../../api/client';
import { useUpdateVatSettings } from '../../api/finance';
import { Button } from '../../components/ui/Button';
import { Switch } from '../../components/ui/Switch';
import { useMessages } from '../../i18n';
import { common } from '../../i18n/common';
import { amountInputText, parseAmount } from '../../lib/amountInput';
import { cn } from '../../lib/cn';
import { formatDate, money } from '../../lib/format';
import { showToast } from '../../stores/toasts';
import { currencySymbol } from '../onboarding/options';
import { cashFlowMessages } from './messages';

/**
 * What the VAT threshold counts: whether the business is registered (then the
 * tracker is off), its sales from before the records start, and which income
 * categories are sales. Viewers see the same, read-only.
 *
 * Mounted only while open (and while it animates out), so every opening
 * starts from the saved values.
 */
export function VatSettingsDialog({
  open = true,
  businessId,
  data,
  canEdit,
  onOpenChange,
}: {
  open?: boolean;
  businessId: string;
  data: CashFlowResponse;
  canEdit: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const m = useMessages(cashFlowMessages).vat.dialog;
  const c = useMessages(common);
  const save = useUpdateVatSettings(businessId);
  const vat = data.vat;
  const year = vat?.year ?? Number(data.today.slice(0, 4));
  const [registered, setRegistered] = useState(data.vatRegistered);
  // The saved figure, even a 0 and even while registered (then the tracker sends no `vat`).
  const saved = data.vatOpening;
  const [openingText, setOpeningText] = useState(
    amountInputText(saved && saved.year === year ? saved.cents : null),
  );
  const [counted, setCounted] = useState(
    () => new Map((vat?.categories ?? []).map((cat) => [cat.category, cat.counted])),
  );
  const [error, setError] = useState<string>();
  const showOpening = vat !== null && vat.recordsStart > `${vat.year}-01-01`;
  const fmt = (cents: number) => money(cents, { decimals: 0, currency: data.currency });

  function close(next: boolean) {
    if (!save.isPending) onOpenChange(next);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!canEdit) return;
    const opening = parseAmount(openingText);
    if (!opening.ok) {
      setError(opening.message);
      return;
    }
    save.mutate(
      {
        registered,
        // A field not shown keeps what was saved.
        opening: !showOpening
          ? saved
          : opening.cents !== null
            ? { year, cents: opening.cents }
            : null,
        categories: [...counted.entries()].map(([category, isCounted]) => ({
          category,
          counted: isCounted,
        })),
      },
      {
        onSuccess: () => {
          showToast({ tone: 'positive', title: m.saved });
          onOpenChange(false);
        },
      },
    );
  }

  return (
    <Dialog.Root open={open} onOpenChange={close}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-overlay data-[state=closed]:animate-[fade-out_120ms_ease-in_forwards] data-[state=open]:animate-[fade-in_160ms_ease-out]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-[60] flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-[28rem] -translate-x-1/2 -translate-y-1/2 flex-col overflow-y-auto rounded-panel border border-line bg-raised shadow-pop outline-none data-[state=closed]:animate-[pop-out_120ms_ease-in_forwards] data-[state=open]:animate-[pop-in_160ms_var(--ease-out-soft)]">
          <form noValidate onSubmit={submit} aria-busy={save.isPending}>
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

            {!canEdit && <p className="mx-6 mt-4 text-body-sm text-muted">{m.viewOnly}</p>}

            <div className="mx-6 mt-5 flex items-start justify-between gap-4">
              <div>
                <label htmlFor="vat-registered" className="text-body-sm font-medium text-ink-2">
                  {m.registered}
                </label>
                <p className="mt-0.5 text-body-sm text-muted">{m.registeredHint}</p>
              </div>
              <Switch
                id="vat-registered"
                label={m.registered}
                checked={registered}
                disabled={!canEdit}
                onCheckedChange={setRegistered}
              />
            </div>

            {!registered && showOpening && (
              <div className="mx-6 mt-5 border-t border-line pt-5">
                <label htmlFor="vat-opening" className="text-body-sm font-medium text-ink-2">
                  {m.opening(year, data.currency)}
                </label>
                <div
                  className={cn(
                    'mt-1.5 flex h-9 w-44 items-center gap-2 rounded-control border bg-raised px-3 transition-colors',
                    error ? 'border-negative' : 'border-control hover:border-ink-2',
                  )}
                >
                  <span aria-hidden className="text-body-sm text-muted tabular">
                    {currencySymbol(data.currency)}
                  </span>
                  <input
                    id="vat-opening"
                    inputMode="decimal"
                    autoComplete="off"
                    value={openingText}
                    disabled={!canEdit}
                    placeholder="0"
                    aria-invalid={error ? true : undefined}
                    aria-describedby="vat-opening-note"
                    onChange={(e) => {
                      setOpeningText(e.target.value);
                      setError(undefined);
                    }}
                    className="tabular min-w-0 flex-1 bg-transparent text-body-sm text-ink placeholder:text-muted focus:outline-none"
                  />
                </div>
                <p
                  id="vat-opening-note"
                  aria-live="polite"
                  className={cn('mt-2 text-body-sm', error ? 'text-negative' : 'text-muted')}
                >
                  {error ?? m.openingHint(formatDate(vat.recordsStart, 'd MMM'))}
                </p>
              </div>
            )}

            {!registered && (
              <fieldset className="mx-6 mt-5 border-t border-line pt-5">
                <legend className="text-body-sm font-medium text-ink-2">{m.categories}</legend>
                <p className="mt-0.5 text-body-sm text-muted">{m.categoriesHint}</p>
                {(vat?.categories ?? []).length === 0 ? (
                  <p className="mt-3 text-body-sm text-muted">{m.noCategories}</p>
                ) : (
                  <ul className="mt-3 flex flex-col gap-2">
                    {vat!.categories.map((cat) => (
                      <li key={cat.category}>
                        <label className="flex items-center gap-2 text-body-sm text-ink-2">
                          <input
                            type="checkbox"
                            checked={counted.get(cat.category) ?? cat.counted}
                            disabled={!canEdit}
                            onChange={(e) =>
                              setCounted((current) =>
                                new Map(current).set(cat.category, e.target.checked),
                              )
                            }
                            className="size-4 accent-[var(--color-accent)]"
                          />
                          <span className="text-ink">{cat.category}</span>
                          <span className="tabular text-muted">{fmt(cat.totalCents)}</span>
                          {!cat.defaultCounted && (
                            <span className="text-caption text-muted">· {m.notSale}</span>
                          )}
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
              </fieldset>
            )}

            {save.error && (
              <p role="alert" className="mx-6 mt-5 text-body-sm text-negative">
                {errorMessage(save.error)}
              </p>
            )}

            <footer className="mt-6 flex items-center justify-end gap-2 border-t border-line bg-sunken/60 px-6 py-4">
              {canEdit ? (
                <>
                  <Button disabled={save.isPending} onClick={() => close(false)}>
                    {m.cancel}
                  </Button>
                  <Button type="submit" variant="primary" disabled={save.isPending}>
                    {save.isPending ? m.saving : m.save}
                  </Button>
                </>
              ) : (
                <Button onClick={() => close(false)}>{m.close}</Button>
              )}
            </footer>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
