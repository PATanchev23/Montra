import {
  REVIEW_RECEIPT_DATE_DAYS,
  type ClientReview,
  type ReviewItem,
  type Transaction,
} from '@montra/shared';
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  CopyX,
  FileText,
  Receipt,
  ReceiptText,
  Tags,
  TrendingUp,
  type LucideIcon,
} from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { errorMessage } from '../../api/client';
import { ReceiptFileError, useObjectUrl, useReceiptFile } from '../../api/receipts';
import { useReview, useReviewFix, type ReviewFix } from '../../api/review';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { IconButton } from '../../components/ui/IconButton';
import { PageHeader } from '../../components/ui/PageHeader';
import { Panel } from '../../components/ui/Panel';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { Select } from '../../components/ui/Select';
import { Sheet } from '../../components/ui/Sheet';
import { ErrorState, Skeleton } from '../../components/ui/States';
import { useLanguage, useMessages, type Translation } from '../../i18n';
import { cn } from '../../lib/cn';
import { decimal, formatDate, money } from '../../lib/format';
import { showToast } from '../../stores/toasts';
import { useUiStore } from '../../stores/ui';
import { memberMessages } from './messages';
import { monthLabel, shiftMonth, thisMonth } from './month';

type M = Translation<(typeof memberMessages)['en']>['review'];

/** How many flags of one client show before "Show more". */
const FIRST = 4;
/** How far back the month can be stepped. */
const MONTHS_BACK = 24;

const ICONS: Record<ReviewItem['kind'], LucideIcon> = {
  DUPLICATE: CopyX,
  CATEGORY: Tags,
  UNUSUAL: TrendingUp,
  NO_RECEIPT: ReceiptText,
  RECEIPT_MISMATCH: Receipt,
};

/** The page's filters: receipts together (missing or not matching), the rest by kind. */
const FILTERS = ['ALL', 'RECEIPTS', 'DUPLICATE', 'CATEGORY', 'UNUSUAL'] as const;
type Filter = (typeof FILTERS)[number];
const inFilter = (filter: Filter, kind: ReviewItem['kind']) =>
  filter === 'ALL' ||
  (filter === 'RECEIPTS' ? kind === 'NO_RECEIPT' || kind === 'RECEIPT_MISMATCH' : kind === filter);

/**
 * The review inbox, an accountant's work list: for a month, what to check in
 * each client's books (payments entered twice, a category that doesn't match
 * the shop's usual one, an unusually large expense, a missing receipt), each
 * fixed or marked "Looks right" where it stands.
 */
export function ReviewPage() {
  const m = useMessages(memberMessages).review;
  const current = thisMonth();
  const [month, setMonth] = useState(current);
  const review = useReview(month);
  const [filter, setFilter] = useState<Filter>('ALL');
  const [clientId, setClientId] = useState('ALL');
  const flagged = (review.data?.clients ?? []).filter((c) => c.items.length > 0);
  const total = flagged.reduce((sum, c) => sum + c.items.length, 0);
  const shown = review.data?.month ?? month;
  // The client chosen, while it still has something to check this month.
  const client = flagged.some((c) => c.business.id === clientId) ? clientId : 'ALL';
  const ofClient = flagged.filter((c) => client === 'ALL' || c.business.id === client);
  const count = (f: Filter) =>
    ofClient.reduce((sum, c) => sum + c.items.filter((i) => inFilter(f, i.kind)).length, 0);
  const clients = ofClient
    .map((c) => ({ ...c, items: c.items.filter((i) => inFilter(filter, i.kind)) }))
    .filter((c) => c.items.length > 0);

  return (
    <div className="flex max-w-5xl flex-col gap-7">
      <PageHeader
        title={m.title}
        description={review.data ? m.summary(total, monthLabel(shown)) : m.description}
        actions={
          <div className="flex items-center gap-1 rounded-control border border-line bg-surface p-1">
            <IconButton
              label={m.previous}
              size="sm"
              disabled={month <= shiftMonth(current, -MONTHS_BACK)}
              onClick={() => setMonth(shiftMonth(month, -1))}
            >
              <ChevronLeft />
            </IconButton>
            <span className="tabular min-w-28 text-center text-[13px] font-medium text-ink">
              {monthLabel(month)}
            </span>
            <IconButton
              label={m.next}
              size="sm"
              disabled={month >= current}
              onClick={() => setMonth(shiftMonth(month, 1))}
            >
              <ChevronRight />
            </IconButton>
          </div>
        }
      />
      {total > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="-mx-1 max-w-full overflow-x-auto px-1">
            <SegmentedControl
              label={m.filters.label}
              value={filter}
              onChange={setFilter}
              options={FILTERS.map((f) => ({
                value: f,
                label: `${m.filters[f]} ${count(f)}`,
              }))}
            />
          </div>
          {flagged.length > 1 && (
            <Select
              label={m.clientFilter}
              value={client}
              onChange={setClientId}
              options={[
                { value: 'ALL', label: m.allClients },
                ...flagged.map((c) => ({ value: c.business.id, label: c.business.name })),
              ]}
              className="w-full sm:w-56"
            />
          )}
        </div>
      )}
      <Panel className="px-5 py-1">
        {review.isError && !review.data ? (
          <ErrorState title={m.loadError} onRetry={() => void review.refetch()} />
        ) : !review.data ? (
          <div className="space-y-3 py-4">
            <Skeleton className="h-14" />
            <Skeleton className="h-14" />
          </div>
        ) : total === 0 ? (
          <p className="max-w-prose py-4 text-body-sm text-muted">{m.allClear}</p>
        ) : clients.length === 0 ? (
          <p className="max-w-prose py-4 text-body-sm text-muted">{m.noneOfKind}</p>
        ) : (
          <div className="divide-y divide-line-soft">
            {clients.map((client) => (
              <ClientFlags key={client.business.id} client={client} m={m} />
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}

function ClientFlags({ client, m }: { client: ClientReview; m: M }) {
  const id = useId();
  const [all, setAll] = useState(false);
  const items = all ? client.items : client.items.slice(0, FIRST);
  const more = client.items.length - FIRST;
  return (
    <section aria-labelledby={id} className="py-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={id} className="truncate text-body font-medium text-ink">
          {client.business.name}
        </h2>
        <span className="shrink-0 text-caption text-muted">{m.toCheck(client.items.length)}</span>
      </div>
      <ul className="mt-1">
        {items.map((item) => (
          <Flag key={item.id} item={item} client={client} m={m} />
        ))}
      </ul>
      {more > 0 && (
        <Button variant="ghost" size="sm" className="-ml-3" onClick={() => setAll(!all)}>
          {all ? m.showLess : m.showMore(more)}
        </Button>
      )}
    </section>
  );
}

function Flag({ item, client, m }: { item: ReviewItem; client: ClientReview; m: M }) {
  const navigate = useNavigate();
  const setBusinessId = useUiStore((s) => s.setBusinessId);
  const language = useLanguage();
  const fix = useReviewFix();
  const file = useRef<HTMLInputElement>(null);
  const [confirming, setConfirming] = useState(false);
  const [comparing, setComparing] = useState(false);
  const currency = client.business.currency;
  const fmt = (cents: number) => money(cents, { currency });
  const signed = (t: Transaction) => fmt(t.type === 'INCOME' ? t.amountCents : -t.amountCents);
  const t = item.kind === 'DUPLICATE' ? item.transactions[0]! : item.transaction;
  const Icon = ICONS[item.kind];

  const run = async (change: ReviewFix, done: string) => {
    try {
      const read = await fix.mutateAsync({ businessId: client.business.id, fix: change });
      const readCents = read?.suggestion?.amountCents;
      showToast({
        tone: 'positive',
        title: done,
        body:
          readCents != null && readCents !== t.amountCents
            ? m.receiptDiffers(fmt(readCents), fmt(t.amountCents))
            : undefined,
      });
      setConfirming(false);
      return true;
    } catch (error) {
      if (confirming) return false;
      showToast({
        tone: 'neutral',
        title:
          error instanceof ReceiptFileError
            ? { type: m.receiptType, size: m.receiptSize, image: m.receiptImage }[error.reason]
            : errorMessage(error, m.failed),
      });
      return false;
    }
  };
  const looksRight = (label: string) => (
    <Button
      variant="ghost"
      size="sm"
      disabled={fix.isPending}
      onClick={() =>
        void run(
          {
            kind: 'check',
            flag: item.kind,
            transactionIds:
              item.kind === 'DUPLICATE'
                ? item.transactions.map((x) => x.id)
                : [item.transaction.id],
          },
          m.checked,
        )
      }
    >
      {label}
    </Button>
  );

  const openTransaction = () => {
    setBusinessId(client.business.id);
    void navigate('/transactions', { state: { openTransaction: t } });
  };
  const differences = item.kind === 'RECEIPT_MISMATCH' ? differencesOf(item) : null;

  let detail: string;
  let actions: React.ReactNode;
  switch (item.kind) {
    case 'DUPLICATE': {
      const copy = item.transactions.at(-1)!;
      detail = m.duplicate(
        item.transactions.length,
        item.transactions.map((x) => formatDate(x.date, 'd MMM')).join(', '),
      );
      actions = (
        <>
          <Button
            size="sm"
            disabled={fix.isPending}
            onClick={() => {
              fix.reset();
              setConfirming(true);
            }}
          >
            {m.deleteCopy}
          </Button>
          {looksRight(m.notDuplicate)}
          <ConfirmDialog
            open={confirming}
            onOpenChange={setConfirming}
            title={m.confirmTitle}
            description={m.confirmBody(copy.description, formatDate(copy.date, 'd MMM yyyy'))}
            confirmLabel={m.confirm}
            busyLabel={m.deleting}
            busy={fix.isPending}
            error={confirming && fix.error ? errorMessage(fix.error, m.failed) : null}
            onConfirm={() => void run({ kind: 'delete', transactionId: copy.id }, m.deleted)}
          />
        </>
      );
      break;
    }
    case 'CATEGORY':
      detail = m.category(item.suggested, item.seen, t.category);
      actions = (
        <>
          <Button
            size="sm"
            disabled={fix.isPending}
            onClick={() =>
              void run(
                { kind: 'category', transactionId: t.id, category: item.suggested },
                m.moved(item.suggested),
              )
            }
          >
            {m.moveTo(item.suggested)}
          </Button>
          {looksRight(m.looksRight)}
        </>
      );
      break;
    case 'UNUSUAL':
      detail = m.unusual(
        decimal(t.amountCents / item.usualCents, 0),
        fmt(item.usualCents),
        t.category,
      );
      actions = (
        <>
          <Button size="sm" onClick={openTransaction}>
            {m.open}
          </Button>
          {looksRight(m.looksRight)}
        </>
      );
      break;
    case 'NO_RECEIPT':
      detail = m.noReceipt(t.category);
      actions = (
        <>
          <Button size="sm" disabled={fix.isPending} onClick={() => file.current?.click()}>
            {m.addReceipt}
          </Button>
          <input
            ref={file}
            type="file"
            accept="image/*,application/pdf"
            aria-hidden
            tabIndex={-1}
            className="sr-only"
            onChange={(event) => {
              const chosen = event.target.files?.[0];
              event.target.value = '';
              if (chosen)
                void run(
                  { kind: 'receipt', transactionId: t.id, file: chosen, language },
                  m.receiptAdded,
                );
            }}
          />
          {looksRight(m.notNeeded)}
        </>
      );
      break;
    case 'RECEIPT_MISMATCH': {
      const { amount, date } = differences!;
      detail = [
        amount && m.receiptSays(fmt(item.receipt.amountCents!), fmt(t.amountCents)),
        date &&
          m.receiptDated(formatDate(item.receipt.date!, 'd MMM'), formatDate(t.date, 'd MMM')),
      ]
        .filter(Boolean)
        .join(' · ');
      const correct = () =>
        void run(
          {
            kind: 'correct',
            transactionId: t.id,
            ...(amount && { amountCents: item.receipt.amountCents! }),
            ...(date && { date: item.receipt.date! }),
          },
          m.corrected,
        ).then((done) => done && setComparing(false));
      const check = () =>
        void run(
          { kind: 'check', flag: 'RECEIPT_MISMATCH', transactionIds: [t.id] },
          m.checked,
        ).then((done) => done && setComparing(false));
      actions = (
        <>
          <Button size="sm" onClick={() => setComparing(true)}>
            {m.compare}
          </Button>
          {looksRight(m.entryRight)}
          <ReceiptCheckSheet
            open={comparing}
            onOpenChange={setComparing}
            item={item}
            client={client}
            m={m}
            busy={fix.isPending}
            onCorrect={correct}
            onCheck={check}
            onOpenTransaction={openTransaction}
          />
        </>
      );
      break;
    }
  }

  return (
    <li className="flex flex-col gap-2.5 border-t border-line-soft py-3.5 first:border-t-0 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="flex min-w-0 gap-3">
        {item.kind === 'RECEIPT_MISMATCH' && t.receiptId ? (
          <button
            type="button"
            aria-label={m.compareFor(t.description)}
            onClick={() => setComparing(true)}
            className="mt-0.5 size-10 shrink-0 cursor-pointer overflow-hidden rounded-control border border-line-soft bg-sunken transition-opacity hover:opacity-85"
          >
            <ReceiptThumb businessId={client.business.id} receiptId={t.receiptId} />
          </button>
        ) : (
          <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-hover text-ink-2">
            <Icon aria-hidden className="size-4" strokeWidth={1.75} />
          </span>
        )}
        <div className="min-w-0">
          <p className="text-caption font-medium text-muted">{m.kinds[item.kind]}</p>
          <p className="flex items-baseline gap-2 text-body text-ink">
            <span className="min-w-0 truncate" title={t.description}>
              {t.description}
            </span>
            <span className="tabular shrink-0 text-body-sm">{signed(t)}</span>
          </p>
          <p className="text-body-sm text-muted">
            {detail}
            {/* A duplicate's dates are already in its line, and so is a receipt's other date. */}
            {item.kind !== 'DUPLICATE' && !differences?.date && (
              <span className="whitespace-nowrap"> · {formatDate(t.date, 'd MMM')}</span>
            )}
          </p>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 pl-11 sm:pl-0">{actions}</div>
    </li>
  );
}

type Mismatch = Extract<ReviewItem, { kind: 'RECEIPT_MISMATCH' }>;

/** Which of the receipt's figures differ from the transaction's, by the API's own rule. */
function differencesOf({ receipt, transaction: t }: Mismatch) {
  const days = (date: string) => Date.parse(`${date}T00:00:00Z`) / 86_400_000;
  return {
    amount: receipt.amountCents !== null && receipt.amountCents !== t.amountCents,
    date:
      receipt.date !== null &&
      Math.abs(days(receipt.date) - days(t.date)) > REVIEW_RECEIPT_DATE_DAYS,
  };
}

/** A receipt as a small tile: the picture, or a page mark for a PDF. */
function ReceiptThumb({ businessId, receiptId }: { businessId: string; receiptId: string }) {
  const file = useReceiptFile(businessId, receiptId);
  const url = useObjectUrl(file.data);
  if (file.data?.type === 'application/pdf' || file.isError) {
    return (
      <span className="flex size-full items-center justify-center text-muted">
        <FileText aria-hidden className="size-4" strokeWidth={1.6} />
      </span>
    );
  }
  if (!url) return <span className="block size-full animate-pulse bg-hover" />;
  return <img src={url} alt="" className="size-full object-cover" />;
}

/**
 * The receipt beside what was entered: the picture large on one side, the
 * figures compared on the other, and the three ways out. Taking the receipt's
 * figures changes only the ones that differ.
 */
function ReceiptCheckSheet({
  open,
  onOpenChange,
  item,
  client,
  m,
  busy,
  onCorrect,
  onCheck,
  onOpenTransaction,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  item: Mismatch;
  client: ClientReview;
  m: M;
  busy: boolean;
  onCorrect: () => void;
  onCheck: () => void;
  onOpenTransaction: () => void;
}) {
  const t = item.transaction;
  const s = m.sheet;
  const differs = differencesOf(item);
  const file = useReceiptFile(client.business.id, open ? t.receiptId : null);
  const url = useObjectUrl(file.data);
  const fmt = (cents: number) => money(cents, { currency: client.business.currency });
  const day = (date: string) => formatDate(date, 'd MMM yyyy');
  const rows: { label: string; receipt: string | null; entered: string; differs: boolean }[] = [
    {
      label: s.amount,
      receipt: item.receipt.amountCents === null ? null : fmt(item.receipt.amountCents),
      entered: fmt(t.amountCents),
      differs: differs.amount,
    },
    {
      label: s.date,
      receipt: item.receipt.date === null ? null : day(item.receipt.date),
      entered: day(t.date),
      differs: differs.date,
    },
  ];
  const use = differs.amount && differs.date ? m.useBoth : differs.amount ? m.useAmount : m.useDate;

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={s.title}
      description={s.description(client.business.name, t.description)}
      className="max-w-4xl"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <Button variant="ghost" onClick={onOpenTransaction}>
            {s.openTransaction}
          </Button>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={onCheck}>
              {m.entryRight}
            </Button>
            <Button variant="primary" disabled={busy} onClick={onCorrect}>
              {use}
            </Button>
          </div>
        </div>
      }
    >
      <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-h-64 items-center justify-center overflow-hidden rounded-panel border border-line-soft bg-sunken">
          {file.isError ? (
            <p className="p-6 text-body-sm text-muted">{s.loadFailed}</p>
          ) : !url ? (
            <div role="status" aria-label={s.image} className="size-full min-h-64 animate-pulse" />
          ) : file.data?.type === 'application/pdf' ? (
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-3 p-6 text-body-sm text-ink hover:underline"
            >
              <FileText aria-hidden className="size-5 text-muted" strokeWidth={1.6} />
              {s.pdf}
            </a>
          ) : (
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              aria-label={s.openFull}
              className="block"
            >
              <img src={url} alt={s.image} className="max-h-[70dvh] w-auto object-contain" />
            </a>
          )}
        </div>

        <div className="flex flex-col gap-5">
          <table className="w-full text-body-sm">
            <thead>
              <tr className="text-left text-caption text-muted">
                <th scope="col" className="sr-only">
                  {s.field}
                </th>
                <th scope="col" className="pb-2 font-medium">
                  {s.receipt}
                </th>
                <th scope="col" className="pb-2 font-medium">
                  {s.entered}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft border-t border-line-soft">
              {rows.map((row) => (
                <tr key={row.label}>
                  <th scope="row" className="py-3 pr-3 text-left align-top font-normal text-muted">
                    {row.label}
                    {row.differs && (
                      <Badge tone="warning" className="mt-1 block w-fit">
                        {s.differs}
                      </Badge>
                    )}
                  </th>
                  <td
                    className={cn(
                      'tabular py-3 pr-3 align-top',
                      row.differs ? 'font-medium text-ink' : 'text-ink-2',
                    )}
                  >
                    {row.receipt ?? <span className="text-muted">{s.notRead}</span>}
                  </td>
                  <td
                    className={cn(
                      'tabular py-3 align-top',
                      row.differs ? 'font-medium text-ink' : 'text-ink-2',
                    )}
                  >
                    {row.entered}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-body-sm">
            <dt className="text-muted">{s.descriptionLabel}</dt>
            <dd className="truncate text-ink" title={t.description}>
              {t.description}
            </dd>
            <dt className="text-muted">{s.category}</dt>
            <dd className="truncate text-ink">{t.category}</dd>
          </dl>
          {url && file.data?.type !== 'application/pdf' && (
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex w-fit items-center gap-1 text-body-sm text-ink-2 hover:text-ink"
            >
              {s.openFull}
              <ArrowUpRight aria-hidden className="size-3.5" />
            </a>
          )}
        </div>
      </div>
    </Sheet>
  );
}
