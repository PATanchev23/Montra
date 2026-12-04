import type { ScenarioPresetId, ScenarioRule, TransactionType } from '@montra/shared';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useState, type FormEvent } from 'react';
import { useSimulation } from '../../api/finance';
import { useTransactionCategories } from '../../api/transactions';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { DatePicker } from '../../components/ui/DatePicker';
import { fieldErrorId } from '../../components/ui/fieldIds';
import { Field, Input } from '../../components/ui/Input';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { Select } from '../../components/ui/Select';
import { Sheet } from '../../components/ui/Sheet';
import { Skeleton } from '../../components/ui/States';
import { useMessages } from '../../i18n';
import { amountInputText, parseAmount } from '../../lib/amountInput';
import { cn } from '../../lib/cn';
import { formatDate, money } from '../../lib/format';
import type { ScenarioText } from './describe';
import { simulationMessages } from './messages';

const NONE = '__none__';

interface Values {
  income: string;
  expenses: string;
  category: string;
  categoryChange: string;
  monthly: string;
  oneOffType: TransactionType;
  oneOffAmount: string;
  oneOffDate: string;
}

const valuesFrom = (rule: ScenarioRule): Values => ({
  income: rule.incomeChangePct?.toString() ?? '',
  expenses: rule.expenseChangePct?.toString() ?? '',
  category: rule.category ?? NONE,
  categoryChange: rule.categoryChangePct?.toString() ?? '',
  monthly: amountInputText(rule.monthlyCostCents ?? null),
  oneOffType: rule.oneOffType ?? 'EXPENSE',
  oneOffAmount: amountInputText(rule.oneOffCents ?? null),
  oneOffDate: rule.oneOffDate ?? '',
});

const sameValues = (a: Values, b: Values) =>
  (Object.keys(a) as (keyof Values)[]).every((key) => a[key] === b[key]);

/** A ready-made scenario offered in the form, already described. */
export interface ScenarioSuggestion {
  id: ScenarioPresetId;
  rule: ScenarioRule;
  text: ScenarioText;
}

/** A whole percentage from −100 to 500, typed with or without a sign; empty is no change. */
function parsePercent(text: string): number | undefined | null {
  const compact = text.replace(/\s|%/g, '').replace('−', '-');
  if (compact === '') return undefined;
  if (!/^[-+]?\d+$/.test(compact)) return null;
  const value = Number(compact);
  return value >= -100 && value <= 500 ? value : null;
}

/**
 * The form behind "New scenario": every change is optional and they combine.
 * Suggestions sized to the business fill the form in one click; run as they
 * are, they keep their own name, and once changed they become the user's own.
 */
export function ScenarioBuilderSheet({
  open = true,
  businessId,
  currency,
  initial,
  suggestions,
  onRun,
  onRunSuggestion,
  onOpenChange,
}: {
  /** False while it animates out; its parent unmounts it after. */
  open?: boolean;
  businessId: string;
  currency: string;
  initial: ScenarioRule;
  suggestions: ScenarioSuggestion[];
  onRun: (rule: ScenarioRule) => void;
  onRunSuggestion: (id: ScenarioPresetId) => void;
  onOpenChange: (open: boolean) => void;
}) {
  const m = useMessages(simulationMessages).builder;
  const categories = useTransactionCategories(businessId);
  const [values, setValues] = useState(() => valuesFrom(initial));
  const [errors, setErrors] = useState<Partial<Record<keyof Values, string>>>({});
  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  // The suggestion the form still holds unchanged, if any, and whether it is opened up.
  const chosen = suggestions.find((s) => sameValues(values, valuesFrom(s.rule)));
  const [openId, setOpenId] = useState<ScenarioPresetId | null>(null);
  const suggestionOpen = chosen !== undefined && openId === chosen.id;
  const reduceMotion = useReducedMotion();
  const toggle = (suggestion: ScenarioSuggestion) => {
    if (chosen?.id === suggestion.id && openId === suggestion.id) {
      setOpenId(null);
      return;
    }
    setValues(valuesFrom(suggestion.rule));
    setErrors({});
    setOpenId(suggestion.id);
  };

  function submit(event: FormEvent) {
    event.preventDefault();
    if (chosen) {
      onRunSuggestion(chosen.id);
      return;
    }
    const next: typeof errors = {};
    const rule: ScenarioRule = {};

    const income = parsePercent(values.income);
    if (income === null) next.income = m.wholePercent;
    else if (income) rule.incomeChangePct = income;

    const expenses = parsePercent(values.expenses);
    if (expenses === null) next.expenses = m.wholePercent;
    else if (expenses) rule.expenseChangePct = expenses;

    const categoryChange = parsePercent(values.categoryChange);
    if (categoryChange === null) next.categoryChange = m.wholePercent;
    else if (values.category !== NONE || categoryChange !== undefined) {
      if (values.category === NONE || categoryChange === undefined) {
        next.categoryChange = m.needCategory;
      } else {
        rule.category = values.category;
        rule.categoryChangePct = categoryChange;
      }
    }

    const monthly = parseAmount(values.monthly);
    if (!monthly.ok) next.monthly = monthly.message;
    else if (monthly.cents) rule.monthlyCostCents = monthly.cents;

    const oneOff = parseAmount(values.oneOffAmount);
    if (!oneOff.ok) next.oneOffAmount = oneOff.message;
    else if (oneOff.cents || values.oneOffDate) {
      if (!oneOff.cents || !values.oneOffDate) next.oneOffAmount = m.needOneOff;
      else {
        rule.oneOffType = values.oneOffType;
        rule.oneOffCents = oneOff.cents;
        rule.oneOffDate = values.oneOffDate;
      }
    }

    setErrors(next);
    if (Object.values(next).some(Boolean)) return;
    onRun(rule);
  }

  // A suggestion may name a category before the list has loaded.
  const names = (categories.data?.items ?? []).map((c) => c.name);
  if (values.category !== NONE && !names.includes(values.category)) names.push(values.category);
  const categoryOptions = [
    { value: NONE, label: m.categoryPlaceholder },
    ...names.map((name) => ({ value: name, label: name })),
  ];

  const percentField = (key: 'income' | 'expenses', label: string) => (
    <Field label={label} htmlFor={`scenario-${key}`} hint={m.percentHint} error={errors[key]}>
      <Input
        id={`scenario-${key}`}
        inputMode="numeric"
        autoComplete="off"
        value={values[key]}
        aria-invalid={errors[key] ? true : undefined}
        aria-describedby={errors[key] ? fieldErrorId(`scenario-${key}`) : undefined}
        onChange={(e) => set(key, e.target.value)}
      />
    </Field>
  );

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={m.title}
      description={m.description}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>{m.cancel}</Button>
          <Button type="submit" form="scenario-form" variant="primary">
            {m.run}
          </Button>
        </>
      }
    >
      <form
        id="scenario-form"
        noValidate
        onSubmit={submit}
        className="flex flex-col gap-5 px-6 pt-5 pb-6"
      >
        {suggestions.length > 0 && (
          <section aria-labelledby="scenario-suggested" className="flex flex-col gap-2 pb-2">
            <div>
              <h3 id="scenario-suggested" className="text-body font-medium text-ink">
                {m.suggested}
              </h3>
              <p className="mt-0.5 text-body-sm text-muted">{m.suggestedHint}</p>
            </div>
            <ul className="mt-1 divide-y divide-line overflow-hidden rounded-field border border-line">
              {suggestions.map((s) => (
                <SuggestionRow
                  key={s.id}
                  businessId={businessId}
                  suggestion={s}
                  chosen={chosen?.id === s.id}
                  open={chosen?.id === s.id && openId === s.id}
                  onToggle={() => toggle(s)}
                />
              ))}
            </ul>
          </section>
        )}

        {/* An opened suggestion is the scenario: the fields to build one by hand
            fold away until it is closed again, still holding its figures to adjust. */}
        <AnimatePresence initial={false}>
          {!suggestionOpen && (
            <motion.div
              key="manual"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={reduceMotion ? { duration: 0 } : { duration: 0.32, ease: EASE_OUT }}
              // Room for the fields' focus outlines, which the fold would otherwise clip.
              className="-m-1 overflow-hidden p-1"
            >
              <div className="flex flex-col gap-5">
                <div className="grid gap-4 sm:grid-cols-2">
                  {percentField('income', m.income)}
                  {percentField('expenses', m.expenses)}
                </div>

                <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_120px]">
                  <Field label={m.category} htmlFor="scenario-category">
                    <Select
                      id="scenario-category"
                      label={m.category}
                      value={values.category}
                      onChange={(v) => set('category', v)}
                      className="w-full"
                      options={categoryOptions}
                    />
                  </Field>
                  <Field
                    label={m.categoryChange}
                    htmlFor="scenario-category-change"
                    error={errors.categoryChange}
                  >
                    <Input
                      id="scenario-category-change"
                      inputMode="numeric"
                      autoComplete="off"
                      value={values.categoryChange}
                      aria-invalid={errors.categoryChange ? true : undefined}
                      onChange={(e) => set('categoryChange', e.target.value)}
                    />
                  </Field>
                </div>

                <Field
                  label={m.monthly(currency)}
                  htmlFor="scenario-monthly"
                  hint={m.monthlyHint}
                  error={errors.monthly}
                >
                  <Input
                    id="scenario-monthly"
                    inputMode="decimal"
                    autoComplete="off"
                    value={values.monthly}
                    aria-invalid={errors.monthly ? true : undefined}
                    onChange={(e) => set('monthly', e.target.value)}
                  />
                </Field>

                <fieldset className="flex flex-col gap-3 rounded-control border border-line p-4">
                  <legend className="px-1 text-[13px] font-medium text-ink-2">{m.oneOff}</legend>
                  <SegmentedControl
                    label={m.oneOffType}
                    value={values.oneOffType}
                    onChange={(v) => set('oneOffType', v)}
                    options={[
                      { value: 'EXPENSE', label: m.out },
                      { value: 'INCOME', label: m.in },
                    ]}
                  />
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field
                      label={m.oneOffAmount(currency)}
                      htmlFor="scenario-one-off"
                      error={errors.oneOffAmount}
                    >
                      <Input
                        id="scenario-one-off"
                        inputMode="decimal"
                        autoComplete="off"
                        value={values.oneOffAmount}
                        aria-invalid={errors.oneOffAmount ? true : undefined}
                        onChange={(e) => set('oneOffAmount', e.target.value)}
                      />
                    </Field>
                    <Field label={m.oneOffDate} htmlFor="scenario-one-off-date">
                      <DatePicker
                        id="scenario-one-off-date"
                        value={values.oneOffDate}
                        clearable
                        onChange={(date) => set('oneOffDate', date)}
                      />
                    </Field>
                  </div>
                </fieldset>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </form>
    </Sheet>
  );
}

/** Exponential ease-out: a row opens quickly and settles. */
const EASE_OUT = [0.16, 1, 0.3, 1] as const;

/**
 * One suggestion, as a row of the list: a choice dot, its name and why, and
 * what it would do to the balance in 90 days, worked out by the same
 * simulation the page runs. Opened, it grows in place to the whole reason,
 * what it changes, its balance line against the plan and the figures. The
 * sheet's own Run scenario runs it.
 */
function SuggestionRow({
  businessId,
  suggestion,
  chosen,
  open,
  onToggle,
}: {
  businessId: string;
  suggestion: ScenarioSuggestion;
  /** The form holds this suggestion, unchanged. */
  chosen: boolean;
  open: boolean;
  onToggle: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const m = useMessages(simulationMessages).builder;
  const result = useSimulation(businessId, suggestion.rule);
  const data = result.data;
  const detailsId = `suggestion-${suggestion.id}`;
  const { text } = suggestion;
  const delta = data ? data.scenarioEndCents - data.baselineEndCents : 0;

  return (
    <li className={cn('transition-colors duration-200', open && 'bg-sunken')}>
      <button
        type="button"
        aria-pressed={chosen}
        aria-expanded={open}
        aria-controls={detailsId}
        onClick={onToggle}
        className={cn(
          'grid w-full cursor-pointer grid-cols-[16px_minmax(0,1fr)_auto] items-start gap-x-3 px-4 py-3.5 text-left transition-colors duration-150',
          !open && 'hover:bg-hover',
        )}
      >
        <span
          aria-hidden
          className={cn(
            'mt-[3px] flex size-4 items-center justify-center rounded-full border-[1.5px] transition-colors duration-200',
            chosen ? 'border-accent' : 'border-line-strong',
          )}
        >
          <span
            className={cn(
              'size-2 rounded-full bg-accent transition-[scale,opacity] duration-200 ease-[var(--ease-out-soft)]',
              chosen ? 'scale-100 opacity-100' : 'scale-50 opacity-0',
            )}
          />
        </span>
        <span className="min-w-0">
          <span className="block text-body font-medium text-ink">{text.name}</span>
          <span
            className={cn(
              'mt-0.5 block text-body-sm text-pretty',
              open ? 'text-ink-2' : 'line-clamp-1 text-muted',
            )}
          >
            {text.description}
          </span>
        </span>
        <span className="flex min-w-[4.5rem] flex-col items-end pt-px text-right">
          {data ? (
            <span
              className={cn(
                'tabular text-body font-semibold tracking-[-0.01em]',
                delta < 0 ? 'text-negative' : delta > 0 ? 'text-positive' : 'text-ink',
              )}
            >
              {money(delta, { decimals: 0, sign: 'always', currency: data.currency })}
            </span>
          ) : result.isError ? (
            <span className="text-body text-muted">–</span>
          ) : (
            <Skeleton className="mt-1 h-3.5 w-14" />
          )}
          <span className="mt-0.5 text-caption text-muted">{m.in90}</span>
        </span>
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            id={detailsId}
            key="details"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={reduceMotion ? { duration: 0 } : { duration: 0.32, ease: EASE_OUT }}
            className="overflow-hidden"
          >
            <SuggestionDetails suggestion={suggestion} result={result} />
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  );
}

/** What an opened suggestion changes and what it would do to the next 90 days. */
function SuggestionDetails({
  suggestion,
  result,
}: {
  suggestion: ScenarioSuggestion;
  result: ReturnType<typeof useSimulation>;
}) {
  const t = useMessages(simulationMessages);
  const s$ = t.stats;
  const m = t.builder;
  const data = result.data;

  const fmt = (cents: number, sign: 'auto' | 'always' = 'auto') =>
    money(cents, { decimals: 0, sign, currency: data?.currency });
  const delta = data ? data.scenarioEndCents - data.baselineEndCents : 0;
  const stats = data && [
    {
      label: s$.balanceIn90,
      value: fmt(data.scenarioEndCents),
      hint: m.planWas(fmt(data.baselineEndCents)),
      tone: 'text-ink',
    },
    {
      label: s$.difference,
      value: fmt(delta, 'always'),
      hint: delta < 0 ? s$.less : s$.more,
      tone: delta < 0 ? 'text-negative' : delta > 0 ? 'text-positive' : 'text-ink',
    },
    {
      label: s$.lowest,
      value: fmt(data.scenarioLowCents),
      hint: formatDate(data.scenarioLowDate, 'd MMM yyyy'),
      tone: data.scenarioLowCents < 0 ? 'text-negative' : 'text-ink',
    },
  ];

  return (
    <div className="flex flex-col gap-4 pr-4 pb-4 pl-11">
      {suggestion.text.assumptions.length > 0 && (
        <ul aria-label={m.changes} className="flex flex-wrap gap-1.5">
          {suggestion.text.assumptions.map((a) => (
            <li key={a}>
              <Badge>{a}</Badge>
            </li>
          ))}
        </ul>
      )}

      <section aria-label={m.impact} className="flex flex-col gap-3">
        {result.isError ? (
          <p className="text-body-sm text-ink-2">{m.impactError}</p>
        ) : (
          <>
            {data ? (
              <BalanceLines
                plan={data.baseline}
                scenario={data.projection}
                low={{ cents: data.scenarioLowCents, date: data.scenarioLowDate }}
                label={m.chart(fmt(data.scenarioEndCents), fmt(data.baselineEndCents))}
              />
            ) : (
              <Skeleton className="h-[72px] w-full rounded-control" />
            )}
            <dl
              aria-busy={!stats}
              className="grid grid-cols-3 divide-x divide-line border-t border-line pt-3"
            >
              {(stats ?? [null, null, null]).map((s, i) => (
                <div key={s?.label ?? i} className="min-w-0 px-3 first:pl-0 last:pr-0">
                  {s ? (
                    <>
                      <dt className="truncate text-caption text-muted">{s.label}</dt>
                      <dd
                        className={cn(
                          'tabular mt-1 text-body-lg leading-tight font-semibold tracking-[-0.01em]',
                          s.tone,
                        )}
                      >
                        {s.value}
                      </dd>
                      <dd className="tabular mt-0.5 text-caption text-muted">{s.hint}</dd>
                    </>
                  ) : (
                    <>
                      <Skeleton className="h-3 w-14" />
                      <Skeleton className="mt-2 h-4 w-16" />
                      <Skeleton className="mt-1.5 h-3 w-20" />
                    </>
                  )}
                </div>
              ))}
            </dl>
          </>
        )}
      </section>

      <p className="text-caption text-muted">{m.adjustHint}</p>
    </div>
  );
}

type BalancePoint = { date: string; balanceCents: number };

/**
 * The balance over the next 90 days, week by week: the plan as a dashed grey
 * line and the scenario in ink over it, drawn in as the row opens, with a
 * hollow dot at the scenario's lowest point. The figures beside it carry the
 * numbers; this shows the shape, so it is one labelled picture to a screen
 * reader.
 */
function BalanceLines({
  plan,
  scenario,
  low,
  label,
}: {
  plan: BalancePoint[];
  scenario: BalancePoint[];
  low: { cents: number; date: string };
  label: string;
}) {
  const m = useMessages(simulationMessages).builder;
  const reduceMotion = useReducedMotion();
  const W = 300;
  const H = 72;
  const PAD = 6;
  const values = [...plan, ...scenario].map((p) => p.balanceCents);
  const min = Math.min(...values, low.cents);
  const max = Math.max(...values);
  const span = max - min || 1;
  const count = Math.max(plan.length, scenario.length, 2);
  const x = (i: number) => (i / (count - 1)) * W;
  const y = (cents: number) => PAD + (1 - (cents - min) / span) * (H - PAD * 2);
  const path = (points: BalancePoint[]) =>
    points
      .map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.balanceCents).toFixed(1)}`)
      .join('');
  // The lowest point, at the week it falls in (the nearest drawn point).
  const lowIndex = Math.max(
    0,
    scenario.findIndex((p) => p.date >= low.date),
  );
  const zero = min < 0 && max > 0 ? y(0) : null;

  return (
    <figure className="flex flex-col gap-2">
      <div className="relative h-[72px]">
        <svg
          role="img"
          aria-label={label}
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          className="absolute inset-0 size-full overflow-visible"
        >
          {zero !== null && (
            <line
              x1={0}
              x2={W}
              y1={zero}
              y2={zero}
              className="stroke-line-strong"
              strokeDasharray="2 3"
              vectorEffect="non-scaling-stroke"
            />
          )}
          <path
            d={path(plan)}
            fill="none"
            className="stroke-chart-2"
            strokeWidth={1.5}
            strokeDasharray="4 3"
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
          <motion.path
            d={path(scenario)}
            fill="none"
            className="stroke-chart-1"
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            initial={reduceMotion ? false : { pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.7, delay: 0.12, ease: EASE_OUT }}
          />
        </svg>
        {/* A dot in HTML, so the stretched drawing never turns it into an oval. */}
        {scenario.length > 0 && (
          <motion.span
            aria-hidden
            className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-chart-1 bg-sunken"
            style={{
              left: `${(x(lowIndex) / W) * 100}%`,
              top: `${(y(low.cents) / H) * 100}%`,
            }}
            initial={reduceMotion ? false : { opacity: 0, scale: 0.4 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.3, delay: 0.7, ease: EASE_OUT }}
          />
        )}
      </div>
      <figcaption aria-hidden className="flex items-center gap-4 text-caption text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-3 rounded-full bg-chart-1" />
          {m.scenarioLine}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <svg aria-hidden width={14} height={2} className="overflow-visible">
            <line
              x1={0}
              x2={14}
              y1={1}
              y2={1}
              className="stroke-chart-2"
              strokeWidth={1.5}
              strokeDasharray="4 3"
            />
          </svg>
          {m.planLine}
        </span>
      </figcaption>
    </figure>
  );
}
