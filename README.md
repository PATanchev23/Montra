# Montra

Cash-flow management for small e-commerce businesses. Built for the National Autumn IT
Tournament, Distributed Applications category. The demo business is **TechStore**, a fictional
online electronics store.

## Architecture

```
apps/web  (React SPA)  ──REST /api/v1──▶  apps/api  (Fastify)  ──Prisma──▶  PostgreSQL
              ▲                                 ▲
              └──── packages/shared (Zod contract + types) ────┘
```

- **apps/web**: React, TypeScript, Vite, Tailwind CSS, Radix UI, Motion. TanStack Query holds
  server state and Zustand holds UI-only state (such as the theme).
- **apps/api**: Fastify REST API. All financial logic and persistence live here.
- **packages/shared**: Zod schemas shared by both sides. The API validates against them, and the
  web client checks every response against them.

All money is stored and sent as **integer cents**. The default currency is EUR.

## Prerequisites

- Node.js 22.12+ (24 recommended, see `.nvmrc`)
- PostgreSQL 17 running locally. On Windows: `winget install PostgreSQL.PostgreSQL.17`

## Getting started

```bash
npm install                          # also generates the Prisma client

# create the databases (adjust credentials to your install)
psql -U postgres -c "CREATE DATABASE montra;" -c "CREATE DATABASE montra_test;"

cp apps/api/.env.example apps/api/.env  # then set the DEMO_* accounts (see below)
npm run db:migrate                   # apply migrations
npm run db:seed                      # TechStore business + configured demo accounts
npm run db:demo                      # TechStore's books (and two clients'), dated from today

npm run dev                          # API on :4000, web on :5173
```

### Demo accounts

The seed creates the TechStore accounts for the competition judges and the presentation, but only
when their credentials are set in `apps/api/.env`. Nothing is hard-coded or committed.

| Variables                                                                   | Role                                                       |
| --------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `DEMO_OWNER_EMAIL`, `DEMO_OWNER_PASSWORD`, `DEMO_OWNER_NAME`                | OWNER: full access, onboarding already complete            |
| `DEMO_VIEWER_EMAIL`, `DEMO_VIEWER_PASSWORD`, `DEMO_VIEWER_NAME`             | VIEWER: read-only access to TechStore                      |
| `DEMO_ACCOUNTANT_EMAIL`, `DEMO_ACCOUNTANT_PASSWORD`, `DEMO_ACCOUNTANT_NAME` | ACCOUNTANT: keeps TechStore's books, and the demo clients' |

Passwords must be 10–128 characters. Re-running the seed is safe: it updates names and roles and
re-hashes a password only when its configured value changes.
The API reads the emails as well and refuses to change or delete these accounts (name, email,
password, password reset), so every judge finds the demo intact.

### Demo books

`npm run db:demo` replaces the books of TechStore and of two clients of the demo accountant (Rila
Outdoor and Bloom Cosmetics) with two years of history ending yesterday. It puts back what the
presentation shows, so run it after every rehearsal and on the morning of the talk:

- TechStore's forecast dips under its €5,000 warning level about 65 days out (a known stock
  pre-order), with insurance due in two days and the Advertising budget passed this month.
- This month's **To review** holds exactly four items: a payment entered twice, Google Ads filed
  under Software, an unusually large freight bill and a €899 laptop with no receipt.
- Rila Outdoor heads below zero within a month; Bloom Cosmetics is healthy, and not registered for
  VAT, so the client list shows its threshold standing.

It also writes the files the talk uploads to `demo-files/` (git-ignored), dated with those books:
`techstore-statement.csv`, a Bulgarian bank export whose columns match by themselves and whose
eight rows include two flagged as possible duplicates; `receipt-new-purchase.pdf`, for Add from a
receipt; and `receipt-laptop.pdf`, for To review's Add receipt on the €899 laptop.

Run `npm run db:seed` first, so the accountant exists to be linked. A database that is not on this
machine is refused unless its host is named: `npm run db:demo -- --host=<host>`.

### Authentication

The API issues a 15-minute access token (sent as `Authorization: Bearer …`) and a 30-day refresh
token in an HttpOnly, SameSite=Strict cookie scoped to `/api/v1/auth`. Refresh tokens rotate on
every use and are stored only as SHA-256 hashes; replaying a rotated token revokes all of that
user's sessions. Registration creates the account and its onboarding; the business is created
when onboarding completes.

`DELETE /auth/me` deletes the signed-in account after checking the password in the body (rate
limited like login). It ends every session and deletes each business the user owns alone, with all
of its transactions and imports; a business with another owner is kept. Users reach it from
Settings → Delete account.

**Profile and password (Settings → Profile).** `PATCH /auth/me` saves the name and email; a new
email also needs the current password and must not belong to another account. `PUT /auth/password`
changes the password with the current one, keeps this session and signs out every other device.

**Forgotten password.** "Forgot password?" on the sign-in page asks `POST /auth/forgot-password`,
which emails a link (`/reset-password/<token>`, in the reader's language) through Resend when
`RESEND_API_KEY` is set. It answers the same whether or not the email has an account. The link
works once, for 60 minutes, and only its hash is stored; asking again retires the earlier link.
`POST /auth/reset-password` sets the new password and ends every session, and sign-in says the
password has changed. Ended sessions are deleted rather than revoked, so an old device is simply
signed out instead of setting off the stolen-token check.

**Confirming the email.** Signing up emails a "confirm your email" link (`/verify-email/<token>`,
48 hours, once, in the reader's language); `POST /auth/verify-email` confirms it, signed in or not,
and only while the account still has the email the link was sent to. Until then the app shows a
reminder with **Send again** (`POST /auth/verify-email/resend`), and `GET /auth/me` says
`emailVerified: false`. A new email in Settings is unconfirmed again and gets its own link.
Invitations found by email (the Clients page list, and accepting there without the link) need a
confirmed email, so nobody can sign up with an accountant's address and take their invitations;
opening an invitation's link still works, since the link itself came to that inbox. Accounts from
before this existed count as confirmed.

**Weekly summary.** Settings → Notifications → **Weekly summary** (`PUT /auth/me/weekly-summary`,
kept on the server with the reader's language) sends a Monday email at 07:00 Sofia time to a
confirmed address: for each business the account can open (up to 10), last week's money in and out,
the balance today, what is due in the next 7 days, and a low-balance or over-budget warning. It runs
as a private Vercel Function on a schedule (`schedules.weekly-summary` in `vercel.json`, target
`api/weekly-summary`, built from `apps/api/src/weekly-summary.ts`), which only Vercel's scheduler
can call. Each email carries an idempotency key (account + week), so a repeated delivery sends
nothing twice; a run more than 12 hours late sends nothing. Try it after deploying with
`vercel schedules invoke weekly-summary`, and see past runs with
`vercel schedules executions list weekly-summary`.

**Push notifications (phone app).** Settings → Notifications → **Alerts on this phone** in the
mobile app asks the phone's permission and registers its Expo push token
(`PUT /auth/me/push-device`, with the app's language; `DELETE /auth/me/push-device` when switched
off and before signing out). Pushed in the phone's language: a budget going over its limit this
month, a payment due in the next 3 days (the 3 largest), the balance forecast to drop under the
warning level (once for the first day it does, and again only when that day moves earlier, saying
how many days sooner), and a payout that is late on its rhythm (once for each one expected). They go out as things
happen: after any successful change to a business's transactions, imports or budgets (from the
website or anywhere else), `src/modules/push/live.ts` checks that business once the answer has
been sent (`waitUntil`, so saving never waits on Expo) and pushes what the change brought about to
its people's phones. Every morning at 08:00 Sofia time a scheduled function
(`schedules.push-alerts`, built from `apps/api/src/push-alerts.ts`) catches payments that have
come within 3 days on their own. Each is told once (`PushSent`); a morning run more than 6 hours
late sends nothing, and phones the app was removed from are dropped. Tapping a
notification opens its business on Cash flow or Budgets. Delivery goes through Expo's push service
(no key needed; `EXPO_ACCESS_TOKEN` only if the Expo project turns on enhanced security). Try it
with `vercel schedules invoke push-alerts`.

| Variable                                        | Default    | Notes                                                  |
| ----------------------------------------------- | ---------- | ------------------------------------------------------ |
| `JWT_SECRET`                                    | random     | **Required in production**: 32+ random characters      |
| `ACCESS_TOKEN_TTL_MINUTES`                      | `15`       | 1–60                                                   |
| `REFRESH_TOKEN_TTL_DAYS`                        | `30`       | 1–365                                                  |
| `AUTH_RATE_LIMIT_MAX`, `REFRESH_RATE_LIMIT_MAX` | `10`, `30` | Requests per IP per minute (register + login, refresh) |

### Onboarding

A new account has no business yet. The signed-in user sets one up through `/api/v1/onboarding`:

| Endpoint                      | What it does                                                              |
| ----------------------------- | ------------------------------------------------------------------------- |
| `GET /onboarding`             | Current step, status and saved draft, to resume where the user left off   |
| `PUT /onboarding`             | Saves the current step and replaces the draft (partial, but validated)    |
| `POST /onboarding/complete`   | Creates the business and the user's OWNER membership from the saved draft |
| `GET /businesses/:businessId` | A business the caller belongs to, with their role (404 for anyone else)   |

Completion runs in one transaction and succeeds once per user: repeated or concurrent submissions
get `409 ONBOARDING_ALREADY_COMPLETED`, and an incomplete draft gets `422 ONBOARDING_INCOMPLETE`
with the missing fields. Access to the app comes from memberships, so VIEWER accounts (such as the
judges' demo account) never need to onboard.

**Changing the details later.** `PATCH /businesses/:businessId` (owner only) changes the name,
business type, currency and time zone, from Settings → Business. The currency can change only
while no money is recorded (no transactions, budgets, bank balance or warning level): every amount
is stored in it, so a change would relabel them, not convert them. `GET /businesses/:businessId`
says `currencyLocked`, and a change once locked gets `409 CURRENCY_LOCKED`. Accountants and viewers
see the details read-only; the demo accounts cannot change them.

In the web app, users without a business land on `/onboarding`: business details, financial
preferences, then a review. Each Continue saves to the API, so setup resumes at the same step on any
device; the dashboard opens only after the API confirms the business was created.

### Transactions and imports

Transactions live under `/api/v1/businesses/:businessId/transactions`: list (filter by `type`,
`category`, `from`/`to`; sort; paginate), read, create, `PATCH` and `DELETE`. Amounts are positive
integer cents in the business currency; `type` (`INCOME` or `EXPENSE`) gives the direction. Members
can read; only the OWNER can change anything, and the role is checked before a request body is read.

**Receipts.** A transaction can be added from a receipt, on the website (New transaction → Add
from a receipt, a photo or PDF) and on the phone (Transactions → +, Take a photo or Choose a
photo). The picture is shrunk on the device (a JPEG of at most 1,800 px, usually 100–400 KB; a PDF
is sent as it is, up to 3 MB) and sent as base64 to `POST …/receipts`. The API keeps it in Postgres
(`Receipt`, a `bytea`) and has the AI behind Ask Montra read it (`OPENAI_API_KEY`, `OPENAI_MODEL`):
the total, date, shop, a description and a category, choosing one of the business's own
categories when one fits. The form is filled in; the person checks it and saves, sending
`receiptId` with the transaction, which attaches the receipt. The currency is read from the symbol
beside the total, never guessed from the country: a Bulgarian receipt printing euro and leva side by
side gives the total in the business's currency, and a leva-only receipt is converted to euro (or
back) at the fixed rate of 1.95583. A receipt in any other currency fills in everything but the
amount. Without an OpenAI key the receipt is still kept, just not read.
`GET …/receipts/:receiptId` returns the file to any member; the transaction's details show it on
the website and the phone. `PATCH` with `receiptId` replaces it, `null` removes it; deleting the
transaction deletes its receipt, and a receipt never saved with a transaction is cleared after a
day.

Owners bring in existing data under `/api/v1/businesses/:businessId/imports`, from the official
Montra template (`MONTRA_TEMPLATE`, CSV or XLSX), any other CSV (`GENERIC_CSV`) or Excel workbook
(`GENERIC_EXCEL`), or a Revolut statement (`REVOLUT_STATEMENT`) as CSV, Excel or PDF, in three
steps:

1. **Upload** a `.csv`, `.xlsx` or Revolut `.pdf` (at most 4 MB, 5,000 rows) as the raw request body, with
   `?source=` and `&fileName=`. The response previews every record: valid, invalid (with row-level
   reasons and the original cells), duplicate, or possible duplicate, plus a summary.
2. **Map** columns (`PUT …/:importId/mapping`). Montra suggests a mapping from the headers, in
   English and Bulgarian (ignoring case, brackets and a trailing currency, so “Amount (EUR)” and
   “Сума, лв.” both map to the amount), and detects the date format and decimal separator where
   they are unambiguous. Without a type column, negative amounts are expenses. The preview's
   notices say how the file is read and which columns are left out.
3. **Confirm** (`POST …/:importId/confirm`). Nothing is saved before this; then every valid
   record is saved in one database transaction. `DELETE …/:importId` cancels instead.

**Revolut statements** are recognised by their columns (a CSV or Excel file sent as a generic one is
read as a statement when it is one), so there is nothing to map. Only completed rows in the
business's currency from the main account are kept; Revolut's fee is taken off its amount, and the
category comes from Revolut's transaction type. A **PDF** statement
(`src/modules/imports/revolutPdf.ts`) is read by where its text sits on the page: each table's
header line gives the columns, each line starting with a date is a transaction, and the small lines
under it give the reference and whether it was a card payment. The pending table (no balance
column) is left out, the statement's currency must be the business's, and the running balance is
checked row by row, with a notice if it does not add up. A PDF has no transaction ids, and prints
the date a payment completed where the CSV has the date it started, so a period imported from both
is matched only as possible duplicates.

The file itself is never stored: its parsed cells are kept only until the import is confirmed,
cancelled, or expires after 24 hours. Records with an external id (an External ID column) are never
imported twice. Records without one that match an existing transaction's date, type, amount and
description are flagged as possible duplicates and left out unless the owner includes them. The
template is at `/api/v1/imports/template?format=xlsx` (or `csv`).

**Transfers.** Money moved between the business's own accounts (to savings, between two bank
accounts, a currency exchange) is a transaction with `transfer: true`. It still moves the balance,
but it is neither income nor expense: totals, reports, budgets, the forecast's rates, the weekly
summary and the review checks leave it out. Anyone who can edit marks one by hand (the transaction
form's switch). An import marks them itself when the money appears on both sides: an incoming and
an outgoing transaction of the same amount, at most two days apart, from different files (or one
imported and one already in the books), each the only such match for the other, and both
descriptions worded as a transfer (a bank's own “Transfers in/out” category does not count) (“transfer”, “savings”, “own account”, “exchange”, or the Bulgarian “превод”,
“спестовна”, “собствена”, “обмяна”). Anything less certain is left as it is. Removing one side's
import makes the other side income or an expense again.

**Categories.** Every transaction says who chose its category (`categorySource`): a person
(`MANUAL`), the imported file (`FILE`), one of the business's rules (`RULE`), or how its shop was
filed before (`HISTORY`). Changing the category makes it `MANUAL`. Under
`/businesses/:businessId/categories`:

- **Rules** (`GET`, `POST rules`, `DELETE rules/:ruleId`): “anything whose description mentions
  `contains` goes under `category`”, for income, expenses, or both. Every import applies them; the
  longest matching text wins, the oldest rule among equals. With `applyToExisting`, the
  transactions a rule matches today are refiled too. A business has at most 200.
- **History**: a Revolut statement row with no rule takes the category its counterparty (who was
  paid, after the bank's “Payment from” or “To”) has had in at least 80% of three or more
  transactions over the last year, since a statement's own categories
  are only Revolut's transaction types. Other files keep their categories.
- **Merge** (`POST merge`): `GET …/transactions/categories` lists names that look like one
  category (the same once case, punctuation, plurals and words such as “costs” are set aside, or one letter apart), and
  merge (after a confirmation where names can be left out and the kept one chosen) moves every
  transaction, budget, forecast method and rule named by any of them to one name.
  Merged budgets add up.

Settings → Categories shows both. Rules and merges are for the OWNER and the ACCOUNTANT.

The interactive API reference is at http://localhost:5173/api/docs.

## Mobile app

`apps/mobile` is Montra on the phone (Expo SDK 58, iOS and Android): Home with the balance, the
90-day outlook and what is due this week under a sheet of recent activity; Transactions with
search, a type filter, details and adding one; Budgets with the cash flow; and Settings. It signs in
with the same accounts as the web app against the live API, in English and Bulgarian, light and
dark. Account creation, password resets, imports and reports stay on the web.

It is its own npm project, outside the workspaces, so React Native never shares the web app's
React and Vercel never installs it. It reuses `packages/shared` (the API contract) through Metro.

```bash
cd apps/mobile
npm install
npx expo start          # scan the QR code with Expo Go on your phone
npm run typecheck
```

The API address comes from `extra.apiUrl` in `app.json` (`https://www.montra-finance.com`);
`EXPO_PUBLIC_API_URL` overrides it, e.g. `http://<your-computer's-LAN-IP>:4000` for a local API.

**Ask Montra on the phone.** A swipe on the orb on Home opens MAI, the website's assistant: the same streamed answers and charts from `POST /businesses/:id/assistant/chat`, sent with `client: 'phone'` (shorter answers). An owner or accountant can ask it for a change (a budget, a transaction, the bank balance or warning level); it arrives as a card with **Apply** and **Dismiss**, and Apply makes it through the same endpoints the website uses. Saving a scenario stays on the web (the phone has no Simulations page). It needs `OPENAI_API_KEY` on the server like the website's; without one the tab says it is not switched on yet. The balance lines on Cash flow and in Ask Montra's charts can be read with a finger: drag along one (or tap it) to see the day and the balance.

**Adding a transaction on the phone.** For the owner or the accountant, Transactions has a **+**
in its header: a form with Add from a receipt (camera or photo library), the amount, money out or
in, the description, the category (the business's most used ones offered underneath) and the date.
With a receipt, Montra fills it in as on the website and the receipt is kept with the transaction;
the transaction's page shows it, and a tap opens it full screen. Viewers see no **+**.

**Notifications work in Expo Go too.** Settings → Notifications → **Alerts on this phone**
delivers the same two notifications two ways. In Expo Go, which cannot receive server push since
SDK 53 nor run in the background, the phone works them out itself (`src/notifications/local.ts`):
when Montra opens and every minute while it is open, it reads the budgets and upcoming payments and
tells at once a budget gone over or a payment due within 3 days, each once. A change made on the
website therefore shows up within a minute while the app is open, or the next time it is opened.
Payments further ahead are scheduled for 08:00 three days before, so those arrive with the app
closed. They show under Expo Go's name and icon; on iPhone they carry Montra's logo as the picture beside the text
(`src/notifications/logo.ts`). An installed build tied to an Expo project gets them pushed by the
server instead, with Montra's icon, the moment the website changes, even with the app closed: run
`npx eas-cli init` (writes `extra.eas.projectId` into `app.json`), set up push keys with
`npx eas-cli credentials` (Apple's push key needs an Apple Developer account; Android needs a
Firebase project's FCM V1 key, with its `google-services.json` in `android.googleServicesFile`),
then `npx eas-cli build`. The icons are in `assets/` (Android shows the Montra mark in the status
bar and the full logo beside the text; iOS always shows the app icon).

## Scripts

| Command              | What it does                                      |
| -------------------- | ------------------------------------------------- |
| `npm run dev`        | Runs API and web together with hot reload         |
| `npm test`           | Vitest across all workspaces (uses `montra_test`) |
| `npm run typecheck`  | TypeScript in every workspace                     |
| `npm run lint`       | ESLint                                            |
| `npm run build`      | Production builds of API and web                  |
| `npm run db:migrate` | Create and apply a migration in development       |
| `npm run db:seed`    | Seed deterministic TechStore data (idempotent)    |
| `npm run db:demo`    | Reset the demo books, dated from today            |
| `npm run db:reset`   | Drop, re-migrate, and re-seed the dev database    |

Integration tests run against `postgresql://postgres:postgres@localhost:5432/montra_test` by
default. Override it with `TEST_DATABASE_URL`.

## Project layout

```
apps/
  api/
    prisma/            schema, migrations, seed
    src/
      config/          validated environment
      plugins/         prisma, error envelope
      modules/         one folder per REST resource
    test/              integration tests (app.inject + test database)
  web/
    src/
      app/             shell (sidebar, top bar), router, providers
      api/             typed fetch client + TanStack Query hooks
      features/        dashboard, transactions, budgets, cashflow,
                       simulations, reports, settings, imports, assistant
      components/
        ui/            design-system primitives (Button, Panel, Select, Menu…)
        charts/        CapsuleBarChart, LineChart, DonutChart, Sparkline
        finance/       Amount, CategoryIcon, CapsuleProgress, LedgerRow
      demo/            TechStore sample data for the sign-in illustration
      stores/          Zustand (UI state only)
      styles/          design tokens
packages/
  shared/              Zod contract, money helpers
design/                visual reference for the interface
```

## Design system

All colour, radius and type decisions live as tokens in `apps/web/src/styles/index.css`.
Components only use semantic names (`bg-surface`, `text-muted`, `fill-chart-1`), so the dark
signature theme and the light theme stay in sync.

- **Lavender (`chart-1`)** is the analytical voice: charts, insights, simulations.
- **Teal (`accent`, `positive`)** is for primary actions, navigation, and money coming in.
- **Restrained red (`negative`)** is for expenses and unfavourable changes.
- The **capsule chart** (`components/charts/CapsuleBarChart.tsx`) is the signature
  visualisation. It has lavender capsules on slate tracks, a grouped mode for comparisons, and
  hatched capsules for projected months. Budgets and channel shares reuse the same shape as
  horizontal capsules.
- Every chart has a keyboard-accessible readout (arrow keys) and a screen-reader data table.

## Cash flow, budgets, simulations and reports

Every figure on these pages is computed by the API from the business's own transactions, by the
shared engine in `packages/shared/src/forecast.ts` (the web tests run the same engine):

- **Recurring payments**: a description paid once a month in at least three of the last six full
  months, and still paid last month or this one (rent, salaries, subscriptions). Each is projected
  on its usual day at the median of its last three amounts.
- **Payouts**: deposits whose description names a card processor, marketplace or courier
  (Stripe, PayPal, myPOS, Shopify, SumUp, Viva Wallet, Klarna, eMAG, Amazon, Etsy, and Econt and
  Speedy for cash on delivery; the list is `packages/shared/src/payouts.ts`), at least three on
  different days in the last 120. Each provider's usual gap and usual size are read from them, and
  it is projected on that rhythm (on a day of the month for a gap of 28–31 days; moved to Monday
  when it has never come at a weekend). One overdue by more than half its gap (two days at least)
  is **late**: an alert, a push, and a note on Cash flow → Payouts. One silent for four gaps (and
  four weeks) has stopped and is no longer expected.
- **Transactions dated after today** are projected as they are.
- **Everything else** is spread over the coming days at its daily rate over the last 90 days, per
  category. The likely range widens with the square root of time, scaled by how much the weekly
  net has varied.
- **Unless the category says otherwise** (Cash flow → How it’s forecast): a category can instead
  follow the same month last year, grown by a percentage (offered once a year of history covers
  it; the suggestion compares the last three months with a year earlier), take a share of each
  day's projected income (expenses only, such as card fees or a marketplace's commission; the
  suggestion is its share of the last 90 days' income), or cost a fixed amount a month. Transfers
  are never projected.

Cash flow shows the lowest balance ahead, how low the bottom of the likely range could go, and
the first day the forecast (or, sooner, its range) drops under the warning level. The warning
level may be negative, for a business with an overdraft.

A transaction file cannot say two things, so the owner enters them in the app: the **bank balance
today** (Cash flow → Bank balance; without it balances start from 0) and a **monthly limit per
expense category** (Budgets → Edit budgets, pre-filled from the last three months' averages).

| Endpoint (`/businesses/:id/…`) | What it does                                                             |
| ------------------------------ | ------------------------------------------------------------------------ |
| `GET cash-flow`                | 12 months of history, 3 projected, the 90-day balance and upcoming       |
| `PUT cash-settings`            | Bank balance today and the low-balance warning (OWNER)                   |
| `GET forecast-methods`         | How each category is forecast, with suggestions and the next 30 days     |
| `PUT forecast-methods`         | Sets one category's method; `average` goes back to the default (OWNER)   |
| `GET budgets?month=YYYY-MM`    | Spending against each limit, plus every category for the editor          |
| `PUT budgets`                  | Replaces every monthly limit (OWNER)                                     |
| `GET simulations`              | Ready-made what-ifs built from the business's own figures                |
| `GET simulations/run?<rule>`   | The plan with and without a rule; read-only, so viewers can run it       |
| `GET reports?year=YYYY`        | Profit and loss by category and quarter, monthly totals, top income      |
| `GET alerts`                   | Payments due in three days, overspent budgets, low balance, late payouts |

`apps/web/src/demo` now only feeds the illustration on the sign-in page.

## Ask Montra

The assistant in the top bar answers questions about the business and can prepare changes.

- **Built-in replies** answer the four suggested questions (with their charts) in the browser,
  from the same figures as the pages. They are also the fallback whenever the AI is unavailable.
- **With `OPENAI_API_KEY` set** (in `apps/api/.env`, or the host's environment), free text goes
  to OpenAI through the API; the key never reaches the browser. The model (`OPENAI_MODEL`,
  `gpt-5.4-mini` by default) gets a snapshot of the business (cash, budgets, categories, latest
  transactions) and tools to search transactions, read any month's budgets or a year's report, run
  a what-if and ask for recommended limits. Nothing is stored at OpenAI (`store: false`).
- **Charts on request.** Asked to show, plot or forecast something, the model calls `show_chart`
  and the answer carries a chart: the balance forecast (optionally against a what-if), money in
  and out by month, spending or income by category, or a month's budgets. The model only picks
  the chart and its title; the API computes every figure with the same services as the pages, and
  the panel draws it with the app's own chart components. At most three per answer.
- **Changes are proposals.** For an owner, the model can propose budgets, a new, edited or deleted
  transaction, the bank balance or warning level, or a scenario. The API only checks and returns
  them; the reader applies or dismisses each one, and applying goes through the usual endpoints
  (which check the role again). Viewers get the reading tools only.

| Endpoint (`/businesses/:id/…`) | What it does                                                            |
| ------------------------------ | ----------------------------------------------------------------------- |
| `GET assistant`                | Whether the model is on, and whether this reader may be offered changes |
| `POST assistant/chat`          | Streams an answer as newline-delimited JSON events (rate-limited)       |

## Accountants and shared access

A business can have more people than its owner. Each has a role:

| Role           | Can do                                                                              |
| -------------- | ----------------------------------------------------------------------------------- |
| **Owner**      | Everything, including the business's details, billing, and who has access           |
| **Accountant** | Keep the books: add, edit and import transactions, set budgets and the bank balance |
| **Viewer**     | See everything, change nothing                                                      |

- **Signing up as an accountant.** Sign-up asks whether you run a business or are an accountant.
  Someone running a business sets it up next, as its owner. An accountant goes to **Clients**
  (`/clients`) instead: their client firms with a button to open each, and the invitations sent to
  their email, which they accept there without needing the link. With no clients yet, it tells them
  to ask clients to invite their email. Accountants reach the page again from the business
  switcher (**All clients**).
- **Inviting.** In **Settings → People**, the owner enters someone's email and picks Accountant or
  Viewer. Montra emails them the link (`/invite/<token>`), in the owner's language, and also shows
  it to copy. Without email set up (no `RESEND_API_KEY`), or if sending fails, the owner sends the
  link on. The link works for 7 days and only for the account with that email; inviting the same
  email again gives a new link (and a new email) and retires the old one. Only a hash of the token
  is stored.
- **Email.** Invitations go out through [Resend](https://resend.com). Set `RESEND_API_KEY` and
  `EMAIL_FROM` (an address on a domain verified in Resend) in `apps/api/.env` or the host's
  environment.
- **Accepting.** Opening the link asks the person to sign in or sign up (with that email), then
  shows who invited them, to which business and as what. Accepting adds the business to their
  business switcher.
- **Each client at a glance.** The Clients page shows every firm with its balance today, money in
  and out this month, the last entry or edit and who made it, and what needs looking at: a balance
  falling under the warning level (or below zero) in the next 90 days, and budgets already over
  their limit. Firms that need attention come first.
- **What to review.** Under the clients, **To review** goes through each firm whose books the
  accountant keeps, a month at a time (`GET /clients/review?month=YYYY-MM`), and lists what to check,
  worked out from that firm's own history (no AI call, so it is the same each time): a payment
  entered twice (same amount and type within 3 days, the same shop), a category that doesn't match
  where that shop was filed before (3 times or more, and 3 times in 4), an expense 3× the usual for
  its category over the 6 months before, and an expense of €250 or more with no receipt (payments
  that come back every month, like rent or salaries, are left out). Each is fixed where it stands
  (**Move to …**, **Delete the copy** after a confirmation, **Add receipt**, or **Open**), or marked
  **Looks right**, which is remembered (`PUT /businesses/:id/review/checks`).
- **Who changed what.** Every transaction records who recorded it (by hand, or by confirming its
  import) and who last edited it. The transactions list shows the first name next to the source;
  the transaction's details show both names with the times.
- **Team activity.** The notification bell also says what the other people in the business did
  this week: who joined, who imported a file (and how many transactions), and who added or edited
  transactions by hand (one line per person and day). Nobody is told about their own actions.
  With desktop notifications on, these appear there too. **Settings → Notifications → Team
  activity** turns them off.
- **Several clients.** An accountant switches between client firms with the business switcher.
  Client firms do not count towards the accountant's own plan: only businesses they own do.
- **Removing and leaving.** The owner removes accountants and viewers; anyone but the owner can
  leave. The shared demo accounts cannot leave the demo business.
- **Ask Montra** offers changes to the owner and the accountant, not to viewers.

| Endpoint                                | What it does                                                                             |
| --------------------------------------- | ---------------------------------------------------------------------------------------- |
| `GET businesses/:id/members`            | Who has access (and, for the owner, pending invitations)                                 |
| `DELETE businesses/:id/members/:userId` | Remove someone (owner), or leave                                                         |
| `POST businesses/:id/invitations`       | Invite by email as accountant or viewer (owner); emails the link, returns its token once |
| `GET businesses/:id/activity`           | What the other people did this week: joined, imported, added or edited transactions      |
| `DELETE businesses/:id/invitations/:id` | Withdraw an invitation (owner)                                                           |
| `GET clients`                           | Each business you can open at a glance: cash, this month, last change, alerts            |
| `GET invitations`                       | Invitations waiting for the signed-in account's email                                    |
| `POST invitations/received/:id/accept`  | Accept one of them without its link (that email only)                                    |
| `GET invitations/:token`                | What an invitation offers, for the person holding the link                               |
| `POST invitations/:token/accept`        | Join with the invitation's role (the invited account only)                               |
