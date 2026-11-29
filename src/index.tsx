import { Hono, type Context } from "hono";
import { csrf } from "hono/csrf";
import { accessToken, verifyAccess } from "./auth/access";
import { todayIn } from "./domain/dates";
import { parseCents } from "./domain/money";
import { monthlyReport } from "./domain/report";
import { addUser, AdminError, createFirstTerm, loadAdminState, setTenantNames, setTermEndMonth, updateUser } from "./db/admin";
import { createMonthlyCharges } from "./db/charges";
import { loadEmployees, loadPrivateExtras } from "./db/private";
import { loadPublicData } from "./db/public";
import { loadViewer, type Viewer } from "./db/session";
import { ExpensePage, NoAccessPage, PersonalPage, UsuariosPage } from "./views/app";
import { STYLES } from "./views/styles";
import { BitacoraPage, DeptoPage, DeptosPage, GastosPage, NotFoundPage, ResumenPage } from "./views/pages";
import { apartmentRows, deptoModel, gastosModel, pickPeriod, resumenModel } from "./views/model";

export interface Env {
  DB: D1Database;
  RECEIPTS: R2Bucket;
  TIMEZONE: string;
  ACCESS_TEAM_DOMAIN: string;
  ACCESS_AUD: string;
  /**
   * Local development only (.dev.vars): log in as this email without
   * Cloudflare Access. Ignored unless the request comes from this machine.
   */
  DEV_ACCESS_EMAIL?: string;
}

type AppEnv = { Bindings: Env; Variables: { viewer: Viewer } };
const app = new Hono<AppEnv>();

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

const categoryParam = (v: string | undefined) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

// ------------------------------------------------------------- public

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
  const m = deptoModel(data, Number(c.req.param("number")), t, Number(c.req.query("anio")) || undefined);
  if (!m) return c.html(<NotFoundPage buildingName={data.buildingName} />, 404);
  return c.html(<DeptoPage data={data} today={t} host="" m={m} />);
});

app.get("/gastos", async (c) => {
  const data = await loadPublicData(c.env.DB);
  const t = today(c.env);
  const m = gastosModel(data, pickPeriod(c.req.query("mes"), data, t), t, categoryParam(c.req.query("categoria")));
  return c.html(<GastosPage data={data} today={t} host="" m={m} />);
});

app.get("/bitacora", async (c) => {
  const data = await loadPublicData(c.env.DB);
  return c.html(<BitacoraPage data={data} today={today(c.env)} host="" />);
});

// ----------------------------------------------------------- logged in

/**
 * Everything under /app needs a valid Cloudflare Access token for an
 * email with an active user. The role is worked out on every request, so
 * a finished term or a revoked substitute takes effect immediately.
 */
const requireViewer = async (c: Context<AppEnv>, next: () => Promise<void>) => {
  // wrangler dev rewrites the host to the custom domain, so tell local
  // requests apart by the client IP, which Cloudflare sets in production
  // to the visitor's real address (it can't be faked from outside).
  const ip = c.req.header("cf-connecting-ip");
  const local = ip === "127.0.0.1" || ip === "::1";
  let email: string;
  if (local && c.env.DEV_ACCESS_EMAIL) {
    email = c.env.DEV_ACCESS_EMAIL.toLowerCase();
  } else {
    try {
      email = await verifyAccess(accessToken(c.req.raw), { teamDomain: c.env.ACCESS_TEAM_DOMAIN, aud: c.env.ACCESS_AUD });
    } catch (e) {
      console.warn(`Acceso rechazado: ${(e as Error).message}`);
      return c.html(<NoAccessPage email={null} reason="No pudimos confirmar tu sesión. Vuelve a entrar desde la página de inicio." />, 401);
    }
  }
  const viewer = await loadViewer(c.env.DB, email, today(c.env));
  if (!viewer) return c.html(<NoAccessPage email={email} reason="" />, 403);
  c.set("viewer", viewer);
  await next();
  c.header("Cache-Control", "private, no-store");
};
app.use("/app", requireViewer);
app.use("/app/*", requireViewer);
// Forms only from our own pages.
app.use("/app/*", csrf());

const loadAll = async (env: Env) => {
  const [data, priv] = await Promise.all([loadPublicData(env.DB), loadPrivateExtras(env.DB)]);
  return { data, priv };
};

app.get("/app", (c) => c.redirect("/app/"));
app.get("/app/", async (c) => {
  const { data, priv } = await loadAll(c.env);
  const t = today(c.env);
  const m = resumenModel(data, pickPeriod(c.req.query("mes"), data, t), t);
  return c.html(<ResumenPage data={data} priv={priv} viewer={c.get("viewer")} today={t} host={new URL(c.req.url).host} m={m} />);
});

app.get("/app/deptos", async (c) => {
  const { data, priv } = await loadAll(c.env);
  const t = today(c.env);
  return c.html(<DeptosPage data={data} priv={priv} viewer={c.get("viewer")} today={t} host="" rows={apartmentRows(data, t.slice(0, 7), t)} />);
});

app.get("/app/deptos/:number{[0-9]+}", async (c) => {
  const { data, priv } = await loadAll(c.env);
  const t = today(c.env);
  const m = deptoModel(data, Number(c.req.param("number")), t, Number(c.req.query("anio")) || undefined);
  if (!m) return c.html(<NotFoundPage buildingName={data.buildingName} />, 404);
  return c.html(<DeptoPage data={data} priv={priv} viewer={c.get("viewer")} today={t} host="" m={m} />);
});

app.get("/app/gastos", async (c) => {
  const { data, priv } = await loadAll(c.env);
  const t = today(c.env);
  const m = gastosModel(data, pickPeriod(c.req.query("mes"), data, t), t, categoryParam(c.req.query("categoria")));
  return c.html(<GastosPage data={data} priv={priv} viewer={c.get("viewer")} today={t} host="" m={m} />);
});

app.get("/app/gastos/:id{[0-9]+}", async (c) => {
  const { data, priv } = await loadAll(c.env);
  const e = data.expenses.find((x) => x.id === Number(c.req.param("id")));
  if (!e) return c.html(<NotFoundPage buildingName={data.buildingName} />, 404);
  return c.html(<ExpensePage data={data} priv={priv} viewer={c.get("viewer")} e={e} />);
});

app.get("/app/bitacora", async (c) => {
  const data = await loadPublicData(c.env.DB);
  return c.html(<BitacoraPage data={data} viewer={c.get("viewer")} today={today(c.env)} host="" />);
});

app.get("/app/personal", async (c) => {
  const t = today(c.env);
  const [data, employees] = await Promise.all([loadPublicData(c.env.DB), loadEmployees(c.env.DB, Number(t.slice(0, 4)))]);
  return c.html(<PersonalPage data={data} viewer={c.get("viewer")} employees={employees} today={t} />);
});

/** Receipts: private bucket, served only here, to logged-in users. */
app.get("/app/archivos/:id{[0-9]+}", async (c) => {
  const row = await c.env.DB.prepare("SELECT r2_key, mime, original_name FROM attachments WHERE id = ?")
    .bind(Number(c.req.param("id")))
    .first<{ r2_key: string; mime: string; original_name: string | null }>();
  const object = row ? await c.env.RECEIPTS.get(row.r2_key) : null;
  if (!row || !object) return c.text("No encontrado", 404);
  const name = (row.original_name ?? "comprobante").replace(/[^\w.\- ]+/g, "_");
  return new Response(object.body, {
    headers: {
      "Content-Type": row.mime,
      "Content-Disposition": `inline; filename="${name}"`,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    },
  });
});

// --------------------------------------------------------- superadmin

const superadminOnly = async (c: Context<AppEnv>, next: () => Promise<void>) => {
  if (c.get("viewer").role !== "superadmin") return c.html(<NotFoundPage buildingName="Providencia 2682" />, 404);
  await next();
};
app.use("/app/usuarios", superadminOnly);
app.use("/app/usuarios/*", superadminOnly);

app.get("/app/usuarios", async (c) => {
  const t = today(c.env);
  const [data, state] = await Promise.all([loadPublicData(c.env.DB), loadAdminState(c.env.DB)]);
  const report = monthlyReport(
    { openingBalanceCents: data.openingBalanceCents, charges: data.charges, payments: data.payments, expenses: data.expenses },
    t.slice(0, 7),
    t,
  );
  return c.html(
    <UsuariosPage
      data={data}
      viewer={c.get("viewer")}
      state={state}
      fundsCents={report.fondosDisponiblesCents}
      ok={c.req.query("ok")}
      error={c.req.query("error")}
      now={new Date().toISOString()}
    />,
  );
});

/** Runs a form action and comes back to the users page with a message (post/redirect/get). */
const action = (run: (c: Context<AppEnv>, form: Record<string, string>) => Promise<string>) => async (c: Context<AppEnv>) => {
  const body = await c.req.parseBody();
  const form = Object.fromEntries(Object.entries(body).map(([k, v]) => [k, typeof v === "string" ? v : ""]));
  try {
    const ok = await run(c, form);
    return c.redirect(`/app/usuarios?ok=${encodeURIComponent(ok)}`, 303);
  } catch (e) {
    if (!(e instanceof AdminError)) throw e;
    return c.redirect(`/app/usuarios?error=${encodeURIComponent(e.message)}`, 303);
  }
};

const money = (v: string | undefined) => {
  if (!v || !v.trim()) return 0;
  try {
    return parseCents(v);
  } catch {
    throw new AdminError(`“${v}” no es un monto válido.`);
  }
};

app.post(
  "/app/usuarios/nuevo",
  action(async (c, f) => {
    await addUser(c.env.DB, c.get("viewer"), { email: f.email ?? "", name: f.name ?? "", apartmentId: f.apartment ?? "", role: f.role ?? "" });
    return "Usuario agregado. Agrega también su correo a la política Vecinos en Cloudflare Access.";
  }),
);

app.post(
  "/app/usuarios/editar",
  action(async (c, f) => {
    await updateUser(c.env.DB, c.get("viewer"), c.req.query("email") ?? "", {
      name: f.name ?? "",
      apartmentId: f.apartment ?? "",
      role: f.role ?? "",
      active: f.active ?? "1",
    });
    return "Cambios guardados.";
  }),
);

app.post(
  "/app/usuarios/inquilinos",
  action(async (c, f) => {
    const names = new Map<number, string>();
    for (const [k, v] of Object.entries(f)) if (/^apt-\d+$/.test(k)) names.set(Number(k.slice(4)), v);
    await setTenantNames(c.env.DB, c.get("viewer"), names);
    return "Nombres guardados.";
  }),
);

app.post(
  "/app/usuarios/mes",
  action(async (c, f) => {
    await setTermEndMonth(c.env.DB, c.get("viewer"), f.month ?? "");
    return "Mes guardado.";
  }),
);

app.post(
  "/app/usuarios/primer-turno",
  action(async (c, f) => {
    const startedAt = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(f.startedAt ?? "") ? f.startedAt! : new Date().toISOString();
    await createFirstTerm(c.env.DB, c.get("viewer"), {
      userEmail: f.user ?? "",
      cashCents: money(f.cash),
      transferCents: money(f.transfer),
      startedAt,
    });
    return "Turno registrado.";
  }),
);

app.notFound((c) => c.html(<NotFoundPage buildingName="Providencia 2682" />, 404));

export default {
  fetch: app.fetch,
  /**
   * Runs daily (wrangler.toml): creates the current month's charges if any
   * are missing. On the 1st that's all of them; any other day it's a no-op,
   * unless a run was missed, which this catches up.
   */
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    const period = today(env).slice(0, 7);
    ctx.waitUntil(
      createMonthlyCharges(env.DB, period).then((created) => {
        if (created.length) console.log(`Cuotas de ${period} creadas: ${created.length}`);
      }),
    );
  },
} satisfies ExportedHandler<Env>;

export { app };
