import { describe, expect, it } from 'vitest';
import { resetDemoBooks } from '../prisma/seed/demo';
import { techstoreStatementCsv } from '../prisma/seed/files';
import { TECHSTORE } from '../prisma/seed/techstore';
import { uploadImport } from '../src/modules/imports/service';
import { fixtures, useTestDb } from './db';

/*
 * The files the talk uploads, written by `npm run db:demo` beside the books
 * it resets, so their dates and duplicates always match those books.
 */

const at = (day: string) => new Date(`${day}T10:00:00Z`);

describe('demo files', () => {
  const db = useTestDb();

  it.each(['2026-12-14', '2027-03-01'])(
    'gives a statement whose columns match by themselves and whose two copies are flagged (%s)',
    async (day) => {
      const now = at(day);
      await resetDemoBooks(db, { now });
      const business = await db.business.findUniqueOrThrow({ where: { slug: TECHSTORE.slug } });
      const user = await db.user.create({ data: fixtures.user() });

      const csv = await techstoreStatementCsv(db, now);
      expect(csv.split('\n')[0]).toBe('Дата;Описание;Категория;Сума;Валута');

      const detail = await uploadImport(db, {
        businessId: business.id,
        userId: user.id,
        source: 'GENERIC_CSV',
        fileName: 'techstore-statement.csv',
        file: Buffer.from(csv, 'utf8'),
      });
      expect(detail.missing).toEqual([]);
      expect(detail.batch.status).toBe('READY');
      expect(detail.preview!.summary).toEqual({
        total: 8,
        valid: 6,
        invalid: 0,
        duplicates: 0,
        possibleDuplicates: 2,
      });
      const copies = detail.preview!.entries.filter((e) => e.status === 'POSSIBLE_DUPLICATE');
      expect(copies.map((e) => e.transaction?.description).sort()).toEqual([
        'Meta Ads',
        'ParcelPoint courier invoice',
      ]);
    },
  );
});
