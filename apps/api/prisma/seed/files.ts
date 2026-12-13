import { todayIn } from '@montra/shared';
import type { Db } from '../../src/db';
import { fromDbDate } from '../../src/modules/transactions/service';
import { makePdf, type PdfText } from '../../test/pdf';
import { TECHSTORE } from './techstore';

/*
 * The files the presentation uploads, written beside the books `db:demo`
 * resets (demo-cli.ts), so their dates always match those books.
 */

const bgDate = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
const bgAmount = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');

/**
 * A bank statement as a Bulgarian bank exports it: headers Montra matches by
 * itself, eight movements. Two are already in the books (the latest Meta Ads
 * bill and courier invoice, copied exactly), so the preview flags them as
 * possible duplicates; the other six are new, dated today.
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

  // The six new ones are one-offs, about even, and none is a payout: a payout
  // dated today would move the payout rhythm, and with it the forecast's dip,
  // once the import is confirmed on stage. None reaches the €250 that asks
  // for a receipt, so To review keeps its four.
  const rows: { date: string; description: string; category: string; cents: number }[] = [
    {
      date: today,
      description: 'Novatek Office order #20345',
      category: 'B2B orders',
      cents: 64_000,
    },
    ...copies.map((t) => ({
      date: fromDbDate(t.date),
      description: t.description,
      category: t.category,
      cents: t.type === 'INCOME' ? t.amountCents : -t.amountCents,
    })),
    { date: today, description: 'Google Ads', category: 'Advertising', cents: -24_180 },
    {
      date: today,
      description: 'Lozenets Storage, extra pallet space',
      category: 'Rent',
      cents: -18_900,
    },
    {
      date: today,
      description: 'PackRight Supplies, bubble wrap',
      category: 'Office supplies',
      cents: -4_680,
    },
    { date: today, description: 'ParcelPoint return labels', category: 'Shipping', cents: -1_850 },
    { date: today, description: 'Bank account fee', category: 'Bank fees', cents: -420 },
  ];
  return [
    'Дата;Описание;Категория;Сума;Валута',
    ...rows.map((r) =>
      [bgDate(r.date), r.description, r.category, bgAmount(r.cents), 'EUR'].join(';'),
    ),
  ].join('\n');
}

interface ReceiptLine {
  item: string;
  cents: number;
}

/** A shop's till receipt as a one-page PDF: lines, total, VAT included (20%), date and time. */
function receiptPdf(
  shop: string,
  address: string,
  number: string,
  day: string,
  time: string,
  lines: ReceiptLine[],
): Buffer {
  const total = lines.reduce((sum, l) => sum + l.cents, 0);
  const euros = (cents: number) => (cents / 100).toFixed(2);
  const texts: PdfText[] = [];
  let y = 780;
  const left = (text: string, size = 11) => {
    texts.push({ x: 60, y, size, text });
  };
  const row = (label: string, value: string, size = 11) => {
    texts.push({ x: 60, y, size, text: label }, { x: 360, y, size, text: value });
  };
  const next = (gap = 18) => {
    y -= gap;
  };
  left(shop, 18);
  next(22);
  left(address);
  next();
  left(`Receipt No. ${number}`);
  next();
  left(`Date: ${bgDate(day)}  ${time}`);
  next(30);
  for (const l of lines) {
    row(l.item, euros(l.cents));
    next();
  }
  next(12);
  // One run of text, as tills print it, so a reader finds the total in one piece.
  left(`TOTAL EUR ${euros(total)}`, 14);
  next(20);
  left(`incl. VAT 20%: ${euros(Math.round(total / 6))}`);
  next();
  left('Paid by card');
  next(30);
  left('Thank you for your purchase!');
  return makePdf([texts]);
}

/**
 * The receipts the talk uploads: a new purchase for "Add from a receipt"
 * (dated today), and the €899 laptop's receipt, for To review's "Add receipt"
 * on the row that has none: the same shop, total and date, so it raises no
 * mismatch. The shops are made up.
 */
export async function techstoreReceipts(db: Db, now = new Date()) {
  const today = todayIn(TECHSTORE.timezone, now);
  const laptop = await db.transaction.findFirstOrThrow({
    where: { business: { slug: TECHSTORE.slug }, category: 'Equipment' },
    select: { date: true, amountCents: true, description: true },
  });
  const shop = laptop.description.split(',')[0]!;
  return {
    newPurchase: receiptPdf(
      'PaperPoint Office Supplies',
      '12 Shipka St, Sofia',
      '004812',
      today,
      '11:42',
      [
        { item: 'Shipping labels A4, 100 sheets', cents: 2_490 },
        { item: 'Printer paper A4, 500 sheets', cents: 690 },
        { item: 'Packing tape 48 mm, 6 rolls', cents: 680 },
      ],
    ),
    laptop: receiptPdf(
      shop,
      '88 Tsarigradsko Shose Blvd, Sofia',
      '118305',
      fromDbDate(laptop.date),
      '17:05',
      [{ item: 'Laptop 15.6", Core i5, 16 GB, 512 GB SSD', cents: laptop.amountCents }],
    ),
  };
}
