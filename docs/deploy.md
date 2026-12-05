# Deploying to Cloudflare

Steps 1–8 set everything up by hand, once, so you see each piece; they're also the recipe for rebuilding it from scratch. Once the site is running, follow [Updating the live site](#updating-the-live-site) for every change merged to `main`. Everything here stays inside Cloudflare's free plans.

**Before you start:** R2 and Zero Trust (Access) both ask for a payment method when you turn them on, even on their free plans. Nothing is charged while usage stays within the free limits. This app's usage, with 10 apartments, is a tiny fraction of them.

You'll need:

- A Cloudflare account (free) with two-factor authentication on.
- Node.js (the version in `mise.toml`, or 22+), and npm.
- The domain, `providencia2682.fyi`.

Dashboard menus last checked: November 2026. Cloudflare renames things often; if a label differs, the [Cloudflare One docs](https://developers.cloudflare.com/cloudflare-one/) have the current path.

## 1. Put the domain on Cloudflare

1. In the [Cloudflare dashboard](https://dash.cloudflare.com), **Add a domain**, type `providencia2682.fyi`, and choose the **Free** plan.
2. Cloudflare shows two nameservers. At your registrar, replace the domain's nameservers with those two. The domain stays registered where it is.
3. Wait until the dashboard marks the domain **Active**: minutes to a few hours.

## 2. Log Wrangler in

Wrangler is Cloudflare's command-line tool; it's already a dev dependency.

```sh
npm install
npx wrangler login     # opens the browser to authorize
npx wrangler whoami    # confirms the account
```

## 3. Create the database (D1)

```sh
npx wrangler d1 create providencia
```

It prints a `database_id`. Paste it into `wrangler.toml`, replacing the zeros under `[[d1_databases]]`, and commit it. It isn't a secret: it's useless without access to the Cloudflare account. Keeping it committed means pulling new changes never conflicts with your local copy. Then create the tables in the real database:

```sh
npx wrangler d1 migrations apply providencia --remote
```

`--remote` targets Cloudflare; without it, Wrangler works on a local copy for development. Each future file in `migrations/` is applied the same way, once.

## 4. Create the receipts bucket (R2)

1. In the dashboard, open **R2 Object Storage** and complete the checkout to add R2 to the account. That's where it asks for the payment method.
2. Create the bucket:

```sh
npx wrangler r2 bucket create providencia-receipts
```

Leave it private and keep the **Standard** storage class: the free tier doesn't cover Infrequent Access. The Worker is the only way in, and only logged-in users get files.

3. Create the backups bucket, and have daily copies deleted after 90 days (see [backups.md](backups.md)):

```sh
npx wrangler r2 bucket create providencia-backups
npx wrangler r2 bucket lifecycle add providencia-backups diarios-90-dias diario/ --expire-days 90
```

## 5. Deploy the Worker on the domain

`wrangler.toml` already declares `providencia2682.fyi` as the Worker's custom domain, so the first deploy also creates the DNS record and the certificate:

```sh
npm run deploy
```

Open `https://providencia2682.fyi` (the certificate can take a few minutes the first time) and `https://providencia2682.fyi/health`, which should answer `{"ok":true}`.

The Worker also keeps its `*.workers.dev` address. Once the domain works, you can turn that off in **Workers & Pages → providencia-2682 → Settings → Domains & Routes**, so the site has a single address.

## 6. Protect the logged-in pages (Cloudflare Access)

Public pages need no login. Everything under `/app` goes through Cloudflare Access, which emails a one-time code: nobody needs a password or a Cloudflare account.

### 6.1 Create the Zero Trust organization

1. In the dashboard, select **Zero Trust**.
2. Choose a team name, for example `providencia2682`. It becomes `https://providencia2682.cloudflareaccess.com`, the address of the login page.
3. Pick the **Free** plan. It asks for payment details but doesn't charge.

### 6.2 Turn on One-time PIN

New organizations start with only the **Cloudflare** login method, which requires a Cloudflare account; your neighbours won't have one. One-time PIN is no longer added automatically, so add it:

1. Go to **Zero Trust → Integrations → Identity providers**.
2. Under **Your identity providers**, select **Add new identity provider**.
3. Select **One-time PIN**, and save.

### 6.3 Create the "Vecinos" policy

1. Go to **Zero Trust → Access controls → Policies → Add a policy**.
2. Name: `Vecinos`. Action: **Allow**.
3. Add an **Include** rule with selector **Emails**, and list each person's email, one per entry.
4. Save.

To give someone access later, add their email here (and add them as a user in the app). To remove access, remove it here.

### 6.4 Create the application

1. Go to **Zero Trust → Access controls → Applications → Create new application**.
2. Select **Self-hosted and private**. Name it `Providencia 2682`.
3. Select **Add public hostname**:
   - **Domain:** `providencia2682.fyi`, with no subdomain.
   - **Path:** `app`.
4. Select **Add public hostname** again with the same domain and path `app/*`. The two entries cover `/app` itself and everything below it.
5. Under **Access policies**, select the existing **Vecinos** policy.
6. Under authentication (**Configure how users will authenticate**):
   - Select only **One-time PIN**, and clear **Cloudflare** and any other provider.
   - Turn on **Apply instant authentication**, so users go straight to "enter your email" without a provider chooser.
7. **Session Duration:** 1 month, so neighbours don't have to log in every visit. It matters even more for the app installed on the phone: on iPhone it keeps its own login, apart from Safari's.
8. Select **Create**.

### 6.5 Connect the app to Access

1. In **Access controls → Applications**, select **Configure** on `Providencia 2682`.
2. Copy the **Application Audience (AUD) Tag**. It is on the **Basic information** tab; some versions of the dashboard show it under **Additional settings**.
3. In `wrangler.toml`, set:
   - `ACCESS_TEAM_DOMAIN = "https://providencia2682.cloudflareaccess.com"` (with your team name)
   - `ACCESS_AUD` to the tag you copied.
4. Commit those two values, like the `database_id`: neither is a secret.
5. Deploy again: `npm run deploy`.

### 6.6 Check it

1. In a private browser window, open `https://providencia2682.fyi/app`. You should land on a Cloudflare page asking for an email, never on the app itself.
2. Enter an email that is in the **Vecinos** policy and select **Send login code**. The code arrives from `noreply@notify.cloudflare.com`. It expires after 10 minutes and works once; asking for another code cancels the previous one.
3. An email not in the policy gets the same screen but no code. That's deliberate: the page never reveals who has access.

If a code says it "has already been used" on first try, an email security scanner opened the link first. Ask for a new code.

4. To check the installed app, open `https://providencia2682.fyi/instalar` on a phone, install it, open it from the home screen and log in. It should open on the logged-in summary from then on.

Access decides who can reach `/app`. The app then decides what each person can do there, from its own `users` table: someone in the Vecinos policy but not in that table gets an error. The logged-in pages also verify Access's signed token on every request, so a mistake in the Access setup can't expose private data.

## 7. Add yourself as Superadmin

```sh
npx wrangler d1 execute providencia --remote --command \
  "INSERT INTO users (email, name, apartment_id, base_role) VALUES ('you@example.com', 'Karlos', N, 'superadmin')"
```

Use your email, and your apartment's number (1–10) in place of `N`. From then on, users, roles and building-admin terms are managed from the app.

## 8. Import the Sheet

Follow [import.md](import.md). It runs once, before anyone records anything in the app.

## 9. Notifications

The bill reminders on the admin's phone ([architecture.md](architecture.md#notifications)) need a pair of keys that sign them. Make them once:

```sh
npm run vapid-keys
```

It prints two lines, `VAPID_PUBLIC_KEY=…` and `VAPID_PRIVATE_KEY=…`. Save each as a secret of the Worker (Wrangler asks for the value: paste what comes after the `=`):

```sh
npx wrangler secret put VAPID_PUBLIC_KEY
npx wrangler secret put VAPID_PRIVATE_KEY
```

Secrets take effect right away, without a deploy, and are never in the repository. Keep the private one only there: anyone with it could send notifications as the site. Don't make new keys unless you have to; everyone would have to turn notifications on again.

The 9:00 schedule comes from `wrangler.toml` (`crons`) and is set up by the deploy. To check, open the installed app on your phone, go to Administrar → "Avisos en este celular", turn them on, and tap "Enviar aviso de prueba". The morning job's results show in the Worker's logs (Cloudflare → Workers & Pages → providencia-2682 → Logs) as "Avisos: …" on days with reminders.

For local development, add the same two lines to `.dev.vars`, or another pair: phones can't receive from `localhost` anyway.

## Updating the live site

For every change merged to `main`:

1. Get the code and the tools it needs:

   ```sh
   git switch main
   git pull
   mise install        # in case mise.toml changed
   npm ci              # installs exactly what package-lock.json says
   ```

2. See whether there are new database migrations:

   ```sh
   npx wrangler d1 migrations list providencia --remote
   ```

   If it lists any, back up the database, then apply them:

   ```sh
   mkdir -p data
   npx wrangler d1 export providencia --remote --output=data/backup-$(date +%F).sql
   npx wrangler d1 migrations apply providencia --remote
   ```

   The backup goes to `data/`, which Git ignores; that's also why a fresh clone doesn't have the folder until you create it. While the export runs, the site can't read the database, for a few seconds at this size. D1's time travel (below) is a second safety net.

3. Deploy the Worker:

   ```sh
   npm run deploy
   ```

4. Check `https://providencia2682.fyi/health`, and the pages the change touched.

Migrations always go before the deploy: the new code may need the new tables, while the old code keeps working with them for the minute in between.

If a pull says your local `wrangler.toml` would be overwritten, it has values that aren't committed yet: `git stash`, `git pull`, `git stash pop`, then commit them (step 3).

## Day to day

| Task | Command |
| --- | --- |
| Run locally | `npm run dev` |
| Run tests | `npm test` |
| Deploy | `npm run deploy` |
| Apply new migrations | `npx wrangler d1 migrations apply providencia --remote` |
| See live logs | `npx wrangler tail` |
| Back up the database | `mkdir -p data && npx wrangler d1 export providencia --remote --output=data/backup-$(date +%F).sql` |
| Query the database | `npx wrangler d1 execute providencia --remote --command "SELECT ..."` |

D1 also keeps 7 days of point-in-time history on the free plan: `npx wrangler d1 time-travel restore providencia --timestamp=...` undoes a bad change.
