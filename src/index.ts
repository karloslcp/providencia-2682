import { Hono } from "hono";

export interface Env {
  DB: D1Database;
  RECEIPTS: R2Bucket;
  TIMEZONE: string;
  ACCESS_TEAM_DOMAIN: string;
  ACCESS_AUD: string;
}

const app = new Hono<{ Bindings: Env }>();

// The site is public but must never show up in search engines.
app.use("*", async (c, next) => {
  await next();
  c.header("X-Robots-Tag", "noindex, nofollow");
});

app.get("/robots.txt", (c) => c.text("User-agent: *\nDisallow: /\n"));

app.get("/health", (c) => c.json({ ok: true }));

app.get("/", (c) => c.text("Providencia 2682: en construcción"));

export default {
  fetch: app.fetch,
  async scheduled(_controller: ScheduledController, _env: Env, _ctx: ExecutionContext) {
    // Monthly charge generation lands in a later commit.
  },
} satisfies ExportedHandler<Env>;
