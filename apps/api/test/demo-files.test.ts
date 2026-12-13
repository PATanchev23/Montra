import { isoAddDays } from '@montra/shared';
import { describe, expect, it } from 'vitest';
import { resetDemoBooks } from '../prisma/seed/demo';
import { techstoreReceipts, techstoreStatementCsv } from '../prisma/seed/files';
import { TECHSTORE } from '../prisma/seed/techstore';
import { getCashFlow } from '../src/modules/finance/service';
import { confirmImport, uploadImport } from '../src/modules/imports/service';
import { reviewBusiness } from '../src/modules/review/service';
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

  // Every weekday: a payout dated today would shift the payout rhythm the forecast reads.
  it.each([
    '2026-12-14',
    '2026-12-15',
    '2026-12-16',
    '2026-12-17',
    '2026-12-18',
    '2026-12-19',
    '2026-12-20',
  ])(
    'keeps the forecast dip and the four review items when the statement is imported on stage (%s)',
    async (day) => {
      const now = at(day);
      await resetDemoBooks(db, { now });
      const business = await db.business.findUniqueOrThrow({ where: { slug: TECHSTORE.slug } });
      const user = await db.user.create({ data: fixtures.user() });
      const detail = await uploadImport(db, {
        businessId: business.id,
        userId: user.id,
        source: 'GENERIC_CSV',
        fileName: 'techstore-statement.csv',
        file: Buffer.from(await techstoreStatementCsv(db, now), 'utf8'),
      });
      await confirmImport(db, business.id, detail.batch.id, [], user.id);

      const { stats } = await getCashFlow(db, business.id, now);
      expect(stats.lowestCents).toBeLessThan(TECHSTORE.lowBalanceThresholdCents);
      expect(stats.lowestCents).toBeGreaterThan(0);
      expect(stats.lowestDate >= isoAddDays(day, 60)).toBe(true);
      const items = await reviewBusiness(db, business.id, day.slice(0, 7));
      expect(items.map((i) => i.kind)).toEqual(['DUPLICATE', 'CATEGORY', 'UNUSUAL', 'NO_RECEIPT']);
    },
  );

  it.each(['2026-12-14', '2027-03-01'])(
    'gives receipts as PDFs: a new purchase, and the one To review asks for (%s)',
    async (day) => {
      const now = at(day);
      await resetDemoBooks(db, { now });
      const business = await db.business.findUniqueOrThrow({ where: { slug: TECHSTORE.slug } });
      const laptop = await db.transaction.findFirstOrThrow({
        where: { businessId: business.id, category: 'Equipment' },
      });
      // Fictional shops: no real chain's receipt is imitated.
      expect(laptop.description).not.toMatch(/Technopolis|Office1|DZI/);

      const receipts = await techstoreReceipts(db, now);
      const text = (pdf: Buffer) => pdf.toString('latin1');
      for (const pdf of Object.values(receipts)) {
        expect(text(pdf).startsWith('%PDF-')).toBe(true);
        expect(text(pdf).trimEnd().endsWith('%%EOF')).toBe(true);
      }

      const bg = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
      expect(text(receipts.newPurchase)).toContain(bg(day));
      expect(text(receipts.newPurchase)).toMatch(/TOTAL EUR \d+\.\d\d/);

      const laptopDay = laptop.date.toISOString().slice(0, 10);
      expect(text(receipts.laptop)).toContain(laptop.description.split(',')[0]!);
      expect(text(receipts.laptop)).toContain(bg(laptopDay));
      expect(text(receipts.laptop)).toContain('TOTAL EUR 899.00');
    },
  );
});
