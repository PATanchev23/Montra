import type { CashFlowResponse } from '@montra/shared';
import { Badge, type Tone } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Panel, PanelHeader } from '../../components/ui/Panel';
import { useMessages } from '../../i18n';
import { cn } from '../../lib/cn';
import { formatDate, money } from '../../lib/format';
import { cashFlowMessages } from './messages';
import { vatTone } from './vatTone';

const BAR: Record<Tone, string> = {
  neutral: 'bg-ink-2',
  positive: 'bg-positive',
  negative: 'bg-negative',
  warning: 'bg-warning',
  accent: 'bg-accent',
  analytic: 'bg-accent',
};

/**
 * The VAT registration threshold: how much of it this year's counted income
 * has used, how current that is, and what comes next. For a business
 * registered for VAT, one line saying the tracker is off. Nothing for a
 * business the tracker does not apply to (not in euro, no transactions).
 */
export function VatPanel({ data, onChange }: { data: CashFlowResponse; onChange: () => void }) {
  const t = useMessages(cashFlowMessages).vat;
  const fmt = (cents: number) => money(cents, { decimals: 0, currency: data.currency });
  const day = (iso: string) => formatDate(iso, 'd MMM');

  if (data.vatRegistered) {
    return (
      <Panel id="vat" className="scroll-mt-6 px-5 py-4 sm:px-6" aria-label={t.registered}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-body-sm text-ink-2">{t.registered}</p>
          <Button size="sm" variant="ghost" onClick={onChange}>
            {t.change}
          </Button>
        </div>
      </Panel>
    );
  }
  const vat = data.vat;
  if (!vat) return null;

  const tone = vatTone(vat.level);
  const left = vat.categories.filter((c) => !c.counted).map((c) => c.category);
  const next =
    vat.level === 'crossed'
      ? vat.crossedDate === null || vat.deadlineDate === null
        ? t.beforeRecords
        : vat.deadlineDate < data.today
          ? t.overdue(day(vat.crossedDate), day(vat.deadlineDate))
          : t.crossed(day(vat.crossedDate), day(vat.deadlineDate))
      : vat.level === 'maybe-crossed'
        ? t.maybe(day(vat.asOf), day(vat.forecastDate!))
        : vat.level === 'forecast'
          ? t.forecast(day(vat.forecastDate!))
          : null;

  return (
    <Panel id="vat" className="scroll-mt-6 p-5 sm:p-6" aria-labelledby="vat-heading">
      <PanelHeader id="vat-heading" title={t.title(vat.year)} description={t.description} />
      <div className="mt-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="tabular text-figure-sm text-ink">
          {t.of(fmt(vat.countedCents), fmt(vat.thresholdCents))}
        </p>
        <Badge tone={tone}>{t.used(vat.percent)}</Badge>
      </div>
      <div
        role="presentation"
        className="mt-3 h-2 overflow-hidden rounded-full bg-sunken"
        aria-hidden
      >
        <div
          className={cn('h-full rounded-full', BAR[tone])}
          style={{ width: `${Math.min(100, vat.percent)}%` }}
        />
      </div>
      <p className="tabular mt-3 text-body-sm text-muted">
        {t.asOf(day(vat.asOf), fmt(vat.leftCents))}
      </p>
      {next && (
        <p
          role="note"
          className={cn(
            'mt-3 rounded-control border px-3.5 py-2.5 text-body-sm text-ink-2',
            tone === 'negative'
              ? 'border-negative/30 bg-negative-soft/40'
              : 'border-warning/30 bg-warning-soft/40',
          )}
        >
          {next}
        </p>
      )}
      {vat.incomplete && (
        <p className="mt-3 text-body-sm text-ink-2">
          {t.incomplete(day(vat.recordsStart))}{' '}
          <button
            type="button"
            onClick={onChange}
            className="cursor-pointer font-medium text-ink underline underline-offset-2"
          >
            {t.addEarlier}
          </button>
        </p>
      )}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <p className="text-body-sm text-ink-2">
          {left.length === 0 ? t.countedAll : t.countedExcept(left.join(', '))}
        </p>
        <Button size="sm" onClick={onChange}>
          {t.change}
        </Button>
      </div>
    </Panel>
  );
}
