import type { Transaction } from '@montra/shared';
import { Pencil, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { errorMessage } from '../../api/client';
import { useDeleteTransaction } from '../../api/transactions';
import { Amount } from '../../components/finance/Amount';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Sheet } from '../../components/ui/Sheet';
import { formatDate, money } from '../../lib/format';
import { useLastWhile } from '../../lib/presence';
import { showToast } from '../../stores/toasts';
import { useMessages } from '../../i18n';
import { entryType, sourceLabel, typeLabel } from './display';
import { transactionMessages } from './messages';
import { TypeIcon } from './TypeIcon';
import { TransactionForm } from './TransactionForm';
import { ReceiptPreview } from './ReceiptField';

/** What the transaction sheet shows: one transaction, its edit form, or a new one. */
export type SheetState =
  | { mode: 'view'; transaction: Transaction }
  | { mode: 'edit'; transaction: Transaction }
  | { mode: 'create' }
  | null;

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6 border-t border-line-soft py-3.5 text-[13px]">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 truncate text-right text-ink">{children}</dd>
    </div>
  );
}

const timestamp = (iso: string) => formatDate(iso, 'd MMM yyyy, HH:mm');

function Details({
  transaction: t,
  businessId,
  currency,
  canEdit,
  onEdit,
  onDelete,
}: {
  transaction: Transaction;
  businessId: string;
  currency: string;
  canEdit: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const m = useMessages(transactionMessages).detail;
  return (
    <div className="px-6 pt-6 pb-8">
      <div className="flex items-center gap-3.5">
        <TypeIcon type={t.type} />
        <div className="min-w-0">
          <p className="truncate text-[15px] font-medium text-ink">{t.description}</p>
          <p className="truncate text-[13px] text-muted">{t.category}</p>
        </div>
      </div>
      <p className="mt-6 text-[32px] leading-none font-semibold tracking-[-0.03em]">
        <Amount cents={t.amountCents} type={entryType(t.type)} currency={currency} />
      </p>
      {t.importSource && (
        <div className="mt-3">
          <Badge tone="neutral">{sourceLabel(t.importSource)}</Badge>
        </div>
      )}

      <dl className="mt-8">
        <Row label={m.date}>{formatDate(t.date, 'EEEE, d MMMM yyyy')}</Row>
        <Row label={m.type}>
          {typeLabel(t.type)}
          {t.transfer && <span className="text-muted"> · {m.transfer}</span>}
        </Row>
        <Row label={m.category}>
          {t.category}
          {(t.categorySource === 'RULE' || t.categorySource === 'HISTORY') && (
            <span className="text-muted"> · {m.categoryBy[t.categorySource]}</span>
          )}
        </Row>
        <Row label={m.source}>{sourceLabel(t.importSource)}</Row>
        {t.externalId && (
          <Row label={m.externalId}>
            <span className="font-mono text-[12px] text-ink-2">{t.externalId}</span>
          </Row>
        )}
        <Row label={m.recorded}>
          {timestamp(t.createdAt)}
          {t.createdBy && <span className="text-muted"> · {m.by(t.createdBy.name)}</span>}
        </Row>
        {(t.updatedBy || t.updatedAt !== t.createdAt) && (
          <Row label={m.lastChanged}>
            {timestamp(t.updatedAt)}
            {t.updatedBy && <span className="text-muted"> · {m.by(t.updatedBy.name)}</span>}
          </Row>
        )}
      </dl>

      {t.receiptId && (
        <section className="mt-6" aria-label={m.receipt}>
          <h3 className="mb-2.5 text-[13px] text-muted">{m.receipt}</h3>
          <ReceiptPreview businessId={businessId} receiptId={t.receiptId} />
        </section>
      )}

      {canEdit ? (
        <div className="mt-8 flex gap-2">
          <Button onClick={onEdit}>
            <Pencil />
            {m.edit}
          </Button>
          <Button variant="ghost" className="text-negative hover:text-negative" onClick={onDelete}>
            <Trash2 />
            {m.delete}
          </Button>
        </div>
      ) : (
        <p className="mt-8 rounded-control bg-sunken px-4 py-3 text-[12px] leading-relaxed text-muted">
          {m.viewOnly}
        </p>
      )}
    </div>
  );
}

/**
 * The side sheet for one transaction: its details, the edit form, or the
 * form for a new one. Changes go through the API, which refuses them for
 * anyone but the owner whatever this sheet shows.
 */
export function TransactionSheet({
  state: current,
  onStateChange,
  businessId,
  currency,
  canEdit,
  categories,
}: {
  state: SheetState;
  onStateChange: (state: SheetState) => void;
  businessId: string;
  currency: string;
  canEdit: boolean;
  categories: string[];
}) {
  // While the sheet animates out, it keeps showing what it showed rather than going blank.
  const state = useLastWhile(current, current !== null);
  const remove = useDeleteTransaction(businessId);
  const [confirming, setConfirming] = useState(false);
  const close = () => onStateChange(null);
  const m = useMessages(transactionMessages).detail;

  const title =
    state?.mode === 'create' ? m.newTitle : state?.mode === 'edit' ? m.editTitle : m.detailsTitle;

  async function confirmDelete(transaction: Transaction) {
    try {
      await remove.mutateAsync(transaction.id);
      setConfirming(false);
      close();
      showToast({ tone: 'neutral', title: m.deleted, body: transaction.description });
    } catch {
      // The dialog shows the error and stays open for another try.
    }
  }

  return (
    <>
      <Sheet
        open={current !== null}
        onOpenChange={(open) => !open && close()}
        title={title}
        description={state?.mode === 'create' ? m.newDescription(currency) : undefined}
      >
        {state?.mode === 'view' && (
          <Details
            transaction={state.transaction}
            businessId={businessId}
            currency={currency}
            canEdit={canEdit}
            onEdit={() => onStateChange({ mode: 'edit', transaction: state.transaction })}
            onDelete={() => {
              remove.reset();
              setConfirming(true);
            }}
          />
        )}
        {(state?.mode === 'edit' || state?.mode === 'create') && canEdit && (
          <div className="px-6 pt-6 pb-8">
            <TransactionForm
              // A fresh form for each transaction.
              key={state.mode === 'edit' ? state.transaction.id : 'new'}
              businessId={businessId}
              currency={currency}
              transaction={state.mode === 'edit' ? state.transaction : null}
              categories={categories}
              onDone={(saved) =>
                state.mode === 'edit'
                  ? onStateChange({ mode: 'view', transaction: saved })
                  : close()
              }
              onCancel={() =>
                state.mode === 'edit'
                  ? onStateChange({ mode: 'view', transaction: state.transaction })
                  : close()
              }
            />
          </div>
        )}
      </Sheet>

      {state?.mode === 'view' && (
        <ConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          title={m.confirmTitle}
          description={
            <>
              <span className="text-ink-2">{state.transaction.description}</span> (
              {money(state.transaction.amountCents, { currency })},{' '}
              {formatDate(state.transaction.date, 'd MMM yyyy')}) {m.confirmBody}
            </>
          }
          confirmLabel={m.confirm}
          busyLabel={m.deleting}
          busy={remove.isPending}
          error={remove.isError ? errorMessage(remove.error, m.deleteFailed) : null}
          onConfirm={() => void confirmDelete(state.transaction)}
        />
      )}
    </>
  );
}
