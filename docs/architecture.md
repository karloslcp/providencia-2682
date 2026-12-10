# Architecture

A server-rendered web app for one building: neighbours read it on their phones, and whoever administers the building that year records payments and expenses. Everything runs on Cloudflare's free plan.

See also: [data model](data-model.md) · [business rules](business-rules.md) · [deploying](deploy.md) · [backups](backups.md) · [importing the Sheet](import.md)

## The pieces

```mermaid
flowchart LR
  phone["Phone or computer<br/>browser or installed app"]

  subgraph cf["Cloudflare"]
    access["Access<br/>one-time PIN by email<br/>only in front of /app/*"]
    worker["Worker: providencia-2682<br/>Hono + server-rendered JSX"]
    cron["Cron, daily 00:05 and 9:00<br/>Guadalajara time"]
    d1[("D1 (SQLite)<br/>providencia")]
    receipts[("R2<br/>providencia-receipts")]
    backups[("R2<br/>providencia-backups")]
  end

  phone -- "public pages<br/>no login" --> worker
  phone -- "/app/*" --> access
  access -- "signed JWT" --> worker
  worker --> d1
  worker -- "receipts in and out<br/>(logged-in only)" --> receipts
  cron --> worker
  worker -- "nightly dump" --> backups
  worker --> push["Push services<br/>Google, Apple, Mozilla"]
  push -- "notifications<br/>(encrypted)" --> phone
```

- **One Worker** (`src/index.tsx`) serves every page, the small client script and the stylesheet. There's no separate front end or API: forms post to the Worker, which redirects back (post/redirect/get) with a `?ok=` or `?error=` message.
- **D1** holds all the data. Money is in integer centavos; dates are ISO strings.
- **R2** holds receipts (photos and PDFs) in a private bucket; the Worker streams them only to logged-in users. A second private bucket holds the nightly backups.
- **Cloudflare Access** puts a one-time PIN login in front of `/app/*`. The public pages never go through it.
- **The cron** runs twice a day. At 00:05 it creates the month's fee charges (idempotently, so a missed day catches up) and writes the backup. At 9:00 it sends the day's reminders: bills to the admins, fees to the neighbours ([notifications](#notifications)).
- **Push services** (Google's, Apple's, Mozilla's, depending on the phone) carry the notifications: the reminders at 9:00 and the payment notices as payments are recorded or voided. The Worker encrypts each one for its phone, so the push service can't read it.
- **The public pages** are Resumen (`/`), each apartment (`/deptos/N`), Gastos, Mi depto (an invitation to log in), Directorio (likewise), Instalar and the poster; the full list is under [pages](#pages).

## Pages

Long lists show 5 items: an apartment's payments, a payee's jobs, and "Últimos registros" on the admin home. "Ver 5 más" adds the next 5 to the same list, as many times as there are more; once more than 5 show, "Ver menos" goes back to the first 5 (`Paging` in `src/views/components.tsx`). Both are links to the same page with `?ver=N`, so without JavaScript they work by reloading. `/pwa.js` does it in place: it fetches that page, appends only the new items, and collapses without a request. Lists that grow with time otherwise go month by month (Gastos, Cambios del mes).

The tabs are Resumen, Gastos and, in the middle, **Deptos** for admins or **Mi depto** for everyone else, logged out included. The list of apartments is on Resumen for everyone, and on Deptos for admins, with the month's collection.

```mermaid
flowchart LR
  who{"Who's looking?"}
  who -- "logged out" --> pub["Resumen · Mi depto · Gastos<br/>Mi depto invites to log in"]
  who -- "neighbour" --> vec["Resumen · Mi depto · Gastos<br/>Mi depto is their apartment"]
  who -- "admin, substitute<br/>or superadmin" --> adm["Resumen · Deptos · Gastos<br/>+ Administrar in the top bar"]
  pub & vec & adm --> list["Resumen's list → any apartment<br/>back link: Resumen"]
  adm --> dlist["Deptos' list → any apartment<br/>back link: Departamentos"]
```

| Public | Logged in (`/app/…`) | What |
| --- | --- | --- |
| `/` | `/app/` | Resumen: the month's report, apartments' status, Cambios del mes, with arrows to other months |
| | `/app/deptos` | The admins' tab (role Administración or above): "Registrar pago de cuota", the month's Cobranza (collected and still owed), and every apartment with what it paid this month. Anyone else is sent to "Mi depto" |
| `/mi-depto` | `/app/mi-depto` | The tab for everyone else. Logged in: your own apartment, as a tab (no back link), with "Avisos en este celular". Logged out: an invitation to log in. An account with no apartment is told to ask for it to be linked |
| `/deptos/N` | `/app/deptos/N` | One apartment's status and fees by year, reached from a list. Its back link returns to that list: Resumen (`?desde=resumen`) or, for admins, Deptos (`src/views/nav.ts`). Whoever can record also sees "Registrar pago de Depto N" |
| `/gastos` | `/app/gastos`, `/app/gastos/ID` | Expenses by month; one expense with its receipts. Whoever can record also sees "Registrar gasto" and, on the current month, "Por pagar" |
| `/directorio` | `/app/directorio`, `/app/directorio/ID` | Public: a page inviting to log in. Logged in: contacts, "Frecuentes" first, and each payee's profile and jobs. Whoever can record also sees "Registrar pago a …" on a profile |
| | `/app/reporte?mes=YYYY-MM` | The monthly report as a printable document to share (below) |
| | `/app/personal` | The cleaning person's weekly pay and labour benefits |
| | `/app/inicio` | Admin home: Por pagar, Registrar pago and gasto (also on the Deptos and Gastos tabs), Avisos, Últimos registros, and "Más opciones": Reporte del mes, Cuotas, Pagos recurrentes, Directorio, Suplentes and Traspaso (term holder or Superadmin), Personal, Usuarios (Superadmin), Cartel con QR |
| `/cartel` | | Letter-size poster for the lobby with the site's QR code |
| | `/app/pagos/nuevo`, `/app/gastos/nuevo` | The forms to record. `?volver=` says which page opened them (the admin home, Deptos, an apartment, Gastos, a Directorio contact): the form's back link goes there, and so does a saved payment, with its confirmation; a saved expense opens the expense. From a contact, `?beneficiario=ID` comes with it: that payee is already chosen, with the description of their last job and, if they've only been paid under one category, that category. Only those pages are accepted (`src/views/nav.ts`); anything else means the admin home |
| `/instalar` | `/app/instalar` | How to install the site as an app on the phone (below) |
| `/abrir` | | Where the installed app opens: the logged-in home with a working session, the public one otherwise |
| `/sin-conexion` | | Shown by the service worker when a page can't load |
| | `/app/avisos`, `/app/avisos/clave`, `/app/avisos/prueba` | JSON, for the notifications box: save or remove this phone (POST, DELETE), get the public key, send a test. For whoever administers and anyone linked to an apartment |

Plus `/favicon.svg`, `/favicon.png`, `/favicon.ico`, `/apple-touch-icon.png`, `/icon-192.png`, `/icon-512.png`, `/icon-maskable.png`, `/icon-badge.png` (the building icon, `src/views/icon.ts`; the badge is the white shape Android shows in the status bar), `/manifest.webmanifest`, `/sw.js`, `/pwa.js`, `/qr.svg`, `/registro.js`, `/styles.css`, `/robots.txt` (nothing is indexed) and `/health`.

Pages link the stylesheet and scripts with a version made from their content (`/styles.css?v=…`, `src/views/assets.ts`). Versioned requests are cached for a year, so a deploy that changes them reaches every phone on its next page load, including the installed app.

### The report to share

`/app/reporte` (`src/views/report.tsx`) is a standalone page, without the app's header and tabs, laid out to print on letter paper or save as PDF from the browser's print dialog. It shows the same figures as the Resumen for one month (by default the last closed one): funds, each apartment's status and what it paid, expenses by category and in detail, and the Cambios del mes. It never shows names. The footer, at the end of the last page, has the site's address and QR code and says how to get access; on a phone screen the code is hidden. It shows the funds, so it's only for logged-in users; whoever shares it decides who sees it.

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

### Installing as an app

The site can be installed on a phone's home screen as a Progressive Web App (`src/views/pwa.ts`, `src/views/install.tsx`): same pages, in their own window with the building's icon.

- **The manifest** (`/manifest.webmanifest`) gives the name, icons and colours (the install dialog shows the full "Providencia 2682"; the name under the icon is "Provi 2682", which fits on any home screen), and opens the app at `/abrir`. It sends to `/app/` only someone whose `CF_Authorization` cookie holds a valid, unexpired Access token for an active user, and everyone else to the public `/`, so nobody without an account is stuck on Access's login page. A cookie merely being there isn't enough: an expired one can linger in the browser. On iPhone, the installed app starts with a copy of Safari's cookies, so a neighbour already logged in in Safari opens straight into the logged-in home.
- **The service worker** (`/sw.js`) only steps in when a page fails to load for lack of connection, and shows `/sin-conexion` instead of the browser's error. It caches nothing else, so pages and figures are never out of date, and it leaves form posts and uploads alone. When the offline page changes, bump `CACHE` in `SW_JS` so phones fetch it again.
- **`/pwa.js`**, on every page, registers the service worker. On `/instalar` it keeps only this phone's steps (iPhone or Android), shows Chrome's own install button when Chrome offers one, and says so when the page is already open as the installed app.
- Every page ends with an "Instalar en tu celular" link, hidden once the site is running as the installed app (`@media (display-mode: standalone)`).
- The name and icon are read when the app is installed. Android picks up changes by itself within a day or so; on iPhone, the app has to be removed and added again (the `apple-mobile-web-app-title` meta tag sets the name it suggests).
- On iPhone, after that copy the installed app keeps its own cookies, apart from Safari's: logging in or out in one doesn't change the other. Access's session duration ([deploy.md](deploy.md#64-create-the-application)) decides how often anyone has to log in again.

### Notifications

Notifications ("avisos") use Web Push (`src/push/webpush.ts`, `src/db/push.ts`, `src/domain/notify.ts`, texts in `src/views/notices.ts`). There are two audiences:

- **Whoever administers** (the admin on duty, substitutes, superadmins): the bills in "Por pagar". Tapping one opens Gastos at "Por pagar".
- **Each apartment's neighbours** (users linked to that apartment): their fee, and their payments as they're recorded or voided. Only that apartment's phones get them. Tapping one opens the apartment's page.

Someone who is both (an admin who lives in the building) gets both. The rules for when are in [business-rules.md](business-rules.md#recurring-bills) and [business-rules.md](business-rules.md#fee-notifications).

```mermaid
sequenceDiagram
  participant P as Phone (browser or installed app)
  participant W as Worker
  participant D as D1
  participant S as Push service

  Note over P,W: Turning them on (once per phone)
  P->>W: GET /app/avisos/clave
  W-->>P: VAPID public key
  P->>P: tap "Sí, avisarme" → the phone asks permission
  P->>S: subscribe with the public key
  S-->>P: endpoint + the phone's keys
  P->>W: POST /app/avisos (endpoint, keys)
  W->>D: push_subscriptions (by email)

  Note over W,S: Sending (9:00 cron, or right after a payment)
  W->>D: who gets what today (role, apartment)
  W->>W: sign (VAPID) and encrypt for each phone
  W->>S: POST to the phone's endpoint
  S-->>P: notification
  S-->>W: 201, or 404/410 if the phone is gone
  W->>D: gone → delete the subscription
```

- **Turning them on:** "Avisos en este celular" (`src/views/avisos.tsx`) turns them on or off for that phone and sends a test. It's on the admin home and on your own apartment's page. Everyone with an account is also asked once ("¿Te avisamos de tu cuota?" or "¿Te avisamos de los pagos?"): at the top of every page in the installed app, and at the top of Resumen in the browser. On an iPhone without the app installed, it offers the steps to install it instead. "Ahora no" is remembered on that phone for 30 days. The browser's own permission question can only appear after a tap, which is why it's a button and not automatic. Texts by audience: `src/views/avisos-copy.ts`.
- **Where they work:** Chrome on Android (browser or installed app) and the installed app on iPhone (iOS 16.4 or newer). Safari on iPhone can't receive them unless the app is installed.
- **What's stored:** one row per phone in `push_subscriptions`: the push service's address for that phone and its keys, and whose it is. Who receives what is decided when sending, from that person's account that day: their role for the bills, their apartment for the fee. Someone who stops administering, or moves, stops getting them without anyone removing anything. A phone that uninstalls the app or blocks notifications is deleted the next time the push service says it's gone.
- **Sending:** at 9:00 the cron works out the day's bill and fee reminders and records them (`push_sent`, `fee_reminders_sent`) so a second run doesn't repeat them. Payment notices go out right after the payment is recorded or voided, in the background (`waitUntil`), so the admin doesn't wait for them. Each is signed with the site's VAPID key, so the push services know it comes from us, and encrypted for that phone, so the push service can't read it. The code uses only Web Crypto, no libraries; `test/webpush.test.ts` checks it by decrypting with Node's crypto.
- **Keys:** `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` are Worker secrets, made once with `npm run vapid-keys` ([deploy.md](deploy.md#9-notifications)). Without them, nothing about notifications is shown. Making new keys means everyone has to turn notifications on again.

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
| `src/views/` | Server-rendered pages (`hono/jsx`), `model.ts` (shapes data for pages, pure), `styles.ts`, `client.ts`. `report.tsx` and `poster.tsx` are standalone printable pages with their own styles; `icon.ts` and `qr.ts` hold the icons and the QR code, generated once; `pwa.ts` and `install.tsx` make the site installable |
| `src/views/client.ts` | `/registro.js`: progressive enhancement only (payment preview, live public-text preview, receipt picker with previews and photo shrinking, upload progress, inline PDF previews, Directorio search). Every form works without it |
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
