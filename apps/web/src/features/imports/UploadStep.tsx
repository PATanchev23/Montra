import { IMPORT_ERROR_CODES, IMPORT_MAX_ROWS, type ImportDetail } from '@montra/shared';
import { Download, FileSpreadsheet, Info, UploadCloud } from 'lucide-react';
import { useId, useState, type DragEvent, type ReactNode } from 'react';
import { ApiError, errorMessage } from '../../api/client';
import { templateUrl, useUploadImport } from '../../api/imports';
import { Button } from '../../components/ui/Button';
import { Tooltip } from '../../components/ui/Tooltip';
import { cn } from '../../lib/cn';
import { useLanguage, useMessages } from '../../i18n';
import { count } from '../../lib/format';
import { FormNotice } from '../auth/AuthFields';
import { importMessages } from './messages';
import { fileProblem, MAX_MB, sourceFor, type Kind } from './upload';

const fileSize = (bytes: number) =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 * 1024
      ? `${Math.round(bytes / 1024)} KB`
      : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

function KindOption({
  name,
  value,
  checked,
  onChange,
  title,
  body,
  info,
}: {
  name: string;
  value: Kind;
  checked: boolean;
  onChange: (kind: Kind) => void;
  title: string;
  body: string;
  /** More about the option, beside its title. */
  info?: ReactNode;
}) {
  return (
    <label
      className={cn(
        'flex cursor-pointer gap-3 rounded-control border p-3.5 transition-colors',
        checked ? 'border-accent-line bg-accent-soft/40' : 'border-line hover:border-line-strong',
      )}
    >
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={() => onChange(value)}
        className="mt-0.5 size-4 accent-[var(--accent)]"
      />
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 text-[13px] font-medium text-ink">
          {title}
          {info}
        </span>
        <span className="mt-0.5 block text-[12px] leading-snug text-muted">{body}</span>
      </span>
    </label>
  );
}

/** Step 1: choose the kind of file and upload it for a preview. Nothing is imported yet. */
export function UploadStep({
  businessId,
  onUploaded,
  onCancel,
}: {
  businessId: string;
  onUploaded: (detail: ImportDetail) => void;
  onCancel: () => void;
}) {
  const upload = useUploadImport(businessId);
  const [kind, setKind] = useState<Kind>('generic');
  const [file, setFile] = useState<File | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const kindName = useId();
  const inputId = useId();
  const m = useMessages(importMessages).upload;
  const language = useLanguage();

  function choose(next: File | undefined) {
    upload.reset();
    if (!next) return;
    setFile(next);
    setProblem(fileProblem(next));
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    choose(event.dataTransfer.files[0]);
  }

  async function submit() {
    if (!file || problem) return;
    try {
      onUploaded(
        await upload.mutateAsync({
          file,
          source: sourceFor(kind, file.name),
          // A Revolut statement gets its category names from Montra, in the reader's language.
          language,
        }),
      );
    } catch {
      // Shown below from the mutation's error.
    }
  }

  const uploadError = upload.error && errorMessage(upload.error, m.uploadFailed);
  const notTemplate =
    upload.error instanceof ApiError && upload.error.code === IMPORT_ERROR_CODES.COLUMNS_MISSING;

  return (
    <div className="flex flex-col gap-6 px-6 pt-6 pb-8">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-[13px] font-medium text-ink-2">{m.what}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          <KindOption
            name={kindName}
            value="generic"
            checked={kind === 'generic'}
            onChange={setKind}
            title={m.genericTitle}
            body={m.genericBody}
            info={
              <Tooltip content={m.revolutTip}>
                <button
                  type="button"
                  aria-label={m.revolutInfo}
                  className="inline-flex size-4 items-center justify-center rounded-full text-muted transition-colors hover:text-ink focus-visible:text-ink focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <Info className="size-3.5" strokeWidth={2} />
                </button>
              </Tooltip>
            }
          />
          <KindOption
            name={kindName}
            value="template"
            checked={kind === 'template'}
            onChange={setKind}
            title={m.templateTitle}
            body={m.templateBody}
          />
        </div>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted">
          <span>{m.download}</span>
          <a
            className="inline-flex items-center gap-1 text-accent hover:underline"
            href={templateUrl('xlsx', language)}
            download
          >
            <Download className="size-3.5" strokeWidth={2} />
            Excel (.xlsx)
          </a>
          <a
            className="inline-flex items-center gap-1 text-accent hover:underline"
            href={templateUrl('csv')}
            download
          >
            <Download className="size-3.5" strokeWidth={2} />
            CSV
          </a>
        </p>
      </fieldset>

      <div>
        <label
          htmlFor={inputId}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={cn(
            'flex cursor-pointer flex-col items-center rounded-panel border border-dashed px-6 py-8 text-center transition-colors',
            dragging
              ? 'border-accent bg-accent-soft/40'
              : 'border-line-strong bg-sunken hover:border-accent-line',
          )}
        >
          {file ? (
            <>
              <FileSpreadsheet className="size-6 text-accent" strokeWidth={1.6} />
              <span className="mt-3 max-w-full truncate text-[14px] font-medium text-ink">
                {file.name}
              </span>
              <span className="mt-0.5 text-[12px] text-muted">
                {fileSize(file.size)} · {m.another}
              </span>
            </>
          ) : (
            <>
              <UploadCloud className="size-6 text-muted" strokeWidth={1.6} />
              <span className="mt-3 text-[14px] font-medium text-ink">{m.choose}</span>
              <span className="mt-0.5 text-[12px] text-muted">
                {m.limits(MAX_MB, count(IMPORT_MAX_ROWS))}
              </span>
            </>
          )}
        </label>
        <input
          id={inputId}
          type="file"
          accept=".csv,.xlsx,.pdf,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/pdf"
          aria-label={m.fileLabel}
          className="sr-only"
          onChange={(e) => {
            choose(e.target.files?.[0]);
            // Choosing the same file again still counts as a choice.
            e.target.value = '';
          }}
        />
      </div>

      {problem && <FormNotice tone="negative">{problem}</FormNotice>}
      {uploadError && (
        <FormNotice tone="negative">
          {uploadError}
          {notTemplate && kind === 'template' && (
            <span className="mt-1 block text-ink-2">{m.notTemplateHint}</span>
          )}
        </FormNotice>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft pt-5">
        <p className="text-[12px] text-muted">{m.nothingYet}</p>
        <div className="flex gap-2">
          <Button onClick={onCancel} disabled={upload.isPending}>
            {m.cancel}
          </Button>
          <Button
            variant="primary"
            disabled={!file || Boolean(problem) || upload.isPending}
            onClick={() => void submit()}
          >
            {upload.isPending ? m.uploading : m.submit}
          </Button>
        </div>
      </div>
    </div>
  );
}
