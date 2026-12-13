// `npm run db:demo`: resets the demo books (see demo.ts) in the database that
// DATABASE_URL names. Every transaction of the demo businesses is replaced,
// so a database that is not on this machine needs its host named:
//   npm run db:demo -- --host=<the host it prints>
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadEnv } from '../../src/config/env';
import { createDb } from '../../src/db';
import { loadSeedConfig } from './config';
import { resetDemoBooks } from './demo';
import { techstoreReceipts, techstoreStatementCsv } from './files';

/** Where the files the talk uploads go: demo-files/ at the repository's root (git-ignored). */
const FILES_DIR = fileURLToPath(new URL('../../../../demo-files/', import.meta.url));

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

async function main() {
  const env = loadEnv();
  const host = new URL(env.DATABASE_URL).hostname;
  if (!LOCAL_HOSTS.has(host) && !process.argv.includes(`--host=${host}`)) {
    console.error(
      `This replaces the demo businesses' books in the database at ${host}.\n` +
        `To go ahead, run it again with --host=${host}`,
    );
    process.exitCode = 1;
    return;
  }
  const config = loadSeedConfig();
  const db = createDb(env.DATABASE_URL);
  try {
    const summary = await resetDemoBooks(db, { accountantEmail: config.accountant?.email });
    console.log(`Demo books reset at ${host} for ${summary.today}`);
    for (const b of summary.businesses) {
      const euros = (c: number) =>
        `€${(c / 100).toLocaleString('en', { maximumFractionDigits: 0 })}`;
      console.log(
        `  ${b.slug.padEnd(16)} ${String(b.transactions).padStart(5)} transactions, cash ${euros(b.balanceCents)}` +
          (b.dipCents === null ? '' : `, known payment ahead ${euros(b.dipCents)}`),
      );
    }
    mkdirSync(FILES_DIR, { recursive: true });
    writeFileSync(`${FILES_DIR}techstore-statement.csv`, await techstoreStatementCsv(db), 'utf8');
    console.log(`Files to upload, dated ${summary.today}: ${FILES_DIR}`);
    const receipts = await techstoreReceipts(db);
    writeFileSync(`${FILES_DIR}receipt-new-purchase.pdf`, receipts.newPurchase);
    writeFileSync(`${FILES_DIR}receipt-laptop.pdf`, receipts.laptop);
    console.log('  techstore-statement.csv   Import: 8 movements, 2 already in the books');
    console.log('  receipt-new-purchase.pdf  New transaction, Add from a receipt');
    console.log('  receipt-laptop.pdf        To review, the laptop with no receipt: Add receipt');
    if (!summary.accountantLinked) {
      console.log(
        '  No accountant linked: set DEMO_ACCOUNTANT_EMAIL/PASSWORD and run npm run db:seed first',
      );
    }
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
