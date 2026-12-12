import {
  columnMappingSchema,
  IMPORT_ERROR_CODES,
  IMPORT_FILE_EXTENSIONS,
  IMPORT_MAX_PENDING,
  IMPORT_MAX_ROWS,
  IMPORT_PENDING_TTL_HOURS,
  isoAddDays,
  type ColumnMapping,
  type ImportBatch,
  type ImportDetail,
  type ImportListResponse,
  type ImportSource,
  type RemoveImportResponse,
} from '@montra/shared';
import { createHash } from 'node:crypto';
import { extname } from 'node:path';
import type { Db } from '../../db';
import { Prisma, type ImportStatus } from '../../generated/prisma/client';
import type { ImportBatchGetPayload } from '../../generated/prisma/models';
import { AppError } from '../../lib/app-error';
import { fromDbDate, toDbDate } from '../transactions/service';
import { categorize } from '../categories/service';
import { markDuplicates } from './duplicates';
import { templateMapping, suggestMapping } from './mapping';
import { buildPreview, summarize } from './preview';
import { readRevolutStatement, type CategoryLanguage } from './revolut';
import { readRevolutPdf } from './revolutPdf';
import { detectFormat, readTable } from './table';
import { pairTransfers, TRANSFER_PAIR_DAYS, type PairCandidate } from './transfers';
import { cellText, FileReadError, type ParsedTable } from './types';

/*
 * The import workflow: upload → (map columns) → preview → confirm.
 *
 * Nothing reaches the Transaction table before the owner confirms. Until
 * then the batch keeps the parsed cells (never the file), and every preview
 * is recomputed against the business's current transactions. Confirmation
 * re-reads, re-checks duplicates and inserts in one database transaction,
 * holding a per-business lock so two imports cannot interleave.
 */

const PENDING: ImportStatus[] = ['AWAITING_MAPPING', 'READY'];
const SAMPLE_ROWS = 5;

const batchSelect = {
  id: true,
  businessId: true,
  source: true,
  fileFormat: true,
  fileName: true,
  fileSize: true,
  fileSha256: true,
  status: true,
  totalRecords: true,
  importedRecords: true,
  skippedRecords: true,
  failedRecords: true,
  mapping: true,
  pendingData: true,
  expiresAt: true,
  completedAt: true,
  createdAt: true,
} as const;

type BatchRow = ImportBatchGetPayload<{ select: typeof batchSelect }>;
type Tx = Prisma.TransactionClient;

const isPending = (status: ImportStatus) => PENDING.includes(status);

const notFound = () => new AppError(404, 'NOT_FOUND', 'Import not found.');
const notPending = (status: ImportStatus) =>
  new AppError(
    409,
    IMPORT_ERROR_CODES.NOT_PENDING,
    `This import is ${status.toLowerCase().replace('_', ' ')} and can no longer change.`,
  );

function toBatch(row: BatchRow): ImportBatch {
  return {
    id: row.id,
    source: row.source,
    fileFormat: row.fileFormat,
    fileName: row.fileName,
    fileSize: row.fileSize,
    status: row.status,
    totalRecords: row.totalRecords,
    importedRecords: row.importedRecords,
    skippedRecords: row.skippedRecords,
    failedRecords: row.failedRecords,
    createdAt: row.createdAt.toISOString(),
    completedAt: row.completedAt?.toISOString() ?? null,
    expiresAt: isPending(row.status) ? row.expiresAt.toISOString() : null,
  };
}

const readMapping = (value: unknown): ColumnMapping | null =>
  columnMappingSchema.safeParse(value).data ?? null;

/** The parsed cells saved at upload; written only by this module. */
const readTableData = (value: unknown) => value as ParsedTable;

/** Runs `task` in a transaction holding the business's import lock. */
function withImportLock<T>(db: Db, businessId: string, task: (tx: Tx) => Promise<T>) {
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`import:${businessId}`}, 0))`;
      return task(tx);
    },
    { maxWait: 10_000, timeout: 60_000 },
  );
}

/** Unconfirmed uploads past their time limit give up their stored cells. */
async function expireStale(db: Db | Tx, businessId: string) {
  await db.importBatch.updateMany({
    where: { businessId, status: { in: PENDING }, expiresAt: { lte: new Date() } },
    data: { status: 'EXPIRED', pendingData: Prisma.DbNull },
  });
}

async function businessCurrency(db: Db | Tx, businessId: string) {
  const { currency } = await db.business.findUniqueOrThrow({
    where: { id: businessId },
    select: { currency: true },
  });
  return currency;
}

async function findBatch(db: Db | Tx, businessId: string, importId: string) {
  const row = await db.importBatch.findFirst({
    where: { id: importId, businessId },
    select: batchSelect,
  });
  if (!row) throw notFound();
  return row;
}

async function describe(db: Db | Tx, row: BatchRow): Promise<ImportDetail> {
  const previous = await db.importBatch.findFirst({
    where: {
      businessId: row.businessId,
      fileSha256: row.fileSha256,
      status: 'COMPLETED',
      id: { not: row.id },
      createdAt: { lt: row.createdAt },
    },
    orderBy: { createdAt: 'desc' },
    select: { id: true },
  });
  const detail: ImportDetail = {
    batch: toBatch(row),
    columns: [],
    sampleRows: [],
    mapping: readMapping(row.mapping),
    missing: [],
    preview: null,
    previousImportId: previous?.id ?? null,
    notices: [],
  };
  if (!isPending(row.status)) return detail;

  const table = readTableData(row.pendingData);
  const currency = await businessCurrency(db, row.businessId);
  const preview = buildPreview(row.source, table, detail.mapping, currency);
  const entries =
    preview.drafts &&
    (await categorize(
      db,
      row.businessId,
      row.source,
      await markDuplicates(db, row.businessId, preview.drafts),
    ));
  return {
    ...detail,
    columns: table.columns,
    sampleRows: table.rows
      .slice(0, SAMPLE_ROWS)
      .map(({ cells }) => table.columns.map((_, index) => cellText(cells[index]))),
    mapping: preview.mapping,
    missing: preview.missing,
    preview: entries && { summary: summarize(entries), entries },
    notices: preview.notices,
  };
}

const unsupported = (message: string) =>
  new AppError(415, IMPORT_ERROR_CODES.UNSUPPORTED_FILE, message);

export interface UploadInput {
  businessId: string;
  userId: string;
  source: ImportSource;
  fileName: string;
  file: Buffer;
  /** For category names Montra writes itself (Revolut statements). */
  language?: CategoryLanguage;
}

/** Validates and parses an upload, and stores it awaiting mapping or confirmation. */
export async function uploadImport(db: Db, input: UploadInput): Promise<ImportDetail> {
  const { businessId, userId, fileName, file, language = 'en' } = input;
  let { source } = input;
  if (file.length === 0)
    throw new AppError(400, IMPORT_ERROR_CODES.FILE_EMPTY, 'The file is empty.');
  if (!(IMPORT_FILE_EXTENSIONS as readonly string[]).includes(extname(fileName).toLowerCase())) {
    throw unsupported('Upload a .csv or .xlsx file, or a Revolut statement as a PDF.');
  }
  const detected = detectFormat(file);
  if (!detected.ok) throw unsupported(detected.message);
  const format = detected.format;
  if (format === 'PDF' && source === 'MONTRA_TEMPLATE') {
    throw new AppError(
      422,
      IMPORT_ERROR_CODES.SOURCE_MISMATCH,
      'The Montra template is a .csv or .xlsx file. A PDF can be imported only as a Revolut statement.',
    );
  }
  if (format === 'PDF') source = 'REVOLUT_STATEMENT';
  if (
    (source === 'GENERIC_CSV' && format !== 'CSV') ||
    (source === 'GENERIC_EXCEL' && format !== 'XLSX')
  ) {
    throw new AppError(
      422,
      IMPORT_ERROR_CODES.SOURCE_MISMATCH,
      format === 'XLSX'
        ? 'This is an Excel workbook. Import it as an Excel file.'
        : 'This is a CSV file. Import it as a CSV file.',
    );
  }

  let table: ParsedTable;
  // What reading a PDF found to say (rows left out, balances that do not add up).
  let pdfNotices: string[] = [];
  const currency = await businessCurrency(db, businessId);
  try {
    if (format === 'PDF') {
      const pdf = await readRevolutPdf(file);
      if (pdf.currency && pdf.currency !== currency) {
        throw new AppError(
          422,
          IMPORT_ERROR_CODES.FILE_UNREADABLE,
          `This is a ${pdf.currency} statement, and this business records amounts in ${currency}. Download the ${currency} statement from Revolut.`,
        );
      }
      if (pdf.table.rows.length === 0) {
        throw new AppError(
          422,
          IMPORT_ERROR_CODES.FILE_UNREADABLE,
          'No completed transactions were found in this PDF. Check that it is a Revolut account statement, or download it as CSV or Excel.',
        );
      }
      table = pdf.table;
      pdfNotices = pdf.table.notices ?? [];
    } else {
      table = readTable(file, format);
    }
  } catch (err) {
    if (err instanceof FileReadError) {
      throw new AppError(422, IMPORT_ERROR_CODES.FILE_UNREADABLE, err.message);
    }
    throw err;
  }
  if (table.rows.length > IMPORT_MAX_ROWS) {
    throw new AppError(
      422,
      IMPORT_ERROR_CODES.TOO_MANY_ROWS,
      `The file has more than ${IMPORT_MAX_ROWS} rows. Split it into smaller files.`,
    );
  }

  let mapping: ColumnMapping;
  // A generic file with a Revolut statement's columns is read as one: no mapping to check.
  const revolut =
    source === 'MONTRA_TEMPLATE' ? null : readRevolutStatement(table, currency, language);
  if (revolut && (revolut.ok || revolut.reason === 'empty')) source = 'REVOLUT_STATEMENT';
  if (source === 'REVOLUT_STATEMENT' && revolut) {
    if (revolut.ok) {
      table = { ...revolut.table, notices: [...pdfNotices, ...(revolut.table.notices ?? [])] };
      mapping = templateMapping(table.columns).mapping;
    } else if (revolut.reason === 'empty') {
      throw new AppError(
        422,
        IMPORT_ERROR_CODES.FILE_UNREADABLE,
        `This statement has no completed transactions in ${currency} to import.`,
      );
    } else {
      throw new AppError(
        422,
        IMPORT_ERROR_CODES.COLUMNS_MISSING,
        `This is not a Revolut statement. Missing columns: ${revolut.missing.join(', ')}.`,
        { details: { missing: revolut.missing } },
      );
    }
  } else if (source === 'MONTRA_TEMPLATE') {
    const template = templateMapping(table.columns);
    if (template.absent.length > 0) {
      throw new AppError(
        422,
        IMPORT_ERROR_CODES.COLUMNS_MISSING,
        `This is not the Montra template. Missing columns: ${template.absent.join(', ')}.`,
        { details: { missing: template.absent } },
      );
    }
    mapping = template.mapping;
  } else {
    mapping = suggestMapping(table.columns);
  }

  const preview = buildPreview(source, table, mapping, currency);

  const row = await withImportLock(db, businessId, async (tx) => {
    await expireStale(tx, businessId);
    const pending = await tx.importBatch.count({
      where: { businessId, status: { in: PENDING } },
    });
    if (pending >= IMPORT_MAX_PENDING) {
      throw new AppError(
        409,
        IMPORT_ERROR_CODES.TOO_MANY_PENDING,
        `There are already ${pending} imports waiting for review. Confirm or cancel one first.`,
      );
    }
    return tx.importBatch.create({
      data: {
        businessId,
        createdById: userId,
        source,
        fileFormat: format,
        fileName,
        fileSize: file.length,
        fileSha256: createHash('sha256').update(file).digest('hex'),
        status: preview.drafts ? 'READY' : 'AWAITING_MAPPING',
        totalRecords: preview.drafts?.length ?? 0,
        mapping,
        pendingData: table as unknown as Prisma.InputJsonObject,
        expiresAt: new Date(Date.now() + IMPORT_PENDING_TTL_HOURS * 3_600_000),
      },
      select: batchSelect,
    });
  });
  return describe(db, row);
}

export async function listImports(db: Db, businessId: string): Promise<ImportListResponse> {
  await expireStale(db, businessId);
  const rows = await db.importBatch.findMany({
    where: { businessId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 50,
    select: batchSelect,
  });
  return { items: rows.map(toBatch) };
}

export async function getImport(db: Db, businessId: string, importId: string) {
  await expireStale(db, businessId);
  return describe(db, await findBatch(db, businessId, importId));
}

/** Replaces an import's column mapping and refreshes its status. */
export async function updateMapping(
  db: Db,
  businessId: string,
  importId: string,
  mapping: ColumnMapping,
): Promise<ImportDetail> {
  const row = await withImportLock(db, businessId, async (tx) => {
    await expireStale(tx, businessId);
    const batch = await findBatch(tx, businessId, importId);
    if (!isPending(batch.status)) throw notPending(batch.status);
    const table = readTableData(batch.pendingData);
    for (const [field, index] of Object.entries(mapping.columns)) {
      if (index !== undefined && index >= table.columns.length) {
        throw new AppError(400, 'VALIDATION_ERROR', 'The request is invalid.', {
          details: [
            { path: `mapping.columns.${field}`, message: `The file has no column ${index}.` },
          ],
        });
      }
    }
    const preview = buildPreview(
      batch.source,
      table,
      mapping,
      await businessCurrency(tx, businessId),
    );
    return tx.importBatch.update({
      where: { id: batch.id },
      data: {
        mapping,
        status: preview.drafts ? 'READY' : 'AWAITING_MAPPING',
        totalRecords: preview.drafts?.length ?? 0,
      },
      select: batchSelect,
    });
  });
  return describe(db, row);
}

/** Discards an unconfirmed upload. */
export async function cancelImport(
  db: Db,
  businessId: string,
  importId: string,
): Promise<ImportDetail> {
  const row = await withImportLock(db, businessId, async (tx) => {
    await expireStale(tx, businessId);
    const batch = await findBatch(tx, businessId, importId);
    if (!isPending(batch.status)) throw notPending(batch.status);
    return tx.importBatch.update({
      where: { id: batch.id },
      data: { status: 'CANCELLED', pendingData: Prisma.DbNull },
      select: batchSelect,
    });
  });
  return describe(db, row);
}

/**
 * Takes an import back out: deletes every transaction it created (edited or
 * not) and then the import itself, in one database transaction under the
 * import lock, so a confirmation cannot add rows halfway through. An
 * unconfirmed import has no transactions yet; removing it just discards it.
 */
export async function removeImport(
  db: Db,
  businessId: string,
  importId: string,
): Promise<RemoveImportResponse> {
  return withImportLock(db, businessId, async (tx) => {
    const batch = await findBatch(tx, businessId, importId);
    // A transfer paired with one of these loses its other side: it is income
    // or an expense again, and may pair anew with the next import.
    const pairs = await tx.transaction.findMany({
      where: { businessId, importBatchId: batch.id, transferPairId: { not: null } },
      select: { transferPairId: true },
    });
    if (pairs.length > 0) {
      await tx.transaction.updateMany({
        where: {
          businessId,
          transferPairId: { in: pairs.map((p) => p.transferPairId!) },
          OR: [{ importBatchId: null }, { importBatchId: { not: batch.id } }],
        },
        data: { isTransfer: false, transferPairId: null },
      });
    }
    const { count } = await tx.transaction.deleteMany({
      where: { businessId, importBatchId: batch.id },
    });
    await tx.importBatch.delete({ where: { id: batch.id } });
    return { removedTransactions: count };
  });
}

/**
 * Marks money moved between the business's own accounts (transfers.ts): this
 * import's records paired with another source's, never two of its own.
 */
async function markTransfers(tx: Tx, businessId: string, batchId: string) {
  const select = {
    id: true,
    type: true,
    amountCents: true,
    date: true,
    description: true,
    category: true,
    importBatchId: true,
  } as const;
  const candidate = (row: {
    id: string;
    type: 'INCOME' | 'EXPENSE';
    amountCents: number;
    date: Date;
    description: string;
    category: string;
    importBatchId: string | null;
  }): PairCandidate => ({ ...row, date: fromDbDate(row.date), batchId: row.importBatchId });

  const imported = (
    await tx.transaction.findMany({
      where: { businessId, importBatchId: batchId, isTransfer: false },
      select,
    })
  ).map(candidate);
  if (imported.length === 0) return;
  const dates = imported.map((c) => c.date).sort();
  const others = (
    await tx.transaction.findMany({
      where: {
        businessId,
        isTransfer: false,
        OR: [{ importBatchId: null }, { importBatchId: { not: batchId } }],
        amountCents: { in: [...new Set(imported.map((c) => c.amountCents))] },
        date: {
          gte: toDbDate(isoAddDays(dates[0]!, -TRANSFER_PAIR_DAYS)),
          lte: toDbDate(isoAddDays(dates.at(-1)!, TRANSFER_PAIR_DAYS)),
        },
      },
      select,
    })
  ).map(candidate);
  // Both sides share a key (the first's id), so removing one side's import
  // can unmark the other.
  for (const [a, b] of pairTransfers(imported, others)) {
    await tx.transaction.updateMany({
      where: { businessId, id: { in: [a, b] } },
      data: { isTransfer: true, transferPairId: a },
    });
  }
}

/**
 * Imports the valid records, plus any possible duplicates the owner chose,
 * all or nothing. Duplicates are checked again against the data as it is
 * now; a record another import inserted meanwhile is counted as skipped.
 */
export async function confirmImport(
  db: Db,
  businessId: string,
  importId: string,
  includePossibleDuplicates: number[],
  /** Who confirms it: the imported transactions are recorded by them. */
  actorId: string,
): Promise<ImportDetail> {
  const row = await withImportLock(db, businessId, async (tx) => {
    await expireStale(tx, businessId);
    const batch = await findBatch(tx, businessId, importId);
    if (batch.status === 'AWAITING_MAPPING') {
      throw new AppError(
        409,
        IMPORT_ERROR_CODES.MAPPING_INCOMPLETE,
        'Map the required columns before importing.',
      );
    }
    if (batch.status !== 'READY') throw notPending(batch.status);

    const preview = buildPreview(
      batch.source,
      readTableData(batch.pendingData),
      readMapping(batch.mapping),
      await businessCurrency(tx, businessId),
    );
    if (!preview.drafts) {
      throw new AppError(
        409,
        IMPORT_ERROR_CODES.MAPPING_INCOMPLETE,
        'Map the required columns before importing.',
      );
    }
    const entries = await categorize(
      tx,
      businessId,
      batch.source,
      await markDuplicates(tx, businessId, preview.drafts),
    );
    const chosen = new Set(includePossibleDuplicates);
    const toImport = entries.filter(
      (entry) =>
        entry.status === 'VALID' ||
        (entry.status === 'POSSIBLE_DUPLICATE' && chosen.has(entry.index)),
    );

    const { count: imported } = await tx.transaction.createMany({
      data: toImport.map(({ transaction }) => ({
        businessId,
        type: transaction!.type,
        amountCents: transaction!.amountCents,
        description: transaction!.description,
        category: transaction!.category,
        date: toDbDate(transaction!.date),
        externalId: transaction!.externalId,
        categorySource: transaction!.categorySource,
        importSource: batch.source,
        importBatchId: batch.id,
        createdById: actorId,
      })),
      // Only external ids can conflict; such a record was imported meanwhile.
      skipDuplicates: true,
    });
    if (imported > 0) await markTransfers(tx, businessId, batch.id);
    const failed = entries.filter((entry) => entry.status === 'INVALID').length;

    return tx.importBatch.update({
      where: { id: batch.id },
      data: {
        status: imported > 0 || failed === 0 ? 'COMPLETED' : 'FAILED',
        totalRecords: entries.length,
        importedRecords: imported,
        failedRecords: failed,
        skippedRecords: entries.length - imported - failed,
        completedAt: new Date(),
        pendingData: Prisma.DbNull,
      },
      select: batchSelect,
    });
  });
  return describe(db, row);
}
