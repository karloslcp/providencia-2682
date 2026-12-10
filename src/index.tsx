import { Hono, type Context } from "hono";
import { csrf } from "hono/csrf";
import { accessToken, verifyAccess } from "./auth/access";
import { addMonthsToPeriod, addMonths, todayIn, type IsoDate } from "./domain/dates";
import { formatCents, parseCents } from "./domain/money";
import { monthlyReport } from "./domain/report";
import {
  checkFiles,
  FormError,
  reasonText,
  validateExpense,
  validateFeeChange,
  validateHandoverDraft,
  validateOccurrence,
  validatePayee,
  validatePayment,
  validateRecurring,
  validateSubstitute,
  voidReason,
} from "./domain/forms";
import { billsToShow, expectedAmount, skipReason, type RecurringBill } from "./domain/recurring";
import { termEndNotice } from "./domain/handover";
import { canChangeRecord, canGetAvisos, canRecord, LOCKED_RECORD } from "./domain/roles";
import { addAttachments, loadFormOptions, loadRecent, recordExpense, recordPayment, voidRecord } from "./db/records";
import { addUser, AdminError, createFirstTerm, loadAdminState, setTenantNames, setTermEndMonth, updateUser } from "./db/admin";
import { formatPhone } from "./domain/contact";
import { backupDatabase } from "./db/backup";
import { createMonthlyCharges } from "./db/charges";
import { InstalarPage, OfflinePage } from "./views/install";
import { MANIFEST, PWA_JS, SW_JS } from "./views/pwa";
import { deptoNav, returnTo, withOk } from "./views/nav";
import { administers, PAGE, pageSize } from "./views/components";
import { assetCache } from "./views/assets";
import { deleteSubscription, notifyApartment, parseSubscription, saveSubscription, sendBillReminders, sendFeeReminders, sendTest } from "./db/push";
import { paymentRecorded, paymentVoided } from "./views/notices";
import type { Vapid } from "./push/webpush";
import { loadDirectory, loadPayeeProfile, savePayee } from "./db/directory";
import { applyFeeChange, loadFees, previewFeeChange } from "./db/fees";
import {
  actsForOutgoing,
  cancelHandover,
  confirmHandover,
  grantSubstitute,
  loadHandoverState,
  loadSubstitutes,
  rejectHandover,
  revokeSubstitute,
  saveHandoverDraft,
  sendHandover,
} from "./db/handover";
import { loadRecurring, payOccurrence, saveRecurring, skipOccurrence, weeklySalaryFor, type RecurringState } from "./db/recurring";
import { loadEmployees, loadPrivateExtras } from "./db/private";
import { loadPublicData, type PublicData } from "./db/public";
import { loadViewer, type Viewer } from "./db/session";
import { ExpensePage, NoAccessPage, PersonalPage, UsuariosPage } from "./views/app";
import { STYLES } from "./views/styles";
import { CLIENT_JS } from "./views/client";
import { GastoPage, InicioPage, PagoDetailPage, PagoPage, PaymentPreviewFragment, type PaymentDetail } from "./views/record";
import { CuotasConfirmPage, CuotasPage } from "./views/fees";
import { DirectorioLockedPage, DirectorioPage, PayeeFormPage, PayeePage } from "./views/directory";
import { PosterPage } from "./views/poster";
import { ReportPage } from "./views/report";
import { QR_SVG } from "./views/qr";
import { ICON_180_PNG, ICON_32_PNG, ICON_SVG, ICON_192_PNG, ICON_512_PNG, ICON_MASKABLE_PNG, ICON_BADGE_PNG } from "./views/icon";
import { SuplentesPage, TraspasoPage } from "./views/handover";
import { RecurrenteFormPage, RecurrentesPage } from "./views/recurring";
import { DeptoPage, DeptosPage, GastosPage, MiDeptoLockedPage, NoApartmentPage, NotFoundPage, ResumenPage } from "./views/pages";
import { apartmentRows, deptoModel, gastosModel, pickPeriod, previewPayment, resumenModel, periodBounds } from "./views/model";

export interface Env {
  DB: D1Database;
  RECEIPTS: R2Bucket;
  /** Daily database backups: private, separate from the receipts. */
  BACKUPS: R2Bucket;
  TIMEZONE: string;
  ACCESS_TEAM_DOMAIN: string;
  ACCESS_AUD: string;
  /**
   * Local development only (.dev.vars): log in as this email without
   * Cloudflare Access. Ignored unless the request comes from this machine.
   */
  DEV_ACCESS_EMAIL?: string;
  /** Notifications (docs/deploy.md): secrets made with `npm run vapid-keys`. Without them, notifications are off. */
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  /** Who the push services can contact about our notifications: a mailto: or https: URL. */
  VAPID_SUBJECT?: string;
}

function vapidOf(env: Env): Vapid | null {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return null;
  return { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT || "https://providencia2682.fyi" };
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
app.get("/directorio", async (c) => {
  const [data, count] = await Promise.all([
    loadPublicData(c.env.DB),
    c.env.DB.prepare("SELECT COUNT(*) AS n FROM payees").first<{ n: number }>(),
  ]);
  return c.html(<DirectorioLockedPage data={data} count={Number(count?.n ?? 0)} />);
});
app.get("/cartel", (c) => c.html(<PosterPage buildingName="Providencia 2682" host="providencia2682.fyi" />));
const ICON_CACHE = "public, max-age=604800";
app.get("/favicon.svg", (c) => c.body(ICON_SVG, 200, { "Content-Type": "image/svg+xml", "Cache-Control": ICON_CACHE }));
app.get("/favicon.png", (c) => c.body(ICON_32_PNG, 200, { "Content-Type": "image/png", "Cache-Control": ICON_CACHE }));
// Browsers that never read the page's <link> still ask for /favicon.ico; a PNG is fine there.
app.get("/favicon.ico", (c) => c.body(ICON_32_PNG, 200, { "Content-Type": "image/png", "Cache-Control": ICON_CACHE }));
app.get("/apple-touch-icon.png", (c) => c.body(ICON_180_PNG, 200, { "Content-Type": "image/png", "Cache-Control": ICON_CACHE }));
app.get("/qr.svg", (c) => c.body(QR_SVG, 200, { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=86400" }));
app.get("/icon-192.png", (c) => c.body(ICON_192_PNG, 200, { "Content-Type": "image/png", "Cache-Control": ICON_CACHE }));
app.get("/icon-512.png", (c) => c.body(ICON_512_PNG, 200, { "Content-Type": "image/png", "Cache-Control": ICON_CACHE }));
app.get("/icon-maskable.png", (c) => c.body(ICON_MASKABLE_PNG, 200, { "Content-Type": "image/png", "Cache-Control": ICON_CACHE }));
app.get("/icon-badge.png", (c) => c.body(ICON_BADGE_PNG, 200, { "Content-Type": "image/png", "Cache-Control": ICON_CACHE }));

// Installing the site as an app (src/views/pwa.ts).
app.get("/manifest.webmanifest", (c) =>
  c.body(MANIFEST, 200, { "Content-Type": "application/manifest+json; charset=utf-8", "Cache-Control": "public, max-age=3600" }),
);
// The service worker must be checked for updates every time, and served from the root to cover every page.
app.get("/sw.js", (c) => c.body(SW_JS, 200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-cache" }));
app.get("/pwa.js", (c) =>
  c.body(PWA_JS, 200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": assetCache(c.req.query("v") !== undefined) }),
);
app.get("/sin-conexion", (c) => c.html(<OfflinePage />));
// Where the installed app opens: the logged-in home only with a session that still works (a valid,
// unexpired Access token for an active user), so nobody without an account lands on Access's login
// page; otherwise the public summary, which has "Entrar". A leftover or expired cookie doesn't count.
app.get("/abrir", async (c) => {
  const session = await sessionEmail(c);
  const viewer = session.email ? await loadViewer(c.env.DB, session.email, today(c.env), c.env.TIMEZONE) : null;
  c.header("Cache-Control", "no-store");
  return c.redirect(viewer ? "/app/" : "/", 302);
});
app.get("/instalar", async (c) => c.html(<InstalarPage data={await loadPublicData(c.env.DB)} />));

app.get("/registro.js", (c) => {
  c.header("Cache-Control", assetCache(c.req.query("v") !== undefined));
  return c.body(CLIENT_JS, 200, { "Content-Type": "text/javascript; charset=utf-8" });
});
app.get("/styles.css", (c) => {
  c.header("Cache-Control", assetCache(c.req.query("v") !== undefined));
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

// The list of apartments is on Resumen; logged out, "Mi depto" invites to log in.
app.get("/mi-depto", async (c) => c.html(<MiDeptoLockedPage data={await loadPublicData(c.env.DB)} />));

app.get("/deptos/:number{[0-9]+}", async (c) => {
  const data = await loadPublicData(c.env.DB);
  const t = today(c.env);
  const number = Number(c.req.param("number"));
  const m = deptoModel(data, number, t, Number(c.req.query("anio")) || undefined);
  if (!m) return c.html(<NotFoundPage buildingName={data.buildingName} />, 404);
  const { back, tab } = deptoNav({ loggedIn: false, admin: false, own: false, fromResumen: true });
  return c.html(
    <DeptoPage
      data={data}
      today={t}
      host=""
      m={m}
      path={`/deptos/${number}`}
      back={back}
      tab={tab}
      ver={pageSize(c.req.query("ver"))}
      pageHref={withoutVer(c.req.url)}
    />,
  );
});

app.get("/gastos", async (c) => {
  const data = await loadPublicData(c.env.DB);
  const t = today(c.env);
  const m = gastosModel(data, pickPeriod(c.req.query("mes"), data, t), t, categoryParam(c.req.query("categoria")));
  return c.html(<GastosPage data={data} today={t} host="" m={m} />);
});

// The Bitácora was removed; old links and QR codes land on the summary.
app.get("/bitacora", (c) => c.redirect("/", 301));

// ----------------------------------------------------------- logged in

/**
 * Who's signed in, from Cloudflare Access's token. wrangler dev rewrites the
 * host to the custom domain, so local requests are told apart by the client
 * IP, which Cloudflare sets in production to the visitor's real address (it
 * can't be faked from outside); there, DEV_ACCESS_EMAIL stands in for Access.
 */
async function sessionEmail(c: Context<AppEnv>): Promise<{ email: string; error?: undefined } | { email: null; error: string }> {
  const ip = c.req.header("cf-connecting-ip");
  const local = ip === "127.0.0.1" || ip === "::1";
  if (local && c.env.DEV_ACCESS_EMAIL) return { email: c.env.DEV_ACCESS_EMAIL.toLowerCase() };
  try {
    return { email: await verifyAccess(accessToken(c.req.raw), { teamDomain: c.env.ACCESS_TEAM_DOMAIN, aud: c.env.ACCESS_AUD }) };
  } catch (e) {
    return { email: null, error: (e as Error).message };
  }
}

/**
 * Everything under /app needs a valid Cloudflare Access token for an
 * email with an active user. The role is worked out on every request, so
 * a finished term or a revoked substitute takes effect immediately.
 */
const requireViewer = async (c: Context<AppEnv>, next: () => Promise<void>) => {
  const session = await sessionEmail(c);
  if (session.email === null) {
    console.warn(`Acceso rechazado: ${session.error}`);
    return c.html(<NoAccessPage email={null} reason="No pudimos confirmar tu sesión. Vuelve a entrar desde la página de inicio." />, 401);
  }
  const email = session.email;
  const viewer = await loadViewer(c.env.DB, email, today(c.env), c.env.TIMEZONE);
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

// Deptos is the admins' tab; everyone else has "Mi depto", and every apartment's status on Resumen.
app.get("/app/deptos", async (c) => {
  const v = c.get("viewer");
  if (!administers(v)) return c.redirect("/app/mi-depto", 302);
  const { data, priv } = await loadAll(c.env);
  const t = today(c.env);
  return c.html(
    <DeptosPage
      data={data}
      priv={priv}
      viewer={v}
      today={t}
      host=""
      rows={apartmentRows(data, t.slice(0, 7), t)}
      period={t.slice(0, 7)}
      report={resumenModel(data, t.slice(0, 7), t).report}
      canRecord={canRecord(v.role, v.handoverPending)}
      ok={c.req.query("ok")}
    />,
  );
});

app.get("/app/deptos/:number{[0-9]+}", async (c) => {
  const { data, priv } = await loadAll(c.env);
  const t = today(c.env);
  const number = Number(c.req.param("number"));
  const m = deptoModel(data, number, t, Number(c.req.query("anio")) || undefined);
  if (!m) return c.html(<NotFoundPage buildingName={data.buildingName} />, 404);
  const v = c.get("viewer");
  const fromResumen = c.req.query("desde") === "resumen";
  const { back, tab } = deptoNav({ loggedIn: true, admin: administers(v), own: v.apartmentId === m.apartmentId, fromResumen });
  return c.html(
    <DeptoPage
      data={data}
      priv={priv}
      viewer={v}
      today={t}
      host=""
      m={m}
      path={`/app/deptos/${number}${fromResumen ? "?desde=resumen" : ""}`}
      back={back}
      tab={tab}
      ver={pageSize(c.req.query("ver"))}
      pageHref={withoutVer(c.req.url)}
      canRecord={canRecord(v.role, v.handoverPending)}
      ok={c.req.query("ok")}
    />,
  );
});

// "Mi depto": your own apartment, as a tab of its own (no back link).
app.get("/app/mi-depto", async (c) => {
  const { data, priv } = await loadAll(c.env);
  const t = today(c.env);
  const v = c.get("viewer");
  const apt = data.apartments.find((a) => a.id === v.apartmentId);
  if (!apt) return c.html(<NoApartmentPage data={data} viewer={v} />);
  const m = deptoModel(data, apt.number, t, Number(c.req.query("anio")) || undefined)!;
  return c.html(
    <DeptoPage
      data={data}
      priv={priv}
      viewer={v}
      today={t}
      host=""
      m={m}
      path="/app/mi-depto"
      back={null}
      tab="midepto"
      ver={pageSize(c.req.query("ver"))}
      pageHref={withoutVer(c.req.url)}
      canRecord={canRecord(v.role, v.handoverPending)}
      ok={c.req.query("ok")}
    />,
  );
});

app.get("/app/gastos", async (c) => {
  const { data, priv } = await loadAll(c.env);
  const t = today(c.env);
  const m = gastosModel(data, pickPeriod(c.req.query("mes"), data, t), t, categoryParam(c.req.query("categoria")));
  const v = c.get("viewer");
  const canPay = canRecord(v.role, v.handoverPending);
  // "Por pagar" belongs to now: only on this month's page, for whoever can pay.
  const due = canPay && m.nav.isCurrent ? await dueBills(c.env.DB, t) : [];
  return c.html(
    <GastosPage
      data={data}
      priv={priv}
      viewer={v}
      today={t}
      host=""
      m={m}
      canRecord={canPay}
      due={due}
      ok={c.req.query("ok")}
      error={c.req.query("error")}
    />,
  );
});

app.get("/app/gastos/:id{[0-9]+}", async (c) => {
  const { data, priv } = await loadAll(c.env);
  const id = Number(c.req.param("id"));
  // Voided expenses stay reachable from the list, to see what was voided and why.
  const e = data.expenses.find((x) => x.id === id) ?? data.voidedExpenses.find((x) => x.id === id);
  if (!e) return c.html(<NotFoundPage buildingName={data.buildingName} />, 404);
  const v = c.get("viewer");
  const info = priv.expenses.get(id);
  const record = { recordedBy: info?.recordedByEmail ?? "", createdAt: info?.createdAt ?? "" };
  return c.html(
    <ExpensePage
      data={data}
      priv={priv}
      viewer={v}
      e={e}
      canRecord={canChangeRecord(v, record)}
      locked={canRecord(v.role, v.handoverPending) && !canChangeRecord(v, record)}
      canRepeat={canRecord(v.role, v.handoverPending)}
      ok={c.req.query("ok")}
      error={c.req.query("error")}
    />,
  );
});

app.get("/app/bitacora", (c) => c.redirect("/app/", 301));

app.get("/app/instalar", async (c) => c.html(<InstalarPage data={await loadPublicData(c.env.DB)} viewer={c.get("viewer")} />));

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
      // Images and anything else stay sandboxed. Browsers won't display a
      // sandboxed PDF, so PDFs (uploaded by admins, checked by type) only
      // limit who may embed them, for the preview on the expense page.
      "Content-Security-Policy":
        row.mime === "application/pdf"
          ? "frame-ancestors 'self'"
          : "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    },
  });
});

// ----------------------------------------------------------- recording

/** Recording needs Administración (or Superadmin) and no handover awaiting confirmation. */
const recorder = async (c: Context<AppEnv>, next: () => Promise<void>) => {
  const v = c.get("viewer");
  if (!canRecord(v.role, v.handoverPending)) {
    return c.redirect(v.role === "vecino" ? "/app/" : "/app/inicio", 303);
  }
  await next();
};
const formOf = async (c: Context<AppEnv>) => {
  const body = await c.req.parseBody({ all: true });
  const form: Record<string, string> = {};
  const files: File[] = [];
  for (const [k, v] of Object.entries(body)) {
    for (const item of Array.isArray(v) ? v : [v]) {
      if (typeof item === "string") form[k] = item;
      else if (item instanceof File && item.size > 0) files.push(item);
    }
  }
  return { form, files };
};

app.get("/app/inicio", async (c) => {
  const v = c.get("viewer");
  if (v.role === "vecino") return c.redirect("/app/", 303);
  const t = today(c.env);
  const ver = pageSize(c.req.query("ver"));
  const [data, state, recent, recurring] = await Promise.all([
    loadPublicData(c.env.DB),
    loadAdminState(c.env.DB),
    loadRecent(c.env.DB, ver + PAGE),
    loadRecurring(c.env.DB),
  ]);
  const notice = state.openTerm ? termEndNotice(state.termEndMonth, state.openTerm.startedAt.slice(0, 10), t) : null;
  const due = billsToShow(recurring.bills, t).map((d) => ({ ...d, expectedCents: expectedFor(recurring, d.bill) }));
  return c.html(
    <InicioPage
      data={data}
      viewer={v}
      notice={notice}
      recent={recent}
      ver={ver}
      due={due}
      todayIso={t}
      canRecord={canRecord(v.role, v.handoverPending)}
      ok={c.req.query("ok")}
      error={c.req.query("error")}
    />,
  );
});

// Notifications on this phone ("Avisos", src/db/push.ts). The page's script calls these with JSON; another site
// can't, since a cross-site JSON request needs a CORS preflight this app never answers.
app.get("/app/avisos/clave", (c) => {
  const vapid = vapidOf(c.env);
  if (!vapid || !canGetAvisos(c.get("viewer"))) return c.json({ error: "Avisos no disponibles." }, 404);
  return c.json({ publicKey: vapid.publicKey });
});
app.post("/app/avisos", async (c) => {
  const v = c.get("viewer");
  if (!vapidOf(c.env) || !canGetAvisos(v)) return c.json({ error: "Avisos no disponibles." }, 404);
  const sub = parseSubscription(await c.req.json().catch(() => null));
  if (!sub) return c.json({ error: "Suscripción no válida." }, 400);
  await saveSubscription(c.env.DB, v.email, sub, c.req.header("user-agent") ?? null);
  return c.json({ ok: true });
});
app.delete("/app/avisos", async (c) => {
  const body = (await c.req.json().catch(() => null)) as { endpoint?: unknown } | null;
  if (typeof body?.endpoint === "string") await deleteSubscription(c.env.DB, c.get("viewer").email, body.endpoint);
  return c.json({ ok: true });
});
app.post("/app/avisos/prueba", async (c) => {
  const vapid = vapidOf(c.env);
  const v = c.get("viewer");
  if (!vapid || !canGetAvisos(v)) return c.json({ error: "Avisos no disponibles." }, 404);
  const apt = v.apartmentId === null ? null : (await loadPublicData(c.env.DB)).apartments.find((a) => a.id === v.apartmentId);
  const url = canRecord(v.role, false) ? "/app/gastos#por-pagar" : apt ? `/app/deptos/${apt.number}` : "/app/";
  return c.json(await sendTest(c.env.DB, vapid, v.email, url));
});

/** This page's address without ?ver=, for the "Ver más" links under its list. */
function withoutVer(url: string): string {
  const u = new URL(url);
  u.searchParams.delete("ver");
  return u.pathname + u.search;
}

/** Notifies an apartment about one of its payments after the response is sent, so the admin doesn't wait for it. */
function tellApartment(c: Context<AppEnv>, apartmentId: number, which: typeof paymentRecorded, amountCents: number, paidOn: IsoDate) {
  const vapid = vapidOf(c.env);
  if (!vapid) return;
  const t = today(c.env);
  c.executionCtx.waitUntil(
    notifyApartment(c.env.DB, vapid, apartmentId, t, c.env.TIMEZONE, (apt, status) => which(apt, amountCents, paidOn, status, t)).catch((e) =>
      console.error(`Aviso de pago fallido: ${(e as Error).message}`),
    ),
  );
}

app.get("/app/pagos/nuevo", recorder, async (c) => {
  const [data, options] = await Promise.all([loadPublicData(c.env.DB), loadFormOptions(c.env.DB)]);
  const depto = c.req.query("depto");
  const back = returnTo(c.req.query("volver"), data.apartments);
  return c.html(<PagoPage data={data} viewer={c.get("viewer")} options={options} todayIso={today(c.env)} values={depto ? { depto } : {}} back={back} />);
});

app.get("/app/pagos/vista-previa", recorder, async (c) => {
  const t = today(c.env);
  const data = await loadPublicData(c.env.DB);
  const apt = data.apartments.find((a) => a.id === Number(c.req.query("depto")));
  let amount = 0;
  try {
    amount = parseCents(c.req.query("monto") ?? "");
  } catch {
    /* incomplete amount while typing */
  }
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(c.req.query("fecha") ?? "") ? c.req.query("fecha")! : t;
  if (!apt || amount <= 0) return c.body(null, 204);
  return c.html(<PaymentPreviewFragment p={previewPayment(data, apt.id, amount, fecha, t)} label={apt.label} />);
});

app.post("/app/pagos/nuevo", recorder, async (c) => {
  const t = today(c.env);
  const { form } = await formOf(c);
  const [data, options] = await Promise.all([loadPublicData(c.env.DB), loadFormOptions(c.env.DB)]);
  const back = returnTo(form.volver, data.apartments);
  try {
    const p = validatePayment(form, { apartmentIds: options.apartments.map((a) => a.id), today: t, earliest: options.earliest });
    await recordPayment(c.env.DB, c.get("viewer"), p);
    tellApartment(c, p.apartmentId, paymentRecorded, p.amountCents, p.paidOn);
    const apt = data.apartments.find((a) => a.id === p.apartmentId)!;
    return c.redirect(withOk(back.href, `Pago de ${apt.label} por ${formatCents(p.amountCents)} registrado.`), 303);
  } catch (e) {
    if (!(e instanceof FormError)) throw e;
    return c.html(<PagoPage data={data} viewer={c.get("viewer")} options={options} todayIso={t} values={form} back={back} error={e.message} />, 400);
  }
});

app.get("/app/pagos/:id{[0-9]+}", async (c) => {
  const v = c.get("viewer");
  const [data, row] = await Promise.all([
    loadPublicData(c.env.DB),
    c.env.DB.prepare(
      `SELECT p.*, a.label, a.number, u.name AS recorder_name FROM payments p JOIN apartments a ON a.id = p.apartment_id
        LEFT JOIN users u ON u.email = p.recorded_by WHERE p.id = ?`,
    )
      .bind(Number(c.req.param("id")))
      .first<Record<string, unknown>>(),
  ]);
  if (!row) return c.html(<NotFoundPage buildingName={data.buildingName} />, 404);
  const p: PaymentDetail = {
    id: Number(row.id),
    apartmentLabel: String(row.label),
    apartmentNumber: Number(row.number),
    paidOn: String(row.paid_on),
    amountCents: Number(row.amount_cents),
    method: String(row.method),
    reference: row.reference === null ? null : String(row.reference),
    note: row.note === null ? null : String(row.note),
    recordedBy: String(row.recorder_name ?? row.recorded_by),
    recordedByEmail: String(row.recorded_by),
    createdAt: String(row.created_at),
    voidedAt: row.voided_at === null ? null : String(row.voided_at),
    voidReason: row.void_reason === null ? null : String(row.void_reason),
  };
  return c.html(
    <PagoDetailPage
      data={data}
      viewer={v}
      p={p}
      canRecord={canChangeRecord(v, { recordedBy: p.recordedByEmail, createdAt: p.createdAt })}
      locked={canRecord(v.role, v.handoverPending) && !canChangeRecord(v, { recordedBy: p.recordedByEmail, createdAt: p.createdAt })}
      ok={c.req.query("ok")}
      error={c.req.query("error")}
    />,
  );
});

app.post("/app/pagos/:id{[0-9]+}/anular", recorder, async (c) => {
  const id = Number(c.req.param("id"));
  const { form } = await formOf(c);
  try {
    const done = await voidRecord(c.env.DB, c.get("viewer"), "payments", id, voidReason(form.motivo));
    if (done) {
      const p = await c.env.DB.prepare("SELECT apartment_id, amount_cents, paid_on FROM payments WHERE id = ?")
        .bind(id)
        .first<{ apartment_id: number; amount_cents: number; paid_on: string }>();
      if (p) tellApartment(c, p.apartment_id, paymentVoided, p.amount_cents, p.paid_on);
    }
    return c.redirect(`/app/pagos/${id}?${done ? "ok=Pago%20anulado." : "error=Ese%20pago%20ya%20estaba%20anulado."}`, 303);
  } catch (e) {
    if (!(e instanceof FormError)) throw e;
    return c.redirect(`/app/pagos/${id}?error=${encodeURIComponent(e.message)}`, 303);
  }
});

app.get("/app/gastos/nuevo", recorder, async (c) => {
  const [data, options] = await Promise.all([loadPublicData(c.env.DB), loadFormOptions(c.env.DB)]);
  const back = returnTo(c.req.query("volver"), data.apartments, options.payees);
  // From a Directorio contact (?beneficiario=ID): that payee already chosen, with what they were paid for
  // last time, and the category when they've only ever been paid under one.
  const payee = options.payees.find((p) => String(p.id) === c.req.query("beneficiario"));
  const values: Record<string, string> = payee
    ? {
        beneficiario: String(payee.id),
        ...(payee.categoryIds.length === 1 ? { categoria: String(payee.categoryIds[0]) } : {}),
        ...(payee.lastDescription ? { descripcion: payee.lastDescription } : {}),
      }
    : {};
  const due = await dueBills(c.env.DB, today(c.env));
  return c.html(<GastoPage data={data} viewer={c.get("viewer")} options={options} todayIso={today(c.env)} values={values} back={back} due={due} />);
});

app.post("/app/gastos/nuevo", recorder, async (c) => {
  const t = today(c.env);
  const { form, files } = await formOf(c);
  const [data, options, recurring] = await Promise.all([loadPublicData(c.env.DB), loadFormOptions(c.env.DB), loadRecurring(c.env.DB)]);
  let id: number;
  try {
    const e = validateExpense(form, {
      categoryIds: options.categories.map((x) => x.id),
      payeeIds: options.payees.map((x) => x.id),
      today: t,
      earliest: options.earliest,
    });
    checkFiles(files);
    // "Es el pago pendiente …" ticked: record it as that bill's payment, so it leaves "Por pagar". Only if it still
    // matches (same payee and category, still due on that date); otherwise it's an ordinary expense.
    const [billId, dueOn] = (form.recurrente ?? "").split(":");
    const bill = recurring.bills.find(
      (b) => b.active && String(b.id) === billId && b.nextDueOn === dueOn && "id" in e.payee && b.payeeId === e.payee.id && b.categoryId === e.categoryId,
    );
    id = bill
      ? await payOccurrence(c.env.DB, c.get("viewer"), bill, { dueOn: bill.nextDueOn, spentOn: e.spentOn, amountCents: e.amountCents }, e.internalNote)
      : await recordExpense(c.env.DB, c.get("viewer"), e, options);
  } catch (e) {
    if (!(e instanceof FormError)) throw e;
    const due = billsToShow(recurring.bills, t).map((d) => ({ ...d, expectedCents: expectedFor(recurring, d.bill) }));
    return c.html(
      <GastoPage
        data={data}
        viewer={c.get("viewer")}
        options={options}
        todayIso={t}
        values={form}
        back={returnTo(form.volver, data.apartments, options.payees)}
        due={due}
        error={e.message}
      />,
      400,
    );
  }
  try {
    await addAttachments(c.env.DB, c.env.RECEIPTS, c.get("viewer"), id, files);
  } catch (err) {
    console.error(`Comprobantes del gasto ${id}: ${(err as Error).message}`);
    return c.redirect(`/app/gastos/${id}?error=${encodeURIComponent("El gasto se guardó, pero el comprobante no se pudo subir. Inténtalo de nuevo aquí.")}`, 303);
  }
  return c.redirect(`/app/gastos/${id}?ok=${encodeURIComponent("Gasto registrado.")}`, 303);
});

app.post("/app/gastos/:id{[0-9]+}/comprobantes", recorder, async (c) => {
  const id = Number(c.req.param("id"));
  const { files } = await formOf(c);
  try {
    if (files.length === 0) throw new FormError("Elige al menos un archivo.");
    checkFiles(files);
    const exists = await c.env.DB.prepare("SELECT recorded_by, created_at FROM expenses WHERE id = ? AND voided_at IS NULL")
      .bind(id)
      .first<{ recorded_by: string; created_at: string }>();
    if (!exists) throw new FormError("Ese gasto no existe o está anulado.");
    if (!canChangeRecord(c.get("viewer"), { recordedBy: exists.recorded_by, createdAt: exists.created_at })) throw new FormError(LOCKED_RECORD);
    await addAttachments(c.env.DB, c.env.RECEIPTS, c.get("viewer"), id, files);
    return c.redirect(`/app/gastos/${id}?ok=${encodeURIComponent("Comprobante agregado.")}`, 303);
  } catch (e) {
    if (!(e instanceof FormError)) throw e;
    return c.redirect(`/app/gastos/${id}?error=${encodeURIComponent(e.message)}`, 303);
  }
});

app.post("/app/gastos/:id{[0-9]+}/anular", recorder, async (c) => {
  const id = Number(c.req.param("id"));
  const { form } = await formOf(c);
  try {
    const done = await voidRecord(c.env.DB, c.get("viewer"), "expenses", id, voidReason(form.motivo));
    if (!done) throw new FormError("Ese gasto ya estaba anulado.");
    return c.redirect(`/app/inicio?ok=${encodeURIComponent("Gasto anulado.")}`, 303);
  } catch (e) {
    if (!(e instanceof FormError)) throw e;
    return c.redirect(`/app/gastos/${id}?error=${encodeURIComponent(e.message)}`, 303);
  }
});

// ----------------------------------------------------- recurring bills

const expectedFor = (state: RecurringState, bill: RecurringBill) => expectedAmount(bill, weeklySalaryFor(state, bill));
const earliestDate = async (db: D1Database) =>
  String((await db.prepare("SELECT opening_date FROM settings WHERE id = 1").first<{ opening_date: string }>())?.opening_date ?? "2000-01-01");
/** The bills shown in "Por pagar" today, with the amount each is expected to be. */
async function dueBills(db: D1Database, t: IsoDate) {
  const recurring = await loadRecurring(db);
  return billsToShow(recurring.bills, t).map((d) => ({ ...d, expectedCents: expectedFor(recurring, d.bill) }));
}

/** After paying or skipping a bill: back to the "Por pagar" list it came from (the admin home or Gastos). */
const backToBills = (c: Context<AppEnv>, volver: string | undefined, key: "ok" | "error", message: string) =>
  c.redirect(`${returnTo(volver).href}?${key}=${encodeURIComponent(message)}#por-pagar`, 303);
/** Admin pages a tenant without the role has no use for. */
const notVecino = async (c: Context<AppEnv>, next: () => Promise<void>) => {
  if (c.get("viewer").role === "vecino") return c.redirect("/app/", 303);
  await next();
};

app.post("/app/recurrentes/:id{[0-9]+}/pagar", recorder, async (c) => {
  const t = today(c.env);
  const { form, files } = await formOf(c);
  const recurring = await loadRecurring(c.env.DB);
  const bill = recurring.bills.find((b) => b.id === Number(c.req.param("id")) && b.active);
  if (!bill) return backToBills(c, form.volver, "error", "Ese pago recurrente no existe o está pausado.");
  let id: number;
  try {
    const o = validateOccurrence(form, { nextDueOn: bill.nextDueOn, expected: expectedFor(recurring, bill), today: t, earliest: await earliestDate(c.env.DB) });
    checkFiles(files);
    id = await payOccurrence(c.env.DB, c.get("viewer"), bill, o);
  } catch (e) {
    if (!(e instanceof FormError)) throw e;
    return backToBills(c, form.volver, "error", e.message);
  }
  try {
    await addAttachments(c.env.DB, c.env.RECEIPTS, c.get("viewer"), id, files);
  } catch (err) {
    console.error(`Comprobantes del gasto ${id}: ${(err as Error).message}`);
    return c.redirect(`/app/gastos/${id}?error=${encodeURIComponent("El pago se guardó, pero el recibo no se pudo subir. Inténtalo de nuevo aquí.")}`, 303);
  }
  return backToBills(c, form.volver, "ok", `Registrado: ${bill.title}.`);
});

app.post("/app/recurrentes/:id{[0-9]+}/omitir", recorder, async (c) => {
  const { form } = await formOf(c);
  const recurring = await loadRecurring(c.env.DB);
  const bill = recurring.bills.find((b) => b.id === Number(c.req.param("id")) && b.active);
  if (!bill) return backToBills(c, form.volver, "error", "Ese pago recurrente no existe o está pausado.");
  try {
    if (form.vence !== bill.nextDueOn) throw new FormError("Ese pago ya se había registrado. Revisa la lista de nuevo.");
    let reason: string;
    try {
      reason = skipReason(form.motivo ?? "");
    } catch (e) {
      throw new FormError((e as Error).message);
    }
    await skipOccurrence(c.env.DB, c.get("viewer"), bill, bill.nextDueOn, reason);
  } catch (e) {
    if (!(e instanceof FormError)) throw e;
    return backToBills(c, form.volver, "error", e.message);
  }
  return backToBills(c, form.volver, "ok", `Pago omitido: ${bill.title}.`);
});

app.get("/app/recurrentes", notVecino, async (c) => {
  const v = c.get("viewer");
  const [data, recurring] = await Promise.all([loadPublicData(c.env.DB), loadRecurring(c.env.DB)]);
  return c.html(
    <RecurrentesPage
      data={data}
      viewer={v}
      bills={recurring.bills.map((bill) => ({ bill, expectedCents: expectedFor(recurring, bill) }))}
      canEdit={canRecord(v.role, v.handoverPending)}
      ok={c.req.query("ok")}
    />,
  );
});

const billValues = (b: RecurringBill): Record<string, string> => ({
  titulo: b.title,
  beneficiario: String(b.payeeId),
  categoria: String(b.categoryId),
  descripcion: b.publicDescription,
  monto_tipo: b.amountCents === null ? "varia" : "fijo",
  monto: b.amountCents === null ? "" : (b.amountCents / 100).toFixed(2),
  cada: String(b.every),
  unidad: b.unit,
  proximo: b.nextDueOn,
  aviso: String(b.remindDaysBefore),
  activo: b.active ? "1" : "0",
});

const recurringForm = async (c: Context<AppEnv>, id: number | null, values: Record<string, string>, error?: string) => {
  const [data, options] = await Promise.all([loadPublicData(c.env.DB), loadFormOptions(c.env.DB)]);
  return c.html(<RecurrenteFormPage data={data} viewer={c.get("viewer")} options={options} id={id} values={values} error={error} />, error ? 400 : 200);
};

app.get("/app/recurrentes/nuevo", recorder, async (c) => {
  const t = today(c.env);
  const defaults = { unidad: "month", cada: "1", aviso: "3", proximo: t };
  // "Repetir este gasto": start from an existing expense.
  const from = Number(c.req.query("gasto"));
  if (!from) return recurringForm(c, null, defaults);
  const e = await c.env.DB.prepare(
    `SELECT e.spent_on, e.category_id, e.payee_id, e.amount_cents, e.public_description, p.name
       FROM expenses e JOIN payees p ON p.id = e.payee_id WHERE e.id = ? AND e.voided_at IS NULL`,
  )
    .bind(from)
    .first<Record<string, unknown>>();
  if (!e) return recurringForm(c, null, defaults);
  // A month after it was paid, moved forward past today if needed.
  let next = addMonths(String(e.spent_on), 1);
  while (next < t) next = addMonths(next, 1, Number(String(e.spent_on).slice(8, 10)));
  return recurringForm(c, null, {
    ...defaults,
    titulo: `${String(e.name)} · ${String(e.public_description)}`.slice(0, 80),
    beneficiario: String(e.payee_id),
    categoria: String(e.category_id),
    descripcion: String(e.public_description),
    monto_tipo: "fijo",
    monto: (Number(e.amount_cents) / 100).toFixed(2),
    proximo: next,
    desde_gasto: String(from),
  });
});

app.get("/app/recurrentes/:id{[0-9]+}", recorder, async (c) => {
  const bill = (await loadRecurring(c.env.DB)).bills.find((b) => b.id === Number(c.req.param("id")));
  if (!bill) return c.html(<NotFoundPage buildingName="Providencia 2682" />, 404);
  return recurringForm(c, bill.id, billValues(bill));
});

const saveBill = async (c: Context<AppEnv>, id: number | null) => {
  const { form } = await formOf(c);
  const options = await loadFormOptions(c.env.DB);
  try {
    const r = validateRecurring(form, {
      categoryIds: options.categories.map((x) => x.id),
      payeeIds: options.payees.map((x) => x.id),
      today: today(c.env),
    });
    await saveRecurring(c.env.DB, c.get("viewer"), id, r);
    return c.redirect(`/app/recurrentes?ok=${encodeURIComponent("Pago recurrente guardado.")}`, 303);
  } catch (e) {
    if (!(e instanceof FormError)) throw e;
    return recurringForm(c, id, form, e.message);
  }
};
app.post("/app/recurrentes/nuevo", recorder, (c) => saveBill(c, null));
app.post("/app/recurrentes/:id{[0-9]+}", recorder, (c) => saveBill(c, Number(c.req.param("id"))));

// ---------------------------------------------------------------- fees

const feesPage = async (c: Context<AppEnv>, values: Record<string, string>, error?: string) => {
  const v = c.get("viewer");
  const [data, state] = await Promise.all([loadPublicData(c.env.DB), loadFees(c.env.DB)]);
  return c.html(
    <CuotasPage
      data={data}
      viewer={v}
      state={state}
      current={today(c.env).slice(0, 7)}
      canEdit={canRecord(v.role, v.handoverPending)}
      values={values}
      ok={c.req.query("ok")}
      error={error ?? c.req.query("error")}
    />,
    error ? 400 : 200,
  );
};

app.get("/app/cuotas", notVecino, (c) => feesPage(c, {}));

app.post("/app/cuotas/editar", recorder, async (c) => feesPage(c, (await formOf(c)).form));

app.post("/app/cuotas/revisar", recorder, async (c) => {
  const { form } = await formOf(c);
  const current = today(c.env).slice(0, 7);
  const [data, state] = await Promise.all([loadPublicData(c.env.DB), loadFees(c.env.DB)]);
  try {
    const change = validateFeeChange(form, { apartmentIds: state.apartments.map((a) => a.id), currentPeriod: current });
    const { rows } = previewFeeChange(state, change);
    return c.html(<CuotasConfirmPage data={data} viewer={c.get("viewer")} state={state} change={change} rows={rows} current={current} values={form} />);
  } catch (e) {
    if (!(e instanceof FormError)) throw e;
    return feesPage(c, form, e.message);
  }
});

app.post("/app/cuotas", recorder, async (c) => {
  const { form } = await formOf(c);
  const current = today(c.env).slice(0, 7);
  const state = await loadFees(c.env.DB);
  try {
    const change = validateFeeChange(form, { apartmentIds: state.apartments.map((a) => a.id), currentPeriod: current });
    const replaced = await applyFeeChange(c.env.DB, c.get("viewer"), change, current);
    // An apartment that was exempt this month and now pays gets its charge here.
    if (change.from === current) await createMonthlyCharges(c.env.DB, current);
    const message =
      replaced === 0 ? "Cuota guardada." : replaced === 1 ? "Cuota guardada. Se actualizó 1 cuota de este mes." : `Cuota guardada. Se actualizaron ${replaced} cuotas de este mes.`;
    return c.redirect(`/app/cuotas?ok=${encodeURIComponent(message)}`, 303);
  } catch (e) {
    if (!(e instanceof FormError)) throw e;
    return feesPage(c, form, e.message);
  }
});

// ------------------------------------------------------------ handover

/** The funds the records say the admin holds today. */
const expectedFunds = (data: PublicData, t: IsoDate) =>
  monthlyReport({ openingBalanceCents: data.openingBalanceCents, charges: data.charges, payments: data.payments, expenses: data.expenses }, t.slice(0, 7), t)
    .fondosDisponiblesCents;

const traspasoPage = async (c: Context<AppEnv>, values: Record<string, string> = {}, error?: string) => {
  const v = c.get("viewer");
  const [data, state] = await Promise.all([loadPublicData(c.env.DB), loadHandoverState(c.env.DB)]);
  const involved = actsForOutgoing(v) || (state.pending !== null && state.pending.toEmail === v.email.toLowerCase());
  if (!involved) return c.redirect("/app/", 303);
  return c.html(
    <TraspasoPage
      data={data}
      viewer={v}
      state={state}
      expectedFundsCents={expectedFunds(data, today(c.env))}
      actsForOutgoing={actsForOutgoing(v)}
      values={values}
      ok={c.req.query("ok")}
      error={error ?? c.req.query("error")}
    />,
    error ? 400 : 200,
  );
};
const backToTraspaso = (c: Context<AppEnv>, key: "ok" | "error", message: string) =>
  c.redirect(`/app/traspaso?${key}=${encodeURIComponent(message)}`, 303);

app.get("/app/traspaso", (c) => traspasoPage(c));
// The handover used to be called "Entrega".
app.get("/app/entrega", (c) => c.redirect("/app/traspaso", 301));

app.post("/app/traspaso", async (c) => {
  const v = c.get("viewer");
  const { form } = await formOf(c);
  const [data, state] = await Promise.all([loadPublicData(c.env.DB), loadHandoverState(c.env.DB)]);
  const expected = expectedFunds(data, today(c.env));
  try {
    const input = validateHandoverDraft(form, { candidates: state.candidates.map((x) => x.email) });
    await saveHandoverDraft(c.env.DB, v, state, input, expected);
    if (form.accion !== "enviar") return backToTraspaso(c, "ok", "Borrador guardado.");
    const { pending } = await loadHandoverState(c.env.DB);
    await sendHandover(c.env.DB, v, pending!, expected);
    return backToTraspaso(c, "ok", `Listo: ahora ${pending!.toName} debe confirmar que recibió.`);
  } catch (e) {
    if (!(e instanceof FormError)) throw e;
    return traspasoPage(c, form, e.message);
  }
});

/** Runs an action on the pending handover named in the form. */
const onPending =
  (run: (v: Viewer, h: NonNullable<Awaited<ReturnType<typeof loadHandoverState>>["pending"]>, form: Record<string, string>, db: D1Database) => Promise<string>) =>
  async (c: Context<AppEnv>) => {
    const { form } = await formOf(c);
    const { pending } = await loadHandoverState(c.env.DB);
    if (!pending || String(pending.id) !== form.id) return backToTraspaso(c, "error", "Ese traspaso ya cambió. Revísalo de nuevo.");
    try {
      return backToTraspaso(c, "ok", await run(c.get("viewer"), pending, form, c.env.DB));
    } catch (e) {
      if (!(e instanceof FormError)) throw e;
      return backToTraspaso(c, "error", e.message);
    }
  };

app.post(
  "/app/traspaso/confirmar",
  onPending(async (v, h, _form, db) => {
    await confirmHandover(db, v, h);
    return "Traspaso confirmado: desde ahora administras el edificio.";
  }),
);
app.post(
  "/app/traspaso/rechazar",
  onPending(async (v, h, form, db) => {
    await rejectHandover(db, v, h, reasonText(form.motivo, "qué no coincide"));
    return `Se regresó el traspaso a ${h.fromName}.`;
  }),
);
app.post(
  "/app/traspaso/cancelar",
  onPending(async (v, h, form, db) => {
    await cancelHandover(db, v, h, reasonText(form.motivo, "el motivo"));
    return "Traspaso cancelado. El registro de pagos y gastos sigue normal.";
  }),
);

// --------------------------------------------------------- substitutes

/** The admin holding the term, or a Superadmin. A substitute can't name more substitutes. */
const termHolder = async (c: Context<AppEnv>, next: () => Promise<void>) => {
  if (!actsForOutgoing(c.get("viewer"))) return c.redirect("/app/", 303);
  await next();
};

const suplentesPage = async (c: Context<AppEnv>, values: Record<string, string> = {}, error?: string) => {
  const t = today(c.env);
  const [data, admin, substitutes] = await Promise.all([loadPublicData(c.env.DB), loadAdminState(c.env.DB), loadSubstitutes(c.env.DB, t)]);
  return c.html(
    <SuplentesPage
      data={data}
      viewer={c.get("viewer")}
      substitutes={substitutes}
      candidates={substituteCandidates(admin)}
      todayIso={t}
      values={values}
      ok={c.req.query("ok")}
      error={error ?? c.req.query("error")}
    />,
    error ? 400 : 200,
  );
};
const substituteCandidates = (admin: Awaited<ReturnType<typeof loadAdminState>>) =>
  admin.users.filter((u) => u.active && u.baseRole !== "superadmin" && u.email !== admin.openTerm?.userEmail);

app.get("/app/suplentes", termHolder, (c) => suplentesPage(c));

app.post("/app/suplentes", termHolder, async (c) => {
  const { form } = await formOf(c);
  try {
    const s = validateSubstitute(form, { candidates: substituteCandidates(await loadAdminState(c.env.DB)).map((u) => u.email), today: today(c.env) });
    await grantSubstitute(c.env.DB, c.get("viewer"), s);
    return c.redirect(`/app/suplentes?ok=${encodeURIComponent("Suplencia registrada.")}`, 303);
  } catch (e) {
    if (!(e instanceof FormError)) throw e;
    return suplentesPage(c, form, e.message);
  }
});

app.post("/app/suplentes/:id{[0-9]+}/quitar", termHolder, async (c) => {
  try {
    await revokeSubstitute(c.env.DB, c.get("viewer"), Number(c.req.param("id")));
    return c.redirect(`/app/suplentes?ok=${encodeURIComponent("Suplencia quitada.")}`, 303);
  } catch (e) {
    if (!(e instanceof FormError)) throw e;
    return c.redirect(`/app/suplentes?error=${encodeURIComponent(e.message)}`, 303);
  }
});

// -------------------------------------------------------- monthly report

/**
 * The month's report to share. By default the last closed month: on the 1st
 * you send how the previous month ended. Logged-in only (it shows the funds).
 */
app.get("/app/reporte", async (c) => {
  const t = today(c.env);
  const data = await loadPublicData(c.env.DB);
  const { first, current } = periodBounds(data, t);
  const lastClosed = addMonthsToPeriod(current, -1) >= first ? addMonthsToPeriod(current, -1) : current;
  const asked = c.req.query("mes") ?? "";
  const period = /^\d{4}-\d{2}$/.test(asked) && asked >= first && asked <= current ? asked : lastClosed;
  const months: string[] = [];
  for (let p = current; p >= first; p = addMonthsToPeriod(p, -1)) months.push(p);
  const m = resumenModel(data, period, t);
  const expenses = data.expenses
    .filter((e) => e.spentOn.startsWith(period) && e.spentOn <= m.nav.asOf)
    .sort((a, b) => a.spentOn.localeCompare(b.spentOn) || a.id - b.id);
  return c.html(<ReportPage buildingName={data.buildingName} host="providencia2682.fyi" m={m} expenses={expenses} months={months} generatedOn={t} />);
});

// ----------------------------------------------------------- directory

/** Contacts can be edited by whoever runs the building, even while a handover pauses recording. */
const editsDirectory = (v: Viewer) => v.role === "administracion" || v.role === "superadmin";
const directoryEditor = async (c: Context<AppEnv>, next: () => Promise<void>) => {
  if (!editsDirectory(c.get("viewer"))) return c.redirect("/app/directorio", 303);
  await next();
};

app.get("/app/directorio", async (c) => {
  const v = c.get("viewer");
  const [data, entries] = await Promise.all([loadPublicData(c.env.DB), loadDirectory(c.env.DB)]);
  return c.html(<DirectorioPage data={data} viewer={v} entries={entries} canEdit={editsDirectory(v)} ok={c.req.query("ok")} />);
});

app.get("/app/directorio/:id{[0-9]+}", async (c) => {
  const v = c.get("viewer");
  const [data, profile] = await Promise.all([loadPublicData(c.env.DB), loadPayeeProfile(c.env.DB, Number(c.req.param("id")))]);
  if (!profile) return c.html(<NotFoundPage buildingName={data.buildingName} />, 404);
  return c.html(
    <PayeePage
      data={data}
      viewer={v}
      profile={profile}
      canEdit={editsDirectory(v)}
      canRecord={canRecord(v.role, v.handoverPending)}
      ver={pageSize(c.req.query("ver"))}
      ok={c.req.query("ok")}
    />,
  );
});

const payeeForm = async (c: Context<AppEnv>, id: number | null, values: Record<string, string>, error?: string) =>
  c.html(<PayeeFormPage data={await loadPublicData(c.env.DB)} viewer={c.get("viewer")} id={id} values={values} error={error} />, error ? 400 : 200);

// Added on purpose to the Directorio, so frequent by default (unlike one-offs added while recording an expense).
app.get("/app/directorio/nuevo", directoryEditor, (c) => payeeForm(c, null, { frecuente: "1" }));

app.get("/app/directorio/:id{[0-9]+}/editar", directoryEditor, async (c) => {
  const profile = await loadPayeeProfile(c.env.DB, Number(c.req.param("id")));
  if (!profile) return c.html(<NotFoundPage buildingName="Providencia 2682" />, 404);
  const p = profile.payee;
  return payeeForm(c, p.id, {
    nombre: p.name,
    etiqueta: p.publicLabel === p.name ? "" : p.publicLabel,
    telefono: p.phone ? formatPhone(p.phone) : "",
    whatsapp: p.whatsapp ? "1" : "",
    correo: p.email ?? "",
    servicios: p.services ?? "",
    frecuente: p.featured ? "1" : "",
  });
});

const savePayeeForm = async (c: Context<AppEnv>, id: number | null) => {
  const { form } = await formOf(c);
  try {
    const saved = await savePayee(c.env.DB, c.get("viewer"), id, validatePayee(form));
    return c.redirect(`/app/directorio/${saved}?ok=${encodeURIComponent("Guardado.")}`, 303);
  } catch (e) {
    if (!(e instanceof FormError)) throw e;
    return payeeForm(c, id, form, e.message);
  }
};
app.post("/app/directorio/nuevo", directoryEditor, (c) => savePayeeForm(c, null));
app.post("/app/directorio/:id{[0-9]+}/editar", directoryEditor, (c) => savePayeeForm(c, Number(c.req.param("id"))));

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
    const t = today(c.env);
    const funds = expectedFunds(await loadPublicData(c.env.DB), t);
    await createFirstTerm(c.env.DB, c.get("viewer"), { userEmail: f.user ?? "", receivedCents: funds, startedAt });
    return "Turno registrado.";
  }),
);

app.notFound((c) => c.html(<NotFoundPage buildingName="Providencia 2682" />, 404));

/** Must match the second entry of [triggers] crons in wrangler.toml. */
const REMINDERS_CRON = "0 15 * * *";

export default {
  fetch: app.fetch,
  /**
   * Runs daily (wrangler.toml): creates the current month's charges if any
   * are missing. On the 1st that's all of them; any other day it's a no-op,
   * unless a run was missed, which this catches up.
   */
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    // 15:00 UTC is 9:00 in Guadalajara (Mexico has no daylight saving time): the bill reminders.
    if (controller.cron === REMINDERS_CRON) {
      const vapid = vapidOf(env);
      if (!vapid) return;
      ctx.waitUntil(
        sendBillReminders(env.DB, vapid, today(env), env.TIMEZONE, (state, id) => {
          const bill = state.bills.find((b) => b.id === id);
          return bill ? expectedFor(state, bill) : null;
        }).then(
          (r) => r.reminders && console.log(`Avisos: ${r.reminders} pagos, ${r.sent} enviados, ${r.failed} fallidos`),
          (e) => console.error(`Avisos fallidos: ${(e as Error).message}`),
        ),
      );
      ctx.waitUntil(
        sendFeeReminders(env.DB, vapid, today(env), env.TIMEZONE).then(
          (r) => r.apartments && console.log(`Avisos de cuota: ${r.apartments} deptos, ${r.sent} enviados, ${r.failed} fallidos`),
          (e) => console.error(`Avisos de cuota fallidos: ${(e as Error).message}`),
        ),
      );
      return;
    }
    const period = today(env).slice(0, 7);
    ctx.waitUntil(
      createMonthlyCharges(env.DB, period).then((created) => {
        if (created.length) console.log(`Cuotas de ${period} creadas: ${created.length}`);
      }),
    );
    // Daily copy of the database in its own private bucket (receipts stay in theirs).
    ctx.waitUntil(
      backupDatabase(env.DB, env.BACKUPS, today(env)).then(
        (b) => console.log(`Respaldo: ${b.keys.join(", ")} (${b.rows} filas, ${Math.round(b.bytes / 1024)} KB)`),
        (e) => console.error(`Respaldo fallido: ${(e as Error).message}`),
      ),
    );
  },
} satisfies ExportedHandler<Env>;

export { app };
