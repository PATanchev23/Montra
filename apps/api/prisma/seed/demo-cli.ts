// `npm run db:demo`: resets the demo books (see demo.ts) in the database that
// DATABASE_URL names. Every transaction of the demo businesses is replaced,
// so a database that is not on this machine needs its host named:
//   npm run db:demo -- --host=<the host it prints>
import { loadEnv } from '../../src/config/env';
import { createDb } from '../../src/db';
import { loadSeedConfig } from './config';
import { resetDemoBooks } from './demo';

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
