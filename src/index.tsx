import { Hono } from "hono";
import { todayIn } from "./domain/dates";
import { loadPublicData } from "./db/public";
import { STYLES } from "./views/styles";
import { BitacoraPage, DeptoPage, DeptosPage, GastosPage, NotFoundPage, ResumenPage } from "./views/pages";
import { apartmentRows, deptoModel, gastosModel, pickPeriod, resumenModel } from "./views/model";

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
  c.header("Referrer-Policy", "same-origin");
  c.header("X-Content-Type-Options", "nosniff");
});

app.get("/robots.txt", (c) => c.text("User-agent: *\nDisallow: /\n"));
app.get("/health", (c) => c.json({ ok: true }));
app.get("/styles.css", (c) => {
  c.header("Cache-Control", "public, max-age=3600");
  return c.body(STYLES, 200, { "Content-Type": "text/css; charset=utf-8" });
});

const today = (env: Env) => todayIn(env.TIMEZONE || "America/Mexico_City");

app.get("/", async (c) => {
  const data = await loadPublicData(c.env.DB);
  const t = today(c.env);
  const m = resumenModel(data, pickPeriod(c.req.query("mes"), data, t), t);
  return c.html(<ResumenPage data={data} today={t} host={new URL(c.req.url).host} m={m} />);
});

app.get("/deptos", async (c) => {
  const data = await loadPublicData(c.env.DB);
  const t = today(c.env);
  return c.html(<DeptosPage data={data} today={t} host="" rows={apartmentRows(data, t.slice(0, 7), t)} />);
});

app.get("/deptos/:number{[0-9]+}", async (c) => {
  const data = await loadPublicData(c.env.DB);
  const t = today(c.env);
  const year = Number(c.req.query("anio")) || undefined;
  const m = deptoModel(data, Number(c.req.param("number")), t, year);
  if (!m) return c.html(<NotFoundPage buildingName={data.buildingName} />, 404);
  return c.html(<DeptoPage data={data} today={t} host="" m={m} />);
});

app.get("/gastos", async (c) => {
  const data = await loadPublicData(c.env.DB);
  const t = today(c.env);
  const category = Number(c.req.query("categoria"));
  const m = gastosModel(data, pickPeriod(c.req.query("mes"), data, t), t, Number.isInteger(category) && category > 0 ? category : null);
  return c.html(<GastosPage data={data} today={t} host="" m={m} />);
});

app.get("/bitacora", async (c) => {
  const data = await loadPublicData(c.env.DB);
  return c.html(<BitacoraPage data={data} today={today(c.env)} host="" />);
});

app.notFound((c) => c.html(<NotFoundPage buildingName="Providencia 2682" />, 404));

export default {
  fetch: app.fetch,
  async scheduled(_controller: ScheduledController, _env: Env, _ctx: ExecutionContext) {
    // Monthly charge generation lands in a later commit.
  },
} satisfies ExportedHandler<Env>;

export { app };
