# Deploying to Cloudflare

This guide sets everything up by hand once, so you see each piece. After that, every update is `npm run deploy`. Everything here stays inside Cloudflare's free plans.

**Before you start:** R2 and Zero Trust (Access) both ask for a payment method when you turn them on, even on their free plans. Nothing is charged while usage stays within the free limits. This app's usage, with 10 apartments, is a tiny fraction of them.

You'll need:

- A Cloudflare account (free) with two-factor authentication on.
- Node.js 20 or later.
- Your domain, bought from any registrar.

## 1. Put your domain on Cloudflare

1. In the [Cloudflare dashboard](https://dash.cloudflare.com), **Add a domain**, type your domain, and choose the **Free** plan.
2. Cloudflare shows two nameservers. At your registrar, replace the domain's nameservers with those two. You keep the domain registered where it is.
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

It prints a `database_id`. Paste it into `wrangler.toml`, replacing the zeros under `[[d1_databases]]`. Then create the tables in the real database:

```sh
npx wrangler d1 migrations apply providencia --remote
```

`--remote` targets Cloudflare; without it, Wrangler works on a local copy for development. Each future file in `migrations/` is applied the same way, once.

## 4. Create the receipts bucket (R2)

1. In the dashboard, open **R2 Object Storage** and complete the checkout to add R2 to your account. That's where it asks for the payment method.
2. Create the bucket:

```sh
npx wrangler r2 bucket create providencia-receipts
```

Leave it private and keep the **Standard** storage class: the free tier doesn't cover Infrequent Access. The Worker is the only way in, and it checks who may see each file.

## 5. Deploy the Worker

```sh
npm run deploy
```

Wrangler prints a `https://providencia-2682.<your-subdomain>.workers.dev` address. Open it: you should see the site, and `/health` should answer `{"ok":true}`.

## 6. Use your domain

In the dashboard, open **Workers & Pages → providencia-2682 → Settings → Domains & Routes → Add → Custom domain**, and enter your domain. Cloudflare creates the DNS record and the certificate.

You can then turn off the `workers.dev` address on the same screen, so the site has a single address.

## 7. Protect the logged-in pages (Cloudflare Access)

Public pages need no login; everything under `/app` does.

1. In the dashboard, open **Zero Trust**. Choose a team name: it becomes `https://<team>.cloudflareaccess.com`. Pick the **Free** plan; it asks for payment details but doesn't charge.
2. **Access → Applications → Add an application → Self-hosted**:
   - Application domain: your domain, path `app`. Add a second entry for path `app/*` if the form asks for an exact path.
   - Session duration: 1 month, so neighbours don't have to log in every time.
3. Add a policy named "Vecinos" with action **Allow** and the rule **Emails** listing each person's email. Anyone not on the list can't get past the login screen.
4. Under **Login methods**, keep **One-time PIN**: Access emails a code, so nobody needs a password.
5. Open the application's **Overview** and copy its **Application Audience (AUD) Tag**.
6. In `wrangler.toml`, set `ACCESS_TEAM_DOMAIN` to `https://<team>.cloudflareaccess.com` and `ACCESS_AUD` to that tag. Deploy again: `npm run deploy`.

Access decides who can reach `/app`. The app decides what each person can do there, from its own `users` table: someone on Access's list but not in the table gets an error.

## 8. Add yourself as the first Superadmin

```sh
npx wrangler d1 execute providencia --remote --command \
  "INSERT INTO users (email, name, apartment_id, base_role) VALUES ('you@example.com', 'Karlos', NULL, 'superadmin')"
```

Set `apartment_id` to your apartment's number. From then on, users, roles and building-admin terms are managed from the app.

## 9. Import the Sheet

Coming in a later step. It reads an `.xlsx` export placed in `data/`, which Git ignores, and checks each month's report against the Sheet's before writing anything.

## Day to day

| Task | Command |
| --- | --- |
| Run locally | `npm run dev` |
| Run tests | `npm test` |
| Deploy | `npm run deploy` |
| Apply new migrations | `npx wrangler d1 migrations apply providencia --remote` |
| See live logs | `npx wrangler tail` |
| Back up the database | `npx wrangler d1 export providencia --remote --output=backup.sql` (keep it out of Git) |
| Query the database | `npx wrangler d1 execute providencia --remote --command "SELECT ..."` |

D1 also keeps 7 days of point-in-time history on the free plan: `npx wrangler d1 time-travel restore providencia --timestamp=...` undoes a bad change.
