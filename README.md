# Providencia 2682

Maintenance fees and expenses for a 10-apartment building, replacing a Google Sheet.

- **Public site, no login:** monthly report, each apartment's status and payment history (by apartment number), and the expense list with public labels.
- **Installable:** neighbours can add it to their phone's home screen as an app (`/instalar`).
- **Notifications:** the admin gets the bill reminders on their phone; each neighbour, their fee and their payments.
- **Logged in:** tenants' and payees' names, private receipts, the Directorio, the Personal page, the building's funds, and, for whoever administers the building this year, the screens to record payments and expenses, pay recurring bills, change fees and hand over the role.

Everything runs on Cloudflare's free plan: one Worker (TypeScript + [Hono](https://hono.dev)) serves the pages, D1 (SQLite) stores the data, R2 stores receipts and nightly backups, and Cloudflare Access handles login.

## Documentation

For a technical overview, start with [architecture](docs/architecture.md).

| Document | What |
| --- | --- |
| [docs/architecture.md](docs/architecture.md) | The pieces on Cloudflare, how a request flows, sign-in, privacy, roles, code layout and conventions |
| [docs/data-model.md](docs/data-model.md) | The database: tables, what's public and private, invariants, migrations |
| [docs/business-rules.md](docs/business-rules.md) | Fees, how payments are applied, the monthly report, recurring bills, the handover, who can change a record |
| [docs/deploy.md](docs/deploy.md) | Setting up Cloudflare by hand, and updating the live site |
| [docs/backups.md](docs/backups.md) | Nightly backups and how to restore |
| [docs/import.md](docs/import.md) | The one-time import from the Google Sheet |

## Repository layout

| Path | What |
| --- | --- |
| `src/index.tsx` | The Worker: routes, middleware, the daily jobs (charges and backup at 00:05, reminders at 9:00) |
| `src/domain/` | Pure business rules: no I/O, fully unit-tested |
| `src/db/` | D1 queries; every write is also logged in `audit_log` |
| `src/views/` | Server-rendered pages (`hono/jsx`), styles and the small client script |
| `src/auth/` | Cloudflare Access token verification |
| `migrations/` | D1 schema, applied with `wrangler d1 migrations apply` |
| `scripts/` | The one-time Sheet import |
| `test/` | Vitest unit tests |

## Local development

The Node.js version is pinned in `mise.toml`. With [mise](https://mise.jdx.dev) installed:

```sh
mise install        # once
npm ci              # npm 11+ runs only the install scripts listed in allowScripts
npm test            # unit tests
npm run typecheck
npm run dev         # local Worker with a local D1 and R2 (wrangler dev)
```

To use the logged-in pages locally without Cloudflare Access, create `.dev.vars` (git-ignored) with an email that exists in your local `users` table:

```sh
echo "DEV_ACCESS_EMAIL=you@example.com" > .dev.vars
```

It only works for requests from your own machine; deployed, every `/app` request needs a valid Access token.

Before `npm run dev` the first time, create the local database:

```sh
npx wrangler d1 migrations apply providencia --local
```

## Deploying

See [docs/deploy.md](docs/deploy.md). It walks through creating the D1 database, the R2 bucket, the Access application and the custom domain by hand, so you learn each Cloudflare piece.

## Data and privacy

Real data never goes in this repository. The one-time import reads an export of the Sheet from `data/`, which is git-ignored. Secrets live in Cloudflare (`wrangler secret put`) or in a local `.dev.vars` file, also git-ignored.
