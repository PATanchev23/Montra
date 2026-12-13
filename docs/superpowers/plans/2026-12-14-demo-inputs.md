# Demo inputs that cannot surprise us on stage — plan

Date: 2026-12-14 · Branch: `demo-polish` · Item 4 of the demo-polish list agreed in conversation
(no separate spec: the presentation plan `Montra Presentation Plan.pdf` is the authority).

## Goal

Every input the 10-minute demo feeds Montra is known to work, and two screens never disagree:

- the Cash flow chart's line passes through its own "lowest" marker, and MAI's answer to
  "When will cash be tightest?" shows that day in its chart (today both draw weekly samples, so
  a dip between samples is missed);
- `npm run db:demo` also writes the files the talk uploads, dated to match the books it just
  wrote: a Bulgarian bank statement CSV whose preview matches every column and flags exactly two
  possible duplicates, and two receipt PDFs (a new purchase for "Add from a receipt", and the
  €899 laptop's receipt for To review's "Add receipt", which must not raise a mismatch).

## Global constraints

- Engine maths stays pure in `packages/shared/src/forecast.ts`; responses only grow.
- Files go to `demo-files/` at the repo root, git-ignored (they are regenerated with the books).
- Receipts use fictional shop names (no real chain's receipt is imitated).
- Tests: `npm test -w @montra/shared`, `-w @montra/api`, `-w @montra/web`; `npm run typecheck`,
  `npm run lint`. Commit style `feat:<Sentence>` / `fix:<Sentence>` / `test:` / `docs:`.

### Task 0: Branch and commit the earlier polish work

- Rename the local, never-pushed `mer-ad-spend` branch to `demo-polish`.
- Commit items 1–3 (demo books, accountant, books watcher) as two commits.
- Expected: `git status` shows only files not part of this work (the presentation PDFs, the
  Word doc).

### Task 1: The balance series includes the lowest day

Files: `packages/shared/src/forecast.ts` (`weekly`, `buildCashFlow`), its test.

- RED: a ledger whose only dip is a known payment on a day that is not a multiple of seven:
  `buildCashFlow(...).balance` contains a projected point with `date === stats.lowestDate` and
  `balanceCents === stats.lowestCents`. Expected: fails today.
- GREEN: `weekly()` also keeps the index of the lowest day. Expected: passes, and the shared,
  API and web suites stay green.
- Commit: `fix:Draw the forecast's lowest day on the balance line`.

### Task 2: MAI's "tightest" chart shows the lowest day

Files: `apps/web/src/features/assistant/replies.tsx`, its test.

- RED: `buildReply('lowest', ...)` with a balance series whose lowest projected point would be
  dropped by the every-second-week thinning: the chart's categories include `stats.lowestDate`.
  Expected: fails today.
- GREEN: the thinning always keeps the lowest projected point. Expected: passes.
- Commit: `fix:Keep the lowest day in MAI's cash chart`.

### Task 3: The demo import file

Files: `apps/api/prisma/seed/files.ts` (new), `demo-cli.ts`, `.gitignore`, a test.

- RED: `demoImportCsv(entries, today)` gives a CSV (`Дата;Описание;Сума;Валута`, dd.mm.yyyy,
  comma decimals) that, uploaded through the imports service for TechStore after
  `resetDemoBooks`, previews with no missing columns, 8 records, exactly 2
  `POSSIBLE_DUPLICATE` and no invalid rows. Expected: fails (no such function).
- GREEN: two rows copy the latest Meta Ads and courier invoice exactly; six are new movements
  dated today. `db:demo` writes `demo-files/techstore-statement.csv`.
- Commit: `feat:Write the import file the demo uploads, dated with the books`.

### Task 4: The demo receipts

Files: `apps/api/prisma/seed/files.ts`, `books.ts` (fictional names), `demo-cli.ts`, a test.

- RED: `receiptPdf(...)` returns a valid one-page PDF (`%PDF-` header, `%%EOF`, the shop, the
  date and the total in its text); the laptop receipt's date and total equal the planted
  NO_RECEIPT row's. Expected: fails (no such function).
- GREEN: a minimal text PDF writer; `db:demo` writes `receipt-new-purchase.pdf` and
  `receipt-laptop.pdf`. Planted descriptions that name real chains become fictional ones.
- Manual check: read both PDFs once through the app's receipt reader with the local OpenAI key;
  the amounts and dates come back as written.
- Commit: `feat:Write the receipts the demo uploads`.

## Review focus

- A dip on the very last day, or today being the lowest day (index 0): no duplicate points.
- The CSV's duplicates must match on date, type, amount and normalised description.
- Receipts' dates are the business's dates (Europe/Sofia), not UTC.
