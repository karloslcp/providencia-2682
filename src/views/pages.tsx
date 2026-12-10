import type { FC } from "hono/jsx";
import type { IsoDate, Period } from "../domain/dates";
import { formatCents } from "../domain/money";
import type { PublicData } from "../db/public";
import type { PrivateExtras } from "../db/private";
import type { Viewer } from "../db/session";
import { FIRST_FEW, Icon, Layout, MonthSwitcher, MoreItems, StatusPill, statusDetail, ReceiptBadge, type Tab } from "./components";
import { dayLong, dayShort, dayShortYear, monthLower, monthShort } from "./format";
import type { ApartmentRow, DeptoModel, GastosModel, ResumenModel } from "./model";
import { Flash } from "./app";
import { BillsSection, type DueBill } from "./recurring";
import { CLIENT_SRC } from "./assets";
import { AvisosBox } from "./avisos";
import { avisosCopy } from "./avisos-copy";

/**
 * viewer and priv are set only under /app, after login. canRecord: whoever
 * administers the building now sees the buttons to record right on the page
 * where you'd look for them (Deptos for payments, Gastos for expenses).
 */
type Common = { data: PublicData; today: IsoDate; host: string; viewer?: Viewer; priv?: PrivateExtras; canRecord?: boolean; ok?: string };

/** The button to record, on the tabs, for whoever administers the building now. */
const RecordButton: FC<{ href: string; icon: "wallet" | "receipt"; label: string }> = ({ href, icon, label }) => (
  <a class="btn primary-btn record-btn" href={href}>
    <Icon name={icon} size={22} />
    {label}
  </a>
);

const METHOD = (m: string | null | undefined) => (m === "transfer" ? "Transferencia" : m === "cash" ? "Efectivo" : "Sin indicar");

/** from: the page the list is on, so the apartment's back link returns there. */
const ApartmentList: FC<{ rows: ApartmentRow[]; showPaid: boolean; base: string; priv?: PrivateExtras; from?: "resumen" }> = ({
  rows,
  showPaid,
  base,
  priv,
  from,
}) => (
  <ul class="list">
    {rows.map((a) => {
      const detail = statusDetail(a.status);
      return (
        <li>
          <a class="apt" href={`${base}/deptos/${a.number}${from ? `?desde=${from}` : ""}`}>
            <span class="who">
              {a.label}
              {priv?.tenantNames.get(a.id) && <div class="who-name">{priv.tenantNames.get(a.id)}</div>}
            </span>
            <span class="state">
              <StatusPill status={a.status} />
              {detail && <span class="small muted">{detail}</span>}
            </span>
            {showPaid && (
              <span class="note num" title="Pagado en el mes">
                {a.paidInMonthCents > 0 ? formatCents(a.paidInMonthCents).replace(/\.00$/, "") : "—"}
              </span>
            )}
            <span aria-hidden="true" class="muted">
              ›
            </span>
          </a>
        </li>
      );
    })}
  </ul>
);

const Legend: FC = () => (
  <div class="legend">
    <span>
      <b style="color:var(--ok)">Al corriente</b>: pagado hasta este mes
    </span>
    <span>
      <b style="color:var(--info)">Mes en curso</b>: falta pagar este mes; vence el último día
    </span>
    <span>
      <b style="color:var(--info)">Pago parcial</b>: pagó una parte; se indica cuánto falta
    </span>
    <span>
      <b style="color:var(--warn)">Con adeudos</b>: debe meses anteriores
    </span>
  </div>
);

export const ResumenPage: FC<Common & { m: ResumenModel }> = ({ data, today, host, m, viewer, priv }) => {
  const r = m.report;
  const base = viewer ? "/app" : "";
  return (
    <Layout title="Resumen" tab="resumen" buildingName={data.buildingName} term={data.term} viewer={viewer}>
      <main>
        <MonthSwitcher base={`${base}/`} period={m.nav.period} prev={m.nav.prev} next={m.nav.next} eyebrow="Resumen del mes" />

        <section class="card" aria-labelledby="fondos">
          <h2 id="fondos" class="muted" style="font-size:1rem;font-weight:600">
            Fondos disponibles
          </h2>
          {viewer ? (
            <div class="big num">{formatCents(r.fondosDisponiblesCents)}</div>
          ) : (
            // What the admin holds isn't for anyone who scans the poster: the amount never leaves the server.
            <div class="big num masked">
              <Icon name="lock" size={26} />
              <span aria-label="Oculto">$ •••••</span>
            </div>
          )}
          <div class="small muted">{m.nav.isCurrent ? `al ${dayLong(today)}` : `al cierre del mes, ${dayLong(m.nav.asOf)}`}</div>
          <dl class="lines">
            <div>
              <dt>Fondos a inicio de mes</dt>
              {viewer ? (
                <dd>{formatCents(r.fondosInicioCents)}</dd>
              ) : (
                <dd class="masked">
                  <Icon name="lock" size={14} />
                  <span aria-label="Oculto">•••••</span>
                </dd>
              )}
            </div>
            <div>
              <dt>+ Cuotas pagadas en el mes</dt>
              <dd class="plus">{formatCents(r.cuotasPagadasCents)}</dd>
            </div>
            <div>
              <dt>− Gastos del mes</dt>
              <dd class="minus">{formatCents(r.gastosCents)}</dd>
            </div>
          </dl>
          <div class="pending">
            <div class="row">
              <span>Cuotas del mes aún no pagadas</span>
              <b class="num">{formatCents(r.cuotasMesNoPagadasCents)}</b>
            </div>
            <div class="row">
              <span>Cuotas anteriores aún no pagadas</span>
              <b class="num">{formatCents(r.cuotasAnterioresNoPagadasCents)}</b>
            </div>
          {!viewer && (
            <a class="unlock" href="/app/">
              <Icon name="lock" size={16} /> Los fondos se ven al iniciar sesión. Entrar
            </a>
          )}
          </div>
        </section>

        <section class="stack" aria-labelledby="deptos">
          <div class="row">
            <h2 id="deptos">Departamentos</h2>
            <span class="small muted">
              {m.upToDate} al corriente · {m.owing} con pago pendiente
            </span>
          </div>
          <ApartmentList rows={m.apartments} showPaid base={base} priv={priv} from="resumen" />
          <Legend />
        </section>

        <section class="stack" aria-labelledby="gastos">
          <h2 id="gastos">Gastos del mes</h2>
          <div class="card tight stack">
            {m.categories.length === 0 && <p class="muted" style="margin:0">Sin gastos registrados este mes.</p>}
            {m.categories.map((c) => (
              <div>
                <div class="row">
                  <span>{c.name}</span>
                  <b class="num">{formatCents(c.cents)}</b>
                </div>
                <div class="bar">
                  <span style={`width:${c.barPct}%`} />
                </div>
              </div>
            ))}
            {m.categories.length > 0 && m.emptyCategories.length > 0 && (
              <p class="small muted" style="margin:0">
                Sin gastos este mes en {m.emptyCategories.join(", ")}.
              </p>
            )}
            <a class="btn" href={`${base}/gastos?mes=${m.nav.period}`}>
              Ver cada gasto
            </a>
          </div>
        </section>

        {m.changes.length > 0 && (
          <section class="stack" aria-labelledby="cambios">
            <h2 id="cambios">Cambios del mes</h2>
            <ul class="list">
              {m.changes.map((ch) => (
                <li class="expense">
                  <span>{viewer ? (ch.textWithFunds ?? ch.text) : ch.text}</span>
                  {ch.detail && <span class="small muted">{ch.detail}</span>}
                  <span class="small muted">{dayLong(ch.on)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section class="callout" aria-labelledby="compartir">
          <div>
            <h2 id="compartir">Abre esta página cuando quieras</h2>
            <p>
              Escribe <b>{host}</b> en el navegador. Para ver los comprobantes y todos los detalles, pide tu acceso a la administración.
            </p>
          </div>
        </section>
      </main>
      <footer>
        <span>Actualizado al {dayShortYear(today)}</span>
        {viewer ? <a href="/">Ver como público</a> : <a href="/app">Entrar (vecinos)</a>}
      </footer>
    </Layout>
  );
};

/** The month's collection: how much of this month's fees came in, and what's still owed (this month's and earlier). */
const Cobranza: FC<{ period: Period; report: ResumenModel["report"] }> = ({ period, report: r }) => {
  const collected = r.cuotasPagadasCents;
  const pct = collected + r.cuotasMesNoPagadasCents === 0 ? 100 : Math.round((100 * collected) / (collected + r.cuotasMesNoPagadasCents));
  return (
    <section class="card stack" aria-labelledby="cobranza">
      <h2 id="cobranza">Cobranza de {monthLower(period)}</h2>
      <div class="bar" style="height:12px">
        <span style={`width:${pct}%;height:12px;background:var(--ok)`} />
      </div>
      <div class="row">
        <span>
          Cobrado <b class="num">{formatCents(collected)}</b>
        </span>
        <span>
          Falta <b class="num">{formatCents(r.cuotasMesNoPagadasCents + r.cuotasAnterioresNoPagadasCents)}</b>
        </span>
      </div>
    </section>
  );
};

/** The Deptos tab, for admins: record a payment, the month's collection, and every apartment. */
export const DeptosPage: FC<Common & { rows: ApartmentRow[]; period: Period; report: ResumenModel["report"] }> = ({
  data,
  today,
  rows,
  period,
  report,
  viewer,
  priv,
  canRecord,
  ok,
}) => (
  <Layout title="Departamentos" tab="deptos" buildingName={data.buildingName} term={data.term} viewer={viewer}>
    <main>
      <Flash ok={ok} />
      {canRecord && <RecordButton href="/app/pagos/nuevo?volver=/app/deptos" icon="wallet" label="Registrar pago de cuota" />}
      <Cobranza period={period} report={report} />
      <section class="stack" aria-labelledby="deptos">
        <div class="row">
          <h2 id="deptos">Departamentos</h2>
          <span class="small muted">al {dayShortYear(today)}</span>
        </div>
        <ApartmentList rows={rows} showPaid base="/app" priv={priv} />
        <Legend />
      </section>
    </main>
  </Layout>
);

/** "Mi depto" for someone not logged in: what they'd see with an account, so they ask for one. */
export const MiDeptoLockedPage: FC<{ data: PublicData }> = ({ data }) => (
  <Layout title="Mi depto" tab="midepto" buildingName={data.buildingName} term={data.term}>
    <main>
      <section class="card stack" style="text-align:center;align-items:center;padding:28px 20px">
        <span class="menu-icon" style="width:56px;height:56px">
          <Icon name="lock" size={28} />
        </span>
        <h2 style="font-size:1.5rem">Mi depto</h2>
        <p style="margin:0">
          Tus cuotas y pagos en un solo lugar, con avisos en tu celular cuando se registre un pago o si tu cuota sigue pendiente.
        </p>
        <p class="muted" style="margin:0">
          Para verlo, entra con el correo que diste a la administración.
        </p>
        <a class="btn primary-btn" href="/app/mi-depto" style="width:100%">
          Entrar a mi depto
        </a>
        <p class="small muted" style="margin:0">
          ¿No tienes acceso? Pídelo a la administración: solo necesitas un correo.
        </p>
      </section>
    </main>
  </Layout>
);

/** "Mi depto" for an account that isn't linked to an apartment. */
export const NoApartmentPage: FC<{ data: PublicData; viewer: Viewer }> = ({ data, viewer }) => (
  <Layout title="Mi depto" tab="midepto" buildingName={data.buildingName} term={data.term} viewer={viewer}>
    <main>
      <section class="card stack">
        <h2>Tu cuenta no tiene un depto</h2>
        <p style="margin:0">
          Pide a la administración que la ligue a tu departamento para ver aquí tus cuotas y pagos. Mientras tanto, el estado de cada depto
          está en el <a href="/app/">Resumen</a>.
        </p>
      </section>
    </main>
  </Layout>
);

const MONTH_LABEL: Record<DeptoModel["months"][number]["state"], string> = {
  paid: "Pagado",
  partial: "Parcial",
  pending: "Pendiente",
  owed: "Debe",
  none: "—",
};

/**
 * One apartment. path: this page's own address (the year arrows add ?anio=
 * to it), e.g. /app/mi-depto or /deptos/4?desde=resumen. back: where the
 * back link goes; none on "Mi depto", which is a tab of its own.
 */
export const DeptoPage: FC<Common & { m: DeptoModel; path: string; back: { href: string; label: string } | null; tab: Tab }> = ({
  data,
  today,
  m,
  path,
  back,
  tab,
  viewer,
  priv,
  canRecord,
  ok,
}) => {
  const yearHref = (y: number) => `${path}${path.includes("?") ? "&" : "?"}anio=${y}`;
  const tenant = priv?.tenantNames.get(m.apartmentId);
  const detail = statusDetail(m.status);
  const owed = m.status.kind === "mes-en-curso" || m.status.kind === "con-adeudos" ? m.status.owedCents : 0;
  return (
    <Layout
      title={m.label}
      tab={tab}
      buildingName={data.buildingName}
      term={data.term}
      viewer={viewer}
      // Reached from a list, it's a detail page with a back link; as "Mi depto" it's a tab, so the tabs stay.
      header={
        back ? (
          <header class="top detail">
            <div class="wrap">
              <a class="back" href={back.href}>
                ‹ {back.label}
              </a>
              <h1>{m.label}</h1>
              {tenant && <p class="sub">{tenant}</p>}
              {m.feeCents !== null && <p class="sub">Cuota mensual: {formatCents(m.feeCents)}</p>}
            </div>
          </header>
        ) : undefined
      }
    >
      <main>
        <Flash ok={ok} />
        {!back && (
          <div class="page-title">
            <h2>{m.label}</h2>
            {m.feeCents !== null && <p class="muted">Cuota mensual: {formatCents(m.feeCents)}</p>}
          </div>
        )}
        <section class="card stack" aria-labelledby="estado">
          <h2 id="estado" class="muted" style="font-size:.9rem;font-weight:600">
            Estado al {dayLong(today)}
          </h2>
          <div>
            <StatusPill status={m.status} large />
          </div>
          {owed > 0 && (
            <div class="row">
              <span>Por pagar</span>
              <span class="num" style="font-size:1.65rem;font-weight:700">
                {formatCents(owed)}
              </span>
            </div>
          )}
          {detail && owed === 0 && <p style="margin:0">{detail}</p>}
          {canRecord && (
            <RecordButton href={`/app/pagos/nuevo?depto=${m.apartmentId}&volver=/app/deptos/${m.number}`} icon="wallet" label={`Registrar pago de ${m.label}`} />
          )}
        </section>
        {viewer && viewer.apartmentId === m.apartmentId && <AvisosBox intro={avisosCopy(viewer).box} />}

        <section class="stack" aria-labelledby="meses">
          {/* The same layout as the month switcher on the other pages: ‹ title › */}
          <div class="month">
            {m.prevYear ? (
              <a class="round" href={yearHref(m.prevYear)} aria-label={`Año anterior: ${m.prevYear}`}>
                ‹
              </a>
            ) : (
              <span class="round" aria-disabled="true" />
            )}
            <div class="label">
              <div class="eyebrow">Cuotas del año</div>
              <h2 id="meses" class="name">
                {m.year}
              </h2>
            </div>
            {m.nextYear ? (
              <a class="round" href={yearHref(m.nextYear)} aria-label={`Año siguiente: ${m.nextYear}`}>
                ›
              </a>
            ) : (
              <span class="round" aria-disabled="true" />
            )}
          </div>
          <ul class="months">
            {m.months.map((mo) => (
              <li class={mo.state}>
                <div class="m">{monthShort(mo.period)}</div>
                <div class="s">
                  {mo.state === "paid" && <Icon name="check" size={14} />}
                  {mo.state === "partial" || mo.state === "owed" || mo.state === "pending"
                    ? `${MONTH_LABEL[mo.state]} ${formatCents(mo.remainingCents).replace(/\.00$/, "")}`
                    : MONTH_LABEL[mo.state]}
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section class="stack" aria-labelledby="pagos">
          <h2 id="pagos">Pagos recibidos</h2>
          {m.payments.length === 0 ? (
            <p class="muted">Todavía no hay pagos registrados.</p>
          ) : (
            <>
              <PaymentList payments={m.payments.slice(0, FIRST_FEW)} priv={priv} />
              {m.payments.length > FIRST_FEW && (
                <MoreItems label={`Ver ${m.payments.length - FIRST_FEW} pagos anteriores`}>
                  <PaymentList payments={m.payments.slice(FIRST_FEW)} priv={priv} />
                </MoreItems>
              )}
            </>
          )}
          <p class="small muted" style="margin:0">
            Cada pago se aplica primero a la cuota más antigua pendiente.
          </p>
        </section>
      </main>
    </Layout>
  );
};

/** An apartment's payments, newest first. */
const PaymentList: FC<{ payments: DeptoModel["payments"]; priv?: PrivateExtras }> = ({ payments, priv }) => (
  <ul class="list payments">
    {payments.map((p) => (
      <li class={p.voidReason !== undefined ? "is-voided" : undefined}>
        <div class="row" style="font-weight:700">
          {priv ? <a class="row-link" href={`/app/pagos/${p.id}`}>{dayShortYear(p.paidOn)}</a> : <span>{dayShortYear(p.paidOn)}</span>}
          <span class="num">{p.voidReason !== undefined ? <s>{formatCents(p.amountCents)}</s> : formatCents(p.amountCents)}</span>
        </div>
        {p.voidReason !== undefined && <div class="void-note">Anulado: {p.voidReason}. No cuenta.</div>}
        {p.covers && <div class="small muted">{p.covers}</div>}
        {priv?.payments.get(p.id) && (
          <div class="small muted">
            {METHOD(priv.payments.get(p.id)!.method)}
            {priv.payments.get(p.id)!.reference && ` · Ref. ${priv.payments.get(p.id)!.reference}`}
            {priv.payments.get(p.id)!.note && ` · ${priv.payments.get(p.id)!.note}`}
          </div>
        )}
      </li>
    ))}
  </ul>
);

export const GastosPage: FC<Common & { m: GastosModel; due?: DueBill[]; error?: string }> = ({
  data,
  today,
  m,
  viewer,
  priv,
  canRecord,
  due = [],
  ok,
  error,
}) => {
  const root = viewer ? "/app" : "";
  const base = m.categoryId === null ? `${root}/gastos` : `${root}/gastos?categoria=${m.categoryId}`;
  const mes = `mes=${m.nav.period}`;
  return (
    <Layout title="Gastos" tab="gastos" buildingName={data.buildingName} term={data.term} viewer={viewer}>
      <main>
        <Flash ok={ok} error={error} />
        {canRecord && <RecordButton href="/app/gastos/nuevo?volver=/app/gastos" icon="receipt" label="Registrar gasto" />}
        {canRecord && due.length > 0 && (
          <>
            <BillsSection due={due} todayIso={today} canRecord back="/app/gastos" />
            <script src={CLIENT_SRC} defer />
          </>
        )}
        <MonthSwitcher
          base={base}
          period={m.nav.period}
          prev={m.nav.prev}
          next={m.nav.next}
          extra={
            <div class="small muted">
              Total gastado: <b style="color:var(--ink)">{formatCents(m.totalCents)}</b>
            </div>
          }
        />

        {m.categories.length > 1 && (
          <nav class="chips" aria-label="Filtrar por categoría">
            <a href={`${root}/gastos?${mes}`} aria-current={m.categoryId === null ? "true" : undefined}>
              Todos
            </a>
            {m.categories.map((c) => (
              <a href={`${root}/gastos?${mes}&categoria=${c.id}`} aria-current={c.active ? "true" : undefined}>
                {c.name}
              </a>
            ))}
          </nav>
        )}

        {m.expenses.length === 0 ? (
          <p class="card muted">Sin gastos registrados en este mes.</p>
        ) : (
          <ul class="list">
            {m.expenses.map((e) => (
              <li class={e.voidReason !== undefined ? "expense is-voided" : "expense"}>
                <div class="row">
                  {priv ? (
                    <a class="row-link" href={`/app/gastos/${e.id}`} style="font-weight:600">
                      {e.title}
                    </a>
                  ) : (
                    <span style="font-weight:600">{e.title}</span>
                  )}
                  <b class="num" style="white-space:nowrap">
                    {e.voidReason !== undefined ? <s>{formatCents(e.amountCents)}</s> : formatCents(e.amountCents)}
                  </b>
                </div>
                {e.voidReason !== undefined && <div class="void-note">Anulado: {e.voidReason}. No cuenta en el total.</div>}
                <div class="meta">
                  <span>
                    {dayShort(e.spentOn)} · {e.category}
                  </span>
                  {e.hasReceipt && <ReceiptBadge open={!!priv} />}
                </div>
                {priv?.expenses.get(e.id) && <div class="small muted">Pagado a: {priv.expenses.get(e.id)!.payeeName}</div>}
              </li>
            ))}
          </ul>
        )}

        {m.skips.length > 0 && (
          <section class="skips" aria-labelledby="noaplica">
            <h2 id="noaplica" class="eyebrow">
              No se pagó este mes
            </h2>
            {m.skips.map((s) => (
              <div>
                <div class="row">
                  <b>{s.title}</b>
                  <span class="small muted">vencía {dayShort(s.dueOn)}</span>
                </div>
                <div>Motivo: “{s.reason}”</div>
              </div>
            ))}
          </section>
        )}

        {!viewer && <section class="callout" aria-labelledby="comprobantes">
          <Icon name="lock" size={24} />
          <div>
            <h2 id="comprobantes">¿Dónde veo los comprobantes?</h2>
            <p>
              Los recibos llevan la dirección y datos personales, así que solo se ven con sesión. Si eres vecino y quieres verlos, pide acceso
              a la administración.
            </p>
          </div>
        </section>}
      </main>
    </Layout>
  );
};

export const NotFoundPage: FC<{ buildingName: string }> = ({ buildingName }) => (
  <Layout title="No encontrado" tab={null} buildingName={buildingName} term={null}>
    <main>
      <section class="card stack">
        <h2>No encontramos esa página</h2>
        <a class="btn" href="/">
          Ir al resumen
        </a>
      </section>
    </main>
  </Layout>
);
