# Backups

Two layers protect the database:

1. **Time Travel** (built into D1, nothing to set up): restore the database to
   any minute of the last 7 days on the Free plan (30 on Workers Paid). Best
   for "someone made a mistake this morning".
2. **Daily backups** (this app): every night at 00:05 Guadalajara time, the
   Worker writes the whole database as a `.sql` file to its own private R2
   bucket, `providencia-backups`:
   - `diario/AAAA-MM-DD.sql`, one per day, deleted after 90 days;
   - `mensual/AAAA-MM.sql`, the copy from the 1st of each month, kept.

   They are plain SQL: you can open one in any editor to see what's inside.
   A backup is ~130 KB today, so years of them fit easily in R2's free tier.

Receipts (photos and PDFs) are not in these files; they live in the
`providencia-receipts` bucket. R2 stores them redundantly, and the app never
deletes a receipt, even when an expense is voided.

## Setting it up (once)

From the repository, logged in with `npx wrangler login`:

```sh
# The bucket. Private: nothing in it is reachable from the internet.
npx wrangler r2 bucket create providencia-backups

# Delete daily copies after 90 days (the monthly ones stay).
npx wrangler r2 bucket lifecycle add providencia-backups diarios-90-dias diario/ --expire-days 90

# Deploy, so the nightly job starts writing backups.
npm run deploy
```

The first backup appears the next night. To check, open the Cloudflare
dashboard → **R2 Object Storage** → `providencia-backups` → `diario/`.
In **Workers & Pages** → `providencia-2682` → **Logs**, each night shows a line
like `Respaldo: diario/2026-12-01.sql, mensual/2026-12.sql (441 filas, 128 KB)`.

## Restoring

Pick the file from the dashboard (or by date), then:

```sh
mkdir -p data

# 1. Keep a copy of the database as it is now, just in case.
npx wrangler d1 export providencia --remote --output data/antes-de-restaurar-$(date +%F).sql

# 2. Download the backup you want.
npx wrangler r2 object get providencia-backups/diario/2026-12-15.sql --remote --file data/restaurar.sql

# 3. Restore it: every table is emptied and filled with the backup's rows.
npx wrangler d1 execute providencia --remote --file data/restaurar.sql
```

The first lines of each file say when it was taken and which migrations the
database had. Restore into a database with the same migrations: a backup from
before a migration may not fit the tables after it. If you need to, restore
into a new database instead (`npx wrangler d1 create providencia-restaurada`,
apply the migrations up to the ones listed, then run step 3 against it).

For a mistake made in the last few days, Time Travel is quicker and loses
less:

```sh
npx wrangler d1 time-travel info providencia
npx wrangler d1 time-travel restore providencia --timestamp=2026-12-15T09:00:00-06:00
```

`data/` is in `.gitignore`: backups contain names and never go in the repo.
