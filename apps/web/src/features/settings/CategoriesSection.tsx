import type { TransactionCategory, TransactionType } from '@montra/shared';
import { Trash2 } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import {
  useCategoryRules,
  useCreateCategoryRule,
  useDeleteCategoryRule,
  useMergeCategories,
} from '../../api/categories';
import { errorMessage } from '../../api/client';
import { useTransactionCategories } from '../../api/transactions';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { useMessages } from '../../i18n';
import { showToast } from '../../stores/toasts';
import { settingsMessages } from './messages';

/**
 * Settings → Categories. Names that look like one category ("Shipping",
 * "shipping costs") are offered to merge under the one used most, and rules
 * file every import by what its description mentions. Viewers see both
 * without the means to change them.
 */
export function CategoriesSection({
  businessId,
  canEdit,
}: {
  businessId: string;
  canEdit: boolean;
}) {
  const m = useMessages(settingsMessages).categories;
  return (
    <div className="flex flex-col gap-6">
      {!canEdit && <p className="text-[13px] text-muted">{m.viewOnly}</p>}
      <SimilarCategories businessId={businessId} canEdit={canEdit} />
      <Rules businessId={businessId} canEdit={canEdit} />
    </div>
  );
}

const used = (c: TransactionCategory | undefined) => (c ? c.incomeCount + c.expenseCount : 0);

function SimilarCategories({ businessId, canEdit }: { businessId: string; canEdit: boolean }) {
  const m = useMessages(settingsMessages).categories;
  const { data } = useTransactionCategories(businessId);
  const merge = useMergeCategories(businessId);
  const byName = new Map(data?.items.map((item) => [item.name, item]));
  // The group being confirmed: which names go, and the one kept.
  const [pending, setPending] = useState<{
    names: string[];
    ticked: string[];
    into: string;
  } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const keepId = useId();
  // The name used most stays unless the owner picks another; ties keep the first.
  const mostUsed = (names: string[]) =>
    names.reduce((best, name) => (used(byName.get(name)) > used(byName.get(best)) ? name : best));

  function confirm() {
    if (!pending) return;
    if (pending.ticked.length < 2) {
      setProblem(m.mergeTooFew);
      return;
    }
    const { ticked, into } = pending;
    merge.mutate(
      { from: ticked, into },
      {
        onSuccess: ({ updated }) => {
          setPending(null);
          showToast({ tone: 'positive', title: m.merged(updated, into) });
        },
        onError: (err) => setProblem(errorMessage(err, m.failed)),
      },
    );
  }

  function toggle(name: string, on: boolean) {
    setPending((p) => {
      if (!p) return p;
      const ticked = p.names.filter((n) => (n === name ? on : p.ticked.includes(n)));
      const into = ticked.includes(p.into) ? p.into : (ticked[0] ?? p.into);
      return { ...p, ticked, into };
    });
  }

  if (!data) return null;
  return (
    <section aria-labelledby="similar-categories">
      <h3 id="similar-categories" className="text-[14px] font-medium text-ink">
        {m.similarTitle}
      </h3>
      {data.similar.length === 0 ? (
        <p className="mt-1 text-[13px] text-muted">{m.similarNone}</p>
      ) : (
        <ul className="mt-2 flex flex-col divide-y divide-line-soft">
          {data.similar.map((names) => {
            const into = mostUsed(names);
            return (
              <li
                key={names.join('|')}
                role="group"
                aria-label={names.join(', ')}
                className="flex flex-wrap items-center justify-between gap-3 py-2.5"
              >
                <p className="min-w-0 text-[13px] text-ink-2">
                  {names.map((name, i) => (
                    <span key={name}>
                      {i > 0 && <span className="text-muted"> · </span>}
                      {name}
                      <span className="text-muted tabular"> ({used(byName.get(name))})</span>
                    </span>
                  ))}
                </p>
                {canEdit && (
                  <Button
                    size="sm"
                    disabled={merge.isPending}
                    onClick={() => {
                      setProblem(null);
                      setPending({ names, ticked: names, into });
                    }}
                  >
                    {m.mergeInto(into)}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        title={m.mergeTitle}
        confirmLabel={m.merge}
        busyLabel={m.merging}
        busy={merge.isPending}
        error={problem}
        onConfirm={confirm}
        description={
          pending && (
            <>
              <span className="block">{m.mergeWhat}</span>
              {/* Phrasing content only: this sits in the dialog's <p>. */}
              <span className="mt-3 flex flex-col gap-1.5">
                {pending.names.map((name) => (
                  <label key={name} className="flex items-center gap-2 text-ink-2">
                    <input
                      type="checkbox"
                      checked={pending.ticked.includes(name)}
                      onChange={(e) => toggle(name, e.target.checked)}
                      className="size-4 accent-[var(--color-accent)]"
                    />
                    {name}
                    <span className="tabular text-muted">({used(byName.get(name))})</span>
                  </label>
                ))}
              </span>
              <label htmlFor={keepId} className="mt-3 block text-[12px] text-muted">
                {m.keep}
              </label>
              <select
                id={keepId}
                value={pending.into}
                onChange={(e) => setPending({ ...pending, into: e.target.value })}
                className="mt-1 h-9 w-full cursor-pointer rounded-control border border-control bg-raised px-2.5 text-[13px] text-ink"
              >
                {pending.ticked.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </>
          )
        }
      />
    </section>
  );
}

function Rules({ businessId, canEdit }: { businessId: string; canEdit: boolean }) {
  const m = useMessages(settingsMessages).categories;
  const { data } = useCategoryRules(businessId);
  const remove = useDeleteCategoryRule(businessId);

  return (
    <section aria-labelledby="category-rules">
      <h3 id="category-rules" className="text-[14px] font-medium text-ink">
        {m.rulesTitle}
      </h3>
      <p className="mt-1 text-[13px] text-muted">{m.rulesHint}</p>
      {data && data.items.length === 0 && (
        <p className="mt-2 text-[13px] text-muted">{m.rulesNone}</p>
      )}
      {data && data.items.length > 0 && (
        <ul className="mt-2 flex flex-col divide-y divide-line-soft">
          {data.items.map((rule) => (
            <li
              key={rule.id}
              aria-label={m.rule(rule.contains, rule.category)}
              className="flex items-start justify-between gap-3 py-2.5"
            >
              <div className="min-w-0">
                <p className="text-[13px] text-ink">{m.rule(rule.contains, rule.category)}</p>
                <p className="mt-0.5 text-[12px] text-muted">
                  <span>{m.ruleFor[rule.type ?? 'any']}</span>
                  {rule.matches > 0 && <span> · {m.ruleMatches(rule.matches)}</span>}
                </p>
              </div>
              {canEdit && (
                <button
                  type="button"
                  aria-label={m.deleteRule(rule.contains)}
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(rule.id)}
                  className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-control text-muted transition-colors hover:bg-hover hover:text-ink disabled:opacity-50"
                >
                  <Trash2 className="size-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && <NewRule businessId={businessId} />}
    </section>
  );
}

function NewRule({ businessId }: { businessId: string }) {
  const m = useMessages(settingsMessages).categories;
  const create = useCreateCategoryRule(businessId);
  const categories = useTransactionCategories(businessId).data?.items ?? [];
  const [contains, setContains] = useState('');
  const [type, setType] = useState<TransactionType | ''>('');
  const [category, setCategory] = useState('');
  const [applyToExisting, setApplyToExisting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const ids = {
    contains: useId(),
    type: useId(),
    category: useId(),
    list: useId(),
    apply: useId(),
  };
  const control =
    'h-9 w-full rounded-control border border-control bg-raised px-2.5 text-[13px] text-ink transition-colors hover:border-ink-2';

  function submit(event: FormEvent) {
    event.preventDefault();
    setProblem(null);
    create.mutate(
      { type: type === '' ? null : type, contains, category, applyToExisting },
      {
        onSuccess: ({ updated }) => {
          showToast({ tone: 'positive', title: m.added(updated) });
          setContains('');
          setCategory('');
          setApplyToExisting(false);
        },
        onError: (err) => setProblem(errorMessage(err, m.failed)),
      },
    );
  }

  return (
    <form onSubmit={submit} className="mt-4 grid gap-3 sm:grid-cols-[1fr_10rem_1fr]">
      <div>
        <label htmlFor={ids.contains} className="text-[12px] text-muted">
          {m.contains}
        </label>
        <input
          id={ids.contains}
          value={contains}
          placeholder={m.containsPlaceholder}
          autoComplete="off"
          onChange={(e) => setContains(e.target.value)}
          className={`mt-1 ${control}`}
        />
      </div>
      <div>
        <label htmlFor={ids.type} className="text-[12px] text-muted">
          {m.type}
        </label>
        <select
          id={ids.type}
          value={type}
          onChange={(e) => setType(e.target.value as TransactionType | '')}
          className={`mt-1 cursor-pointer ${control}`}
        >
          <option value="">{m.ruleFor.any}</option>
          <option value="EXPENSE">{m.ruleFor.EXPENSE}</option>
          <option value="INCOME">{m.ruleFor.INCOME}</option>
        </select>
      </div>
      <div>
        <label htmlFor={ids.category} className="text-[12px] text-muted">
          {m.category}
        </label>
        <input
          id={ids.category}
          value={category}
          list={ids.list}
          placeholder={m.categoryPlaceholder}
          autoComplete="off"
          onChange={(e) => setCategory(e.target.value)}
          className={`mt-1 ${control}`}
        />
        <datalist id={ids.list}>
          {categories.map((c) => (
            <option key={c.name} value={c.name} />
          ))}
        </datalist>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-3">
        <label htmlFor={ids.apply} className="flex items-center gap-2 text-[13px] text-ink-2">
          <input
            id={ids.apply}
            type="checkbox"
            checked={applyToExisting}
            onChange={(e) => setApplyToExisting(e.target.checked)}
            className="size-4 accent-[var(--color-accent)]"
          />
          {m.applyToExisting}
        </label>
        <Button
          type="submit"
          size="sm"
          variant="primary"
          disabled={create.isPending || contains.trim().length < 2 || category.trim() === ''}
        >
          {create.isPending ? m.adding : m.add}
        </Button>
      </div>
      {problem && <p className="text-[12px] text-negative sm:col-span-3">{problem}</p>}
    </form>
  );
}
