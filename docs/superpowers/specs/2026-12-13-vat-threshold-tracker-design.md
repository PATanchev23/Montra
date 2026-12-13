# VAT-threshold tracker — design

Date: 2026-12-13 · Branch: `vat-threshold-tracker` · Source: item 6 of
`../reports/Montra competitor logic review.md` (the tracker half; the VAT reserve for
registered shops is out of scope).

## Why

Bulgarian shop owners don't track their turnover against the VAT registration threshold, and
get fined for registering late. Since 1 January 2026 the threshold is measured over the
**calendar year** (not a rolling 12 months), and the registration application is due **within
7 days of the day the threshold is exceeded** (before 2026 it was by the 7th of the next
month). Example from the NRA's guidance: exceeded on 5 March → apply by 12 March.

Montra learns about sales only when a statement is imported, often monthly. A "you crossed
it" message can therefore arrive after the 7 days are gone. The tracker's real job is to warn
**ahead**: how close the owner is, how current that figure is, and when the current pace takes
them over.

Success: an owner who keeps importing statements is told well before crossing, and on crossing
is told the exact deadline. Anti-goal: a total that undercounts and lets someone cross
silently. When unsure, the tracker counts more, never less.

## Thresholds (statutory, by calendar year)

| Year | Threshold | Source |
|---|---|---|
| 2026 | €51,130 | ЗДДС as amended for 2026 |
| 2027 | €60,000 | ЗДДС чл. 96, ал. 7, ДВ бр. 110 of 8 Dec 2026 |
| 2028 | €70,000 | same amendment |
| 2029 | €75,000 | same amendment |

Years after 2029 use €75,000 until the law changes. Years before 2026 have no tracker (the old
rolling-12-month rule in leva is not modelled). The tracker only applies to businesses whose
currency is EUR; for any other currency it is not shown.

## Goals

1. A **VAT threshold panel** on the Cash Flow page for businesses not registered for VAT:
   counted income this calendar year, the threshold for that year, % used, amount left, the
   date the figure runs to, the forecast crossing date, and what is counted.
2. **Warnings** in the in-app alerts list and as push notifications at 70%, at 90%, when the
   forecast crosses the threshold before 31 December, and on crossing (with the 7-day deadline).
3. The accountant's **client list** shows each client's VAT standing.
4. A **"registered for VAT"** switch and a per-category **counted / not counted** choice,
   changeable by the owner or the accountant.
5. All text in English and Bulgarian.

## Non-goals

- VAT reserve / VAT amount inside each inflow for registered shops (separate later item).
- OSS / distance-sales thresholds, the EU small-enterprise scheme, the new чл. 97г
  registration on selling new buildings.
- Treating exempt supplies per чл. 96, ал. 2 precisely. The category exclusions are the
  owner's lever for that.
- Changing the mobile app's screens (it gets the warnings as push notifications already).
- MAI and the weekly summary email knowing about the tracker (later).
- Filing anything with the NRA.

## Decisions made with the user

- **What counts:** all income except own-account transfers (already excluded everywhere) and
  except categories the owner or accountant marks "not a sale". Montra pre-marks obvious
  non-sales by name.
- **Shape:** built into the existing forecast engine (approach A below).
- Behaviour as played back and agreed on 2026-12-13: panel on Cash Flow; warnings at 70%, 90%,
  forecast crossing and crossed, each told once per year; owner and accountant both see it and
  both can change its settings; customer refunds are not subtracted; the forecast runs only to
  31 December.
- **Records that start after 1 January:** both a visible warning and an optional "sales
  before Montra" opening figure. The warning disappears once the figure is entered.

## Approaches considered

- **A. In the existing forecast engine (chosen).** A `vatRegistered` flag on `Business`, a
  per-category table for the counted choice (like `Budget` and `CategoryForecast`), the
  calculation in `packages/shared/src/forecast.ts`, the result added to the cash-flow response,
  the alerts list, the push watchlist and the client overview. One read of the books, so all
  of them agree; the category merge already moves per-category rows and will move these too.
- **B. A separate VAT module and endpoint.** Self-contained, but reads the books a second time,
  still needs wiring into push and the client list, and a stored list of category names goes
  stale silently on merges, which makes it undercount.
- **C. A VAT flag on the `CategoryForecast` rows.** One table fewer, but couples two unrelated
  choices and changes a table that just shipped.

## The design

### Data

- `Business.vatRegistered Boolean @default(false)`. When true, the tracker is off: no panel
  figures, no warnings, and the client list shows "registered".
- New table `VatCategory` (`businessId`, `categoryKey`, `category`, `counted Boolean`,
  timestamps; key `businessId + categoryKey`). It covers income categories. A row records an
  explicit choice; a category with no row uses the default.
- **Default:** counted, unless its name matches the non-sales word list (my call on the list;
  the builder may extend it): loan/заем/кредит, owner/capital/собственик/капитал/вноска,
  refund/return/възстановяване/връщане, interest/лихва, grant/субсидия/грант,
  insurance payout/обезщетение. Matching is case-insensitive on the category name.
- **Merging categories** (`categories/service.ts`): rows of the merged names collapse into
  one row for the target. If any of them is counted (explicitly or by default), the result is
  counted. The safe side wins.
- **Sales before Montra** (decided with the user: both a warning and an opening figure):
  `Business.vatOpeningYear Int?` and `Business.vatOpeningCents Int?`, both set or both null
  (CHECK; cents ≥ 0). The figure is the counted sales of that year from before the first
  transaction in Montra. It is added to the total only for that year and is ignored in any
  other year.

### Calculation (shared engine)

`buildVatThreshold(ledger, vat)` in `packages/shared/src/forecast.ts`, pure and unit-tested.

- **Year tracked** = the calendar year of `ledger.today` (business time zone), with one
  exception (my call, the safe side): if the **previous** year (2026 or later) ended `crossed`
  or `maybe-crossed` and the business is still not marked registered, the tracker keeps
  showing the previous year until someone marks it registered. A crossing on 28 December,
  with its deadline in January, or a December statement imported in January, is never hidden
  by the new year starting.
- **Counted income** = the opening figure for that year (if any) plus the sum of INCOME
  entries dated 1 Jan to today of that year, not transfers, in counted categories.
  Future-dated entries are not counted as earned.
- **Crossed** = the first date the running total reaches the threshold (≥; my call, the safe
  side). **Deadline** = crossed + 7 days. If the opening figure alone reaches it, the crossing
  happened before Montra's records: `crossedDate` and `deadlineDate` are null and the copy
  says "before your records start. Contact your accountant now".
- **Figures run to** (`asOf`) = the date of the latest transaction in the books (any type)
  that is not after today. Shown as "from transactions up to …".
- **Records start** (`recordsStart`) = the date of the first transaction. **Incomplete** =
  `recordsStart` is after 1 January of the tracked year and there is no opening figure for
  that year. The panel then says "Your records start on 1 Jun, so earlier sales this year
  aren't counted. Add them" (opens the dialog). The figures are still shown.
- **Forecast crossing** (my call, after the builder check): stale books must not make the
  forecast late. So the projection starts from `asOf`, not from today. It is computed by the
  engine as if today were `asOf` (a `Ledger` built with `today = asOf`), so the days not yet
  imported are filled with projected income instead of counting as zero. The result is the
  first date after `asOf`, up to 31 December of the tracked year, on which counted income plus
  projected counted income reaches the threshold. Projected counted income uses the engine's
  daily income projection limited to counted categories. If the engine can only give total
  projected income per day, scaling it by counted ÷ total income over the 90 days to `asOf` is
  acceptable. Null when it does not happen by 31 December.
- **Level**, highest first:
  - `crossed`: the recorded total has reached the threshold.
  - `maybe-crossed`: not crossed in the records, but the forecast crossing date is on or
    before the real today. The figures are old enough that the owner may already be over.
    Copy: "Your books run to 30 Sep. At your pace you may have passed the threshold around
    4 Oct. Import your latest statement and talk to your accountant."
  - `forecast`: the forecast crossing date is after today and within the tracked year.
  - `90`, then `70`: share of the threshold used.
  - `none`.
- Returns null when the business is registered, the currency is not EUR, the tracked year is
  before 2026, or there are no transactions.

### API

- `cashFlowResponseSchema` gains `vat` (nullable): `year`, `thresholdCents`, `countedCents`,
  `leftCents`, `percent`, `asOf`, `recordsStart`, `incomplete`, `openingCents`,
  `crossedDate`, `deadlineDate`, `forecastDate`, `level`, and `categories` (each income
  category seen in the tracked year with its total, whether it is counted, and whether that is
  the default). `settings` gains `vatRegistered`. The response only grows, so the mobile app
  is unaffected.
- `PUT /businesses/:businessId/vat-settings` (OWNER or ACCOUNTANT, like `/cash-settings`):
  `{ registered: boolean, opening: { year, cents } | null, categories: [{ category, counted }] }`.
  Saving writes rows only for choices that differ from the default and removes the rest.
  Writing a category's row also clears any older row under the same key.
- `alertSchema` gains `kind: 'vat-threshold'` with `level`, `year`, `countedCents`,
  `thresholdCents`, `asOf`, `forecastDate`, `crossedDate`, `deadlineDate`. `buildAlerts` adds
  at most one, for the current level (none for `none`).
- `getWatchlist` gains `vat`. Push (`apps/api/src/modules/push/alerts.ts`) goes to every
  member with a phone, as all alerts do today:
  - `70` and `90`: once per year each, key `vat:<businessId>:<year>:<level>`.
  - `forecast`, `maybe-crossed` and `crossed` (my call, after the builder check): the key
    carries the date, `vat:<businessId>:<year>:<level>:<date>`, using the forecast date or the
    crossed date. A level is told again only when its date moves **earlier** than the one last
    told, as low-balance pushes already work (`lowKey`). A later import that moves the
    crossing earlier therefore corrects a deadline that was told too late. A move to a later
    date is not told.
  - Copy:
    - 70 / 90: "You've used 70% of the VAT threshold" · "€35,800 of €51,130 this year".
    - forecast: "You may pass the VAT threshold on 14 Nov" · "At this pace. Talk to your
      accountant about registering."
    - maybe-crossed: "You may already be over the VAT threshold" · "Your books run to 30 Sep.
      Import your latest statement."
    - crossed: "You passed the VAT threshold on 3 Nov" · "Registration is due by 10 Nov." When
      the deadline is already past: "The registration deadline was 10 Nov. Contact your
      accountant now."
    - Moved earlier: the same title, with "Earlier than we told you before" first in the body.
- The client overview's `alerts` gains `vat` (nullable): `level`, `percent`, `deadlineDate`,
  or `{ registered: true }`.

### Web

- **Cash Flow page:** a "VAT registration threshold · <year>" panel (sketch below), styled like
  the existing panels. Tone by level: neutral under 70%, warning at 70%, 90% and forecast,
  negative when crossed. For a registered business it is one line: "Registered for VAT, so the
  threshold tracker is off [Change]". Hidden when `vat` is null for another reason.

  ```
  VAT registration threshold · 2026
  €41,200 of €51,130  ████████████████░░░░  81%
  From transactions up to 30 Sep · €9,930 left
  At this pace you'll cross it around 14 Nov. Talk to your accountant before then.
  Counted: all income except Loans, Owner top-ups            [Change]
  ```

- **Change** opens a dialog in the style of `CashSettingsDialog`: the "registered for VAT"
  switch; "Sales this year before your Montra records" (an amount for the tracked year, shown
  only when `recordsStart` is after 1 January of it); and the tracked year's income categories
  with their totals and a counted checkbox, defaults marked as suggested. Viewers see it
  read-only.
- The panel shows the incomplete-records line when `incomplete`, and the `maybe-crossed` copy
  in the negative tone. When a previous year is being shown, the heading names that year.
- **Notifications** (`features/notifications/notices.ts`): the new alert kind, with its tone.
- **Accountant client list:** a VAT column or badge: "81%", "May cross 14 Nov", "Crossed,
  due 10 Nov", or "Registered".
- **Demo data:** the TechStore demo pays quarterly VAT, so it is registered. The demo must say
  so, and the panel shows the one-line registered state there.

### Wording

The tracker never states legal advice beyond the threshold, the date and the 7-day deadline.
It always points to the accountant. All strings exist in English and Bulgarian, through the
existing message catalogs. The i18n catalog test enforces it.

## Constraints (from the codebase)

- Engine maths stays pure in `packages/shared/src/forecast.ts`.
- Schema changes: a new Prisma migration after `20261213090000_transfer_pairs` (the newest), plus `schema.prisma` and
  `npx prisma generate -w @montra/api`.
- API responses only grow. Writes are OWNER or ACCOUNTANT, reads any member.
- Money in integer cents. Calendar dates as ISO dates in the business time zone.
- Commit style `feat:<Sentence>` / `fix:<Sentence>`.
- Tests: `npm test -w @montra/shared`, `-w @montra/api`, `-w @montra/web`, plus
  `npm run typecheck` and `npm run lint`.

## Left to the builder

- How exactly to project income per counted category (the scaling fallback above is allowed).
- Panel placement on the Cash Flow page and the exact layout of the client-list badge.
- Extending the non-sales word list, as long as the listed words are covered.
- Migration and table naming details.
