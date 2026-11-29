# Providencia 2682

Maintenance fees and expenses for a 10-apartment building, replacing a Google Sheet.

- **Public site, no login:** monthly report, each apartment's status and payment history (by apartment number), and the expense list with public labels.
- **Logged in:** tenants' and payees' names, private receipts, the employee page, and, for whoever administers the building this year, forms to record payments and expenses.

Everything runs on Cloudflare's free plan: one Worker (TypeScript + [Hono](https://hono.dev)) serves the pages and the API, D1 (SQLite) stores the data, R2 stores receipts, and Cloudflare Access handles login.

## Repository layout

| Path | What |
| --- | --- |
| `src/domain/` | Pure business rules: fees, applying payments, statuses, the monthly report, recurring expenses, labour benefits. No I/O, fully unit-tested |
| `src/index.ts` | The Worker: routes, the monthly cron |
| `migrations/` | D1 schema, applied with `wrangler d1 migrations apply` |
| `test/` | Vitest unit tests |
| `docs/` | Design notes and the deployment guide |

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
