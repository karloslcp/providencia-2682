# Importing the Sheet

A one-time import of the "Control de Fondos" Google Sheet. Run it after the migrations are applied (deploy guide, step 3) and before anyone records anything in the app.

1. In Google Sheets: **File → Download → Microsoft Excel (.xlsx)**. Create the `data/` folder if it isn't there (`mkdir -p data`) and save it as `data/Control_de_Fondos.xlsx`. `data/` is git-ignored, so it never reaches the repository.
2. Copy `scripts/import-config.example.json` to `data/import-config.json` and fill it in: the employee's name and start date, the public label for each payee who is a person, which payees are recurring bills, and the month when terms usually change hands (`termEndMonth`, 11 for November; a Superadmin can change it later in the app). It lives in `data/` because this repository is public and it holds people's names.
3. Generate the SQL and the report:

   ```sh
   npm run import:sheet -- data/Control_de_Fondos.xlsx > data/import-report.md
   ```

   The script reads the values the Sheet last calculated, so formulas that only work in Google Sheets (the `QUERY` in "Cuota de") don't matter. It writes `data/import.sql` and doesn't touch any database.

4. Read `data/import-report.md`:
   - **Mes por mes**: every month's figures recomputed by the app, checked against the Sheet's own rules. All should be ✓.
   - **Estado de cada departamento**: the app applies each payment to the oldest unpaid month. The script stops with an error if that disagrees with the months the Sheet marks as unpaid.
   - **Beneficiarios**: how each payee will appear on the public site. People's names are replaced by their label from the config file.
   - **Avisos**: amounts with fractions of a centavo, which are rounded to the nearest centavo, and public descriptions that named a person. For the current Sheet, the rounded amounts are what was actually paid.

5. Try it locally first, then for real:

   ```sh
   npx wrangler d1 execute providencia --local --file data/import.sql
   npx wrangler d1 execute providencia --remote --file data/import.sql
   ```

Apply it once, to a database holding only the migrations' seed data. Running it twice duplicates everything. If that happens, D1's time travel can restore the database to before the import (see the deploy guide's "Day to day").

What the Sheet doesn't record, and the import fills in:

| Field | Value |
| --- | --- |
| How each tenant paid | Cash, with the note "Importado de la hoja" |
| How each expense was paid | Left empty |
| Recurring bills | The ones in the config file (weekly salary, SIAPA monthly, CFE every two months), each due one period after its last payment |
| Opening balance | $0 at the first month with a charge (June 2025) |
| Who is in charge | Not imported: a Superadmin sets up the first term in the app, with the funds the current admin holds |
