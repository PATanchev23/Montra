import type { ClientReview, ReviewItem, Transaction } from '@montra/shared';
import {
  ChevronLeft,
  ChevronRight,
  CopyX,
  ReceiptText,
  Tags,
  TrendingUp,
  type LucideIcon,
} from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { errorMessage } from '../../api/client';
import { ReceiptFileError } from '../../api/receipts';
import { useReview, useReviewFix, type ReviewFix } from '../../api/review';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { IconButton } from '../../components/ui/IconButton';
import { Panel, PanelHeader } from '../../components/ui/Panel';
import { ErrorState, Skeleton } from '../../components/ui/States';
import { useLanguage, useMessages, type Translation } from '../../i18n';
import { decimal, formatDate, money } from '../../lib/format';
import { showToast } from '../../stores/toasts';
import { useUiStore } from '../../stores/ui';
import { memberMessages } from './messages';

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
};

function thisMonth(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}
function shift(month: string, by: number) {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const d = new Date(y, m - 1 + by, 1);
  return thisMonth(d);
}
const monthLabel = (month: string) => formatDate(`${month}-01`, 'LLLL yyyy');

/**
 * The review inbox on the clients page: for a month, what to check in each
 * client's books (payments entered twice, a category that doesn't match the
 * shop's usual one, an unusually large expense, a missing receipt), each
 * fixed or marked "Looks right" where it stands.
 */
export function ReviewPanel() {
  const m = useMessages(memberMessages).review;
  const id = useId();
  const current = thisMonth();
  const [month, setMonth] = useState(current);
  const review = useReview(month);
  const clients = (review.data?.clients ?? []).filter((c) => c.items.length > 0);
  const total = clients.reduce((sum, c) => sum + c.items.length, 0);
  const shown = review.data?.month ?? month;

  return (
    <Panel className="p-5" aria-labelledby={`${id}-review`}>
      <PanelHeader
        id={`${id}-review`}
        title={m.title}
        description={review.data ? m.summary(total, monthLabel(shown)) : undefined}
        actions={
          <div className="flex items-center gap-1 rounded-control border border-line bg-surface p-1">
            <IconButton
              label={m.previous}
              size="sm"
              disabled={month <= shift(current, -MONTHS_BACK)}
              onClick={() => setMonth(shift(month, -1))}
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
              onClick={() => setMonth(shift(month, 1))}
            >
              <ChevronRight />
            </IconButton>
          </div>
        }
      />
      {review.isError && !review.data ? (
        <ErrorState title={m.loadError} onRetry={() => void review.refetch()} />
      ) : !review.data ? (
        <div className="mt-4 space-y-3">
          <Skeleton className="h-14" />
          <Skeleton className="h-14" />
        </div>
      ) : clients.length === 0 ? (
        <p className="mt-3 max-w-prose text-body-sm text-muted">{m.allClear}</p>
      ) : (
        <div className="mt-2 divide-y divide-line-soft">
          {clients.map((client) => (
            <ClientFlags key={client.business.id} client={client} m={m} />
          ))}
        </div>
      )}
    </Panel>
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
        <h3 id={id} className="truncate text-body font-medium text-ink">
          {client.business.name}
        </h3>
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
    } catch (error) {
      if (confirming) return;
      showToast({
        tone: 'neutral',
        title:
          error instanceof ReceiptFileError
            ? { type: m.receiptType, size: m.receiptSize, image: m.receiptImage }[error.reason]
            : errorMessage(error, m.failed),
      });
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
          <Button
            size="sm"
            onClick={() => {
              setBusinessId(client.business.id);
              void navigate('/transactions', { state: { openTransaction: t } });
            }}
          >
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
  }

  return (
    <li className="flex flex-col gap-2.5 border-t border-line-soft py-3.5 first:border-t-0 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="flex min-w-0 gap-3">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-hover text-ink-2">
          <Icon aria-hidden className="size-4" strokeWidth={1.75} />
        </span>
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
            {/* A duplicate's dates are already in its line. */}
            {item.kind !== 'DUPLICATE' && (
              <span className="whitespace-nowrap"> · {formatDate(t.date, 'd MMM')}</span>
            )}
          </p>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 pl-11 sm:pl-0">{actions}</div>
    </li>
  );
}
