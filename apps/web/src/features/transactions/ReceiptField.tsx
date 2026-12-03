import type { ReceiptUploadResponse } from '@montra/shared';
import { FileText, Loader2, Receipt, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type DragEvent } from 'react';
import { errorMessage } from '../../api/client';
import {
  prepareReceipt,
  ReceiptFileError,
  uploadReceipt,
  useObjectUrl,
  useReceiptFile,
} from '../../api/receipts';
import { useLanguage, useMessages } from '../../i18n';
import { cn } from '../../lib/cn';
import { transactionMessages } from './messages';

/** A receipt just added, kept in the browser to show without fetching it back. */
interface Added {
  id: string;
  file: Blob;
}

/**
 * The receipt on the transaction form: a place to add a photo or PDF, which
 * Montra keeps and reads, then the receipt itself, to open, replace or remove.
 * `onRead` gets what was read off a receipt just added.
 */
export function ReceiptField({
  businessId,
  receiptId,
  onChange,
  onBusyChange,
  onRead,
  note,
}: {
  businessId: string;
  receiptId: string | null;
  onChange: (receiptId: string | null) => void;
  onBusyChange: (busy: boolean) => void;
  onRead: (result: ReceiptUploadResponse) => void;
  /** What became of the last receipt added, below it. */
  note: string | null;
}) {
  const m = useMessages(transactionMessages).receipt;
  const language = useLanguage();
  const inputId = useId();
  const [added, setAdded] = useState<Added | null>(null);
  const [reading, setReading] = useState<Blob | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const abort = useRef<AbortController | null>(null);

  // A receipt saved earlier is fetched; one just added is already here.
  const saved = useReceiptFile(businessId, added?.id === receiptId ? null : receiptId);
  const file = reading ?? (added?.id === receiptId ? added.file : saved.data) ?? null;
  const url = useObjectUrl(file);

  useEffect(() => () => abort.current?.abort(), []);

  async function choose(chosen: File | undefined) {
    if (!chosen) return;
    setProblem(null);
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    onBusyChange(true);
    try {
      const prepared = await prepareReceipt(chosen);
      setReading(prepared.blob);
      const result = await uploadReceipt(businessId, prepared, language, controller.signal);
      setAdded({ id: result.receiptId, file: prepared.blob });
      onChange(result.receiptId);
      onRead(result);
    } catch (err) {
      if (controller.signal.aborted) return;
      setProblem(
        err instanceof ReceiptFileError
          ? { type: m.wrongType, size: m.tooLarge, image: m.badImage }[err.reason]
          : errorMessage(err, m.failed),
      );
    } finally {
      if (abort.current === controller) {
        setReading(null);
        onBusyChange(false);
      }
    }
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    void choose(event.dataTransfer.files[0]);
  }

  const input = (
    <input
      id={inputId}
      type="file"
      accept="image/*,application/pdf"
      aria-label={m.fileLabel}
      className="sr-only"
      disabled={reading !== null}
      onChange={(e) => {
        void choose(e.target.files?.[0]);
        e.target.value = '';
      }}
    />
  );

  if (receiptId === null && reading === null) {
    return (
      <div className="flex flex-col gap-2">
        <label
          htmlFor={inputId}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={cn(
            'flex cursor-pointer items-center gap-3.5 rounded-panel border border-dashed px-4 py-3.5 transition-colors',
            dragging
              ? 'border-accent bg-accent-soft/40'
              : 'border-line-strong bg-sunken hover:border-accent-line',
          )}
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-control bg-raised text-ink-2">
            <Receipt className="size-[18px]" strokeWidth={1.7} aria-hidden />
          </span>
          <span className="min-w-0">
            <span className="block text-[14px] font-medium text-ink">{m.add}</span>
            <span className="block text-[12px] leading-5 text-muted">{m.addHint}</span>
          </span>
        </label>
        {input}
        {problem && (
          <p role="alert" className="text-[12px] text-negative">
            {problem}
          </p>
        )}
      </div>
    );
  }

  const isPdf = file?.type === 'application/pdf';
  const status = reading
    ? m.reading
    : saved.isPending && file === null
      ? m.loading
      : saved.isError && file === null
        ? m.loadFailed
        : note;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-3.5 rounded-panel border border-line-soft bg-sunken p-2.5 pr-3">
        <a
          href={url ?? undefined}
          target="_blank"
          rel="noreferrer"
          aria-label={m.open}
          className={cn(
            'grid h-16 w-12 shrink-0 place-items-center overflow-hidden rounded-[6px] border border-line-soft bg-raised',
            !url && 'pointer-events-none',
          )}
        >
          {url && !isPdf ? (
            <img src={url} alt="" className="size-full object-cover" />
          ) : (
            <FileText className="size-5 text-muted" strokeWidth={1.6} aria-hidden />
          )}
        </a>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-[13px] font-medium text-ink">
            {reading && <Loader2 className="size-3.5 animate-spin text-muted" aria-hidden />}
            {isPdf ? m.pdf : m.label}
          </p>
          {status && (
            <p role="status" className="text-[12px] leading-5 text-muted">
              {status}
            </p>
          )}
        </div>
        {!reading && (
          <div className="flex shrink-0 items-center gap-1">
            <label
              htmlFor={inputId}
              className="cursor-pointer rounded-control px-2.5 py-1.5 text-[12px] font-medium text-ink-2 hover:bg-hover hover:text-ink"
            >
              {m.replace}
            </label>
            <button
              type="button"
              aria-label={m.remove}
              onClick={() => {
                setProblem(null);
                onChange(null);
              }}
              className="grid size-7 place-items-center rounded-control text-muted hover:bg-hover hover:text-ink"
            >
              <X className="size-4" strokeWidth={1.8} />
            </button>
          </div>
        )}
      </div>
      {input}
      {problem && (
        <p role="alert" className="text-[12px] text-negative">
          {problem}
        </p>
      )}
    </div>
  );
}

/** A saved transaction's receipt, on its details: the picture, which opens full size. */
export function ReceiptPreview({
  businessId,
  receiptId,
}: {
  businessId: string;
  receiptId: string;
}) {
  const m = useMessages(transactionMessages).receipt;
  const file = useReceiptFile(businessId, receiptId);
  const url = useObjectUrl(file.data);
  const isPdf = file.data?.type === 'application/pdf';

  if (file.isError) return <p className="py-3 text-[12px] text-muted">{m.loadFailed}</p>;
  if (!url) {
    return (
      <div
        role="status"
        aria-label={m.loading}
        className="h-40 animate-pulse rounded-panel border border-line-soft bg-sunken"
      />
    );
  }
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      aria-label={m.open}
      className="group block overflow-hidden rounded-panel border border-line-soft bg-sunken"
    >
      {isPdf ? (
        <span className="flex items-center gap-3 px-4 py-3.5 text-[13px] text-ink">
          <FileText className="size-5 text-muted" strokeWidth={1.6} aria-hidden />
          {m.pdf}
        </span>
      ) : (
        <img
          src={url}
          alt={m.label}
          className="mx-auto max-h-64 w-auto object-contain transition-opacity group-hover:opacity-90"
        />
      )}
    </a>
  );
}
