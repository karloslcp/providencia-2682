# Architecture

A server-rendered web app for one building: neighbours read it on their phones, and whoever administers the building that year records payments and expenses. Everything runs on Cloudflare's free plan.

See also: [data model](data-model.md) · [business rules](business-rules.md) · [deploying](deploy.md) · [backups](backups.md) · [importing the Sheet](import.md)

## The pieces

```mermaid
flowchart LR
  phone["Phone or computer"]

  subgraph cf["Cloudflare"]
    access["Access<br/>one-time PIN by email<br/>only in front of /app/*"]
    worker["Worker: providencia-2682<br/>Hono + server-rendered JSX"]
    cron["Cron, daily 00:05<br/>Guadalajara time"]
    d1[("D1 (SQLite)<br/>providencia")]
    receipts[("R2<br/>providencia-receipts")]
    backups[("R2<br/>providencia-backups")]
  end

  phone -- "/ , /deptos, /gastos, /cartel<br/>public, no login" --> worker
  phone -- "/app/*" --> access
  access -- "signed JWT" --> worker
  worker --> d1
  worker -- "receipts in and out<br/>(logged-in only)" --> receipts
  cron --> worker
  worker -- "nightly .sql dump" --> backups
```

- **One Worker** (`src/index.tsx`) serves every page, the small client script and the stylesheet. There's no separate front end or API: forms post to the Worker, which redirects back (post/redirect/get) with a `?ok=` or `?error=` message.
- **D1** holds all the data. Money is in integer centavos; dates are ISO strings.
- **R2** holds receipts (photos and PDFs) in a private bucket; the Worker streams them only to logged-in users. A second private bucket holds the nightly backups.
- **Cloudflare Access** puts a one-time PIN login in front of `/app/*`. The public pages never go through it.
- **The cron** runs daily: it creates the month's fee charges (idempotently, so a missed day catches up) and writes the backup.

## Public and logged-in, same pages

Most pages exist twice: `/gastos` for anyone, and `/app/gastos` for logged-in users. Both render the same view; the logged-in one gets two extra things, a `viewer` and the private data (`priv`), and shows names, receipts, links and admin controls.

```mermaid
flowchart TB
  req["GET /gastos or /app/gastos"] --> pub["loadPublicData()<br/>selects only public columns"]
  req -- "only /app" --> v["loadViewer()<br/>who, which role, since when"]
  req -- "only /app" --> priv["loadPrivateExtras()<br/>names, notes, receipts"]
  pub --> model["model.ts<br/>pure: report, statuses, lists"]
  model --> view["views/*.tsx"]
  v --> view
  priv --> view
  view --> html["HTML"]
```

**Privacy by construction:** the public loader (`src/db/public.ts`) never selects a private column (people's names, internal notes, contact details, receipts), so a public page can't leak one by mistake. Payees have a `public_label` ("Plomero", "Personal de limpieza") that the public site shows instead of their name. The building's available funds are masked on the public summary, and the amount isn't sent to logged-out visitors at all (there's a test for it).

## Signing in

```mermaid
sequenceDiagram
  participant P as Phone
  participant A as Cloudflare Access
  participant W as Worker
  participant D as D1

  P->>A: GET /app/
  A->>P: Login page: email, then a one-time PIN
  P->>A: PIN
  A->>P: CF_Authorization cookie (signed JWT)
  P->>W: GET /app/ with cookie (+ Cf-Access-Jwt-Assertion header)
  W->>W: verify JWT: RS256, team domain, AUD tag (jose, cached JWKS)
  W->>D: loadViewer(email): user, open term, substitutions, pending handover
  D-->>W: role and rights
  W->>P: page for that role (or "no access" if the email isn't a user)
```

- Access decides who may *try* (the "Vecinos" policy); the app's `users` table decides who's actually in and with which role. An email that passes Access but isn't an active user gets a polite "no access" page.
- `src/auth/access.ts` verifies the token on every `/app` request, so the Worker never trusts a request that skipped Access.
- **Local development:** with `DEV_ACCESS_EMAIL` in `.dev.vars`, requests from the same machine are treated as that user. The check uses the connecting IP, because `wrangler dev` rewrites the host to the real domain.
- Forms are protected against cross-site posts by Hono's CSRF middleware (Origin check).

## Roles

| Role | Who | Can |
| --- | --- | --- |
| Público | Anyone, no login | Summary (funds masked), apartments' status and history, expense list with public labels |
| Vecino | Any active user | The same with names and receipts, the Directorio, Personal |
| Administración | Whoever holds the open term, or an active substitute | Record payments and expenses, pay or skip recurring bills, change fees, edit the Directorio; the term holder also names substitutes and starts the handover |
| Superadmin | Set by hand (`users.base_role`) | Everything, always: users, the first term, acting for an absent outgoing admin, voiding any record |

The role isn't stored per user: `effectiveRole()` (`src/domain/roles.ts`) works it out on each request from the open term and the substitutions. Admin rights therefore start and end with the handover, never by date. Two more rules sit on top:

- **Recording pauses** while a handover is waiting for the incoming admin's confirmation, so the funds can't change under it.
- **Records lock** when their author's term or substitution ends: only the author, during the same term, or a Superadmin can void a payment or expense, or add receipts to it. See [business rules](business-rules.md#who-can-change-a-record).

## Code layout

| Path | What |
| --- | --- |
| `src/index.tsx` | The Worker: middleware, every route, the cron handler |
| `src/domain/` | Pure business rules, no I/O, fully unit-tested: dates, money, fees, the ledger, the monthly report, recurring bills, roles, the handover, labour benefits, form validation, backups |
| `src/db/` | D1 queries, one module per area. Every write goes through here and also writes to `audit_log` |
| `src/auth/access.ts` | Cloudflare Access JWT verification |
| `src/views/` | Server-rendered pages (`hono/jsx`), `model.ts` (shapes data for pages, pure), `styles.ts`, `client.ts` |
| `src/views/client.ts` | `/registro.js`: progressive enhancement only (payment preview, live public-text preview, receipt picker with previews and photo shrinking, filters). Every form works without it |
| `migrations/` | D1 schema, applied in order with `wrangler d1 migrations apply` |
| `scripts/import-sheet.ts` | One-time import of the Google Sheet export ([import.md](import.md)) |
| `test/` | Vitest: domain rules, form validation, and pages rendered to HTML |

## Conventions

- **Money** is integer centavos (`Cents`), formatted only at the edge (`formatCents`, es-MX).
- **Dates** are ISO strings: `IsoDate` (`2026-11-30`) and `Period` (`2026-11`). "Today" is always computed in `America/Mexico_City`. Timestamps (`created_at`, `voided_at`, …) are ISO in UTC.
- **Nothing is deleted.** Payments, expenses and charges are voided with a reason; voided rows stay visible, struck through, and never count in totals. Every change is in `audit_log` with before and after.
- **Spanish in the interface, English in the code.** Domain words that don't translate well keep their Spanish name (`cuota`, `al-corriente`, `con-adeudos`, `traspaso`).
- **Mobile first.** Big tap targets, one form open at a time, controls only for what the user can actually do.
- **No real data in the repository.** The Sheet export and import config live in `data/` (git-ignored); tests use made-up people.

## Running and testing

```sh
mise install && npm ci
npm test              # unit tests
npm run typecheck
npx wrangler d1 migrations apply providencia --local
npm run dev           # local Worker, local D1 and R2
```

Deploying and updating the live site: [deploy.md](deploy.md).
