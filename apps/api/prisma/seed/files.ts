import { todayIn } from '@montra/shared';
import type { Db } from '../../src/db';
import { fromDbDate } from '../../src/modules/transactions/service';
import { TECHSTORE } from './techstore';

/*
 * The files the presentation uploads, written beside the books `db:demo`
 * resets (demo-cli.ts), so their dates always match those books.
 */

const bgDate = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
const bgAmount = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');

/**
 * A bank statement as a Bulgarian bank exports it: headers Montra matches by
 * itself, today's eight movements. Two are already in the books (the latest
 * Meta Ads bill and courier invoice, copied exactly), so the preview flags
 * them as possible duplicates; the other six are new.
 */
export async function techstoreStatementCsv(db: Db, now = new Date()): Promise<string> {
  const today = todayIn(TECHSTORE.timezone, now);
  const business = await db.business.findUniqueOrThrow({
    where: { slug: TECHSTORE.slug },
    select: { id: true },
  });
  const latest = (description: string) =>
    db.transaction.findFirstOrThrow({
      where: {
        businessId: business.id,
        description,
        date: { lte: new Date(`${today}T00:00:00Z`) },
      },
      orderBy: { date: 'desc' },
      select: { date: true, type: true, amountCents: true, description: true, category: true },
    });
  const copies = await Promise.all([latest('Meta Ads'), latest('ParcelPoint courier invoice')]);

  const rows: { date: string; description: string; category: string; cents: number }[] = [
    {
      date: today,
      description: 'Shopify Payments payout',
      category: 'Online store',
      cents: 128_450,
    },
    { date: today, description: 'Econt cash on delivery', category: 'Online store', cents: 41_530 },
    { date: today, description: 'eMAG marketplace payout', category: 'Marketplace', cents: 93_210 },
    {
      date: today,
      description: 'Pixel School order #20345',
      category: 'B2B orders',
      cents: 64_000,
    },
    ...copies.map((t) => ({
      date: fromDbDate(t.date),
      description: t.description,
      category: t.category,
      cents: t.type === 'INCOME' ? t.amountCents : -t.amountCents,
    })),
    { date: today, description: 'Google Ads', category: 'Advertising', cents: -31_240 },
    {
      date: today,
      description: 'PackRight Supplies, bubble wrap',
      category: 'Office supplies',
      cents: -4_680,
    },
  ];
  return [
    'Дата;Описание;Категория;Сума;Валута',
    ...rows.map((r) =>
      [bgDate(r.date), r.description, r.category, bgAmount(r.cents), 'EUR'].join(';'),
    ),
  ].join('\n');
}
