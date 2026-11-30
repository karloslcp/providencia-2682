import type { FC } from "hono/jsx";
import type { IsoDate } from "../domain/dates";
import type { TermEndNotice } from "../domain/handover";
import { formatCents } from "../domain/money";
import type { PublicData } from "../db/public";
import type { FormOptions, RecentRecord } from "../db/records";
import type { Viewer } from "../db/session";
import { Flash } from "./app";
import { Layout, StatusPill, statusDetail } from "./components";
import { dayLong, dayShortYear, monthLower } from "./format";
import type { PaymentPreview, ResumenModel } from "./model";
import { BillsSection, type DueBill } from "./recurring";

export const PausedNotice: FC = () => (
  <p class="notice err" role="alert">
    Hay una entrega de administración esperando confirmación: el registro de pagos y gastos está en pausa hasta que se confirme o se cancele.
  </p>
);

export const InicioPage: FC<{
  data: PublicData;
  viewer: Viewer;
  m: ResumenModel;
  notice: TermEndNotice | null;
  recent: RecentRecord[];
  due: DueBill[];
  todayIso: IsoDate;
  canRecord: boolean;
  ok?: string;
  error?: string;
}> = ({ data, viewer, m, notice, recent, due, todayIso, canRecord, ok, error }) => {
  const owing = m.apartments.filter((a) => a.status.kind === "mes-en-curso" || a.status.kind === "con-adeudos");
  const r = m.report;
  const collected = r.cuotasPagadasCents;
  const pct = collected + r.cuotasMesNoPagadasCents === 0 ? 100 : Math.round((100 * collected) / (collected + r.cuotasMesNoPagadasCents));
  return (
    <Layout title="Administración" tab="inicio" buildingName={data.buildingName} term={data.term} viewer={viewer}>
      <main>
        <Flash ok={ok} error={error} />
        {!canRecord && <PausedNotice />}
        {notice && viewer.holdsTerm && (
          <section class="card stack" style="background:var(--warn-bg);border-color:#E7B48A">
            <h2>{notice.daysLeft >= 0 ? "Tu turno está por terminar" : "Tu turno ya debió terminar"}</h2>
            <p style="margin:0">
              {notice.daysLeft >= 0
                ? `El cambio de administración es a más tardar el ${dayLong(notice.endsOn)} (faltan ${notice.daysLeft} días).`
                : `El cambio de administración era el ${dayLong(notice.endsOn)}, hace ${-notice.daysLeft} días.`}{" "}
              Cuando se elija a quien sigue, <a href="/app/entrega">prepara la entrega de fondos</a>.
            </p>
          </section>
        )}

        <div class="grid2">
          <a class="btn big-btn" href="/app/pagos/nuevo" aria-disabled={!canRecord}>
            + Pago recibido
          </a>
          <a class="btn big-btn" href="/app/gastos/nuevo" aria-disabled={!canRecord}>
            + Gasto
          </a>
        </div>

        <BillsSection due={due} todayIso={todayIso} canRecord={canRecord} />

        <section class="card stack" aria-labelledby="cobranza">
          <h2 id="cobranza">Cobranza de {monthLower(m.nav.period)}</h2>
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
          {owing.length > 0 && (
            <ul class="list">
              {owing.map((a) => (
                <li>
                  <a class="apt" href={`/app/deptos/${a.number}`}>
                    <span class="who">{a.label}</span>
                    <span class="state">
                      <StatusPill status={a.status} />
                      {statusDetail(a.status) && <span class="small muted">{statusDetail(a.status)}</span>}
                    </span>
                    <span aria-hidden="true" class="muted">
                      ›
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section class="stack" aria-labelledby="recientes">
          <h2 id="recientes">Últimos registros</h2>
          {recent.length === 0 ? (
            <p class="muted" style="margin:0">
              Todavía no se ha registrado nada en la app.
            </p>
          ) : (
            <ul class="list">
              {recent.map((x) => (
                <li class="expense">
                  <div class="row">
                    <a href={x.kind === "gasto" ? `/app/gastos/${x.id}` : `/app/pagos/${x.id}`} style="font-weight:600">
                      {x.kind === "pago" ? `Pago · ${x.title}` : x.title}
                    </a>
                    <b class="num">{formatCents(x.amountCents)}</b>
                  </div>
                  <div class="meta">
                    <span>{dayShortYear(x.date)}</span>
                    <span>{x.recordedBy}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <nav class="grid2" aria-label="Configuración">
          <a class="btn" href="/app/cuotas">
            Cuotas
          </a>
          <a class="btn" href="/app/recurrentes">
            Pagos recurrentes
          </a>
          <a class="btn" href="/cartel">
            Cartel con QR
          </a>
          {(viewer.holdsTerm || viewer.role === "superadmin") && (
            <>
              <a class="btn" href="/app/suplentes">
                Suplentes
              </a>
              <a class="btn" href="/app/entrega">
                Entrega
              </a>
            </>
          )}
        </nav>
      </main>
    </Layout>
  );
};

const today = (d: IsoDate) => d;

export const PagoPage: FC<{
  data: PublicData;
  viewer: Viewer;
  options: FormOptions;
  todayIso: IsoDate;
  values: Record<string, string>;
  error?: string;
}> = ({ data, viewer, options, todayIso, values, error }) => (
  <Layout title="Registrar pago" tab="inicio" buildingName={data.buildingName} term={data.term} viewer={viewer}>
    <main>
      <a href="/app/inicio">‹ Administración</a>
      <h2 style="font-size:1.6rem">Registrar pago</h2>
      <Flash error={error} />
      <form method="post" action="/app/pagos/nuevo" class="stack" id="pago">
        <label class="field">
          Departamento
          <select name="depto" required>
            <option value="">Elige…</option>
            {options.apartments.map((a) => (
              <option value={String(a.id)} selected={values.depto === String(a.id)}>
                {a.label}
                {a.tenantName ? ` · ${a.tenantName}` : ""}
              </option>
            ))}
          </select>
        </label>
        <div class="grid2">
          <label class="field">
            Monto
            <input name="monto" inputmode="decimal" required placeholder="1,000.00" value={values.monto ?? ""} autocomplete="off" />
          </label>
          <label class="field">
            Fecha del pago
            <input name="fecha" type="date" required max={todayIso} min={options.earliest} value={values.fecha ?? today(todayIso)} />
          </label>
        </div>
        <fieldset class="stack" style="border:0;margin:0;padding:0">
          <legend style="font-weight:600;margin-bottom:6px">Forma de pago</legend>
          <div class="grid2">
            <label class="choice">
              <input type="radio" name="metodo" value="cash" checked={values.metodo !== "transfer"} /> Efectivo
            </label>
            <label class="choice">
              <input type="radio" name="metodo" value="transfer" checked={values.metodo === "transfer"} /> Transferencia
            </label>
          </div>
        </fieldset>
        <label class="field">
          Referencia <span class="small muted" style="font-weight:400">(opcional, solo con sesión)</span>
          <input name="referencia" value={values.referencia ?? ""} placeholder="Clave de rastreo o folio" />
        </label>
        <label class="field">
          Nota <span class="small muted" style="font-weight:400">(opcional, solo con sesión)</span>
          <textarea name="nota" rows={2}>
            {values.nota ?? ""}
          </textarea>
        </label>
        <section id="vista-previa" class="card stack" aria-live="polite">
          <p class="muted" style="margin:0">
            Elige el departamento y el monto para ver a qué meses se aplica.
          </p>
        </section>
        <button class="primary" type="submit">
          Guardar pago
        </button>
        <p class="small muted" style="margin:0">
          Los pagos no se borran: si hay un error, se anulan con un motivo y queda registrado quién lo hizo.
        </p>
      </form>
      <script src="/registro.js" defer />
    </main>
  </Layout>
);

export const PaymentPreviewFragment: FC<{ p: PaymentPreview; label: string }> = ({ p, label }) => (
  <>
    <h3 style="margin:0;font-size:1rem">Así se aplicará el pago</h3>
    {p.lines.map((l) => (
      <div class="row">
        <span>{l.label.charAt(0).toUpperCase() + l.label.slice(1)}</span>
        <span class="num">{formatCents(l.cents)}</span>
      </div>
    ))}
    {p.creditCents > 0 && (
      <div class="row">
        <span>Saldo a favor (para los siguientes meses)</span>
        <span class="num">{formatCents(p.creditCents)}</span>
      </div>
    )}
    <div style="border-top:1px dashed #C9C4B8;padding-top:10px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">
      {label} quedará <StatusPill status={p.statusAfter} />
      {statusDetail(p.statusAfter) && <span class="small muted">{statusDetail(p.statusAfter)}</span>}
    </div>
  </>
);

export const GastoPage: FC<{
  data: PublicData;
  viewer: Viewer;
  options: FormOptions;
  todayIso: IsoDate;
  values: Record<string, string>;
  error?: string;
}> = ({ data, viewer, options, todayIso, values, error }) => (
  <Layout title="Registrar gasto" tab="inicio" buildingName={data.buildingName} term={data.term} viewer={viewer}>
    <main>
      <a href="/app/inicio">‹ Administración</a>
      <h2 style="font-size:1.6rem">Registrar gasto</h2>
      <Flash error={error} />
      <form method="post" action="/app/gastos/nuevo" enctype="multipart/form-data" class="stack" id="gasto">
        <div class="grid2">
          <label class="field">
            Fecha
            <input name="fecha" type="date" required max={todayIso} min={options.earliest} value={values.fecha ?? todayIso} />
          </label>
          <label class="field">
            Categoría
            <select name="categoria" required>
              <option value="">Elige…</option>
              {options.categories.map((c) => (
                <option value={String(c.id)} selected={values.categoria === String(c.id)}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label class="field">
          Pagado a
          <select name="beneficiario" required>
            <option value="">Elige…</option>
            {options.payees.map((p) => (
              <option value={String(p.id)} data-label={p.publicLabel} selected={values.beneficiario === String(p.id)}>
                {p.name}
                {p.publicLabel !== p.name ? ` (en público: ${p.publicLabel})` : ""}
              </option>
            ))}
            <option value="nuevo" selected={values.beneficiario === "nuevo"}>
              + Alguien nuevo…
            </option>
          </select>
        </label>
        <div class="card stack" id="nuevo-beneficiario" hidden={values.beneficiario !== "nuevo"}>
          <label class="field">
            Nombre
            <input name="nuevo_nombre" value={values.nuevo_nombre ?? ""} placeholder="Ferretería, empresa o persona" />
          </label>
          <label class="field">
            Cómo aparece en público
            <input name="nuevo_etiqueta" value={values.nuevo_etiqueta ?? ""} placeholder="Si es una persona: “Plomero”, “Jardinero”…" />
          </label>
          <p class="small muted" style="margin:0">
            Si es un negocio, deja vacío y se mostrará su nombre. Si es una persona, escribe su oficio: su nombre solo se ve con sesión.
          </p>
        </div>
        <label class="field">
          Descripción <span class="small muted" style="font-weight:400">(todos la verán)</span>
          <input name="descripcion" required value={values.descripcion ?? ""} placeholder="Salario semanal, recibo de agua, focos…" />
        </label>
        <div class="grid2">
          <label class="field">
            Monto
            <input name="monto" inputmode="decimal" required placeholder="0.00" value={values.monto ?? ""} autocomplete="off" />
          </label>
          <fieldset style="border:0;margin:0;padding:0">
            <legend style="font-weight:600;margin-bottom:6px">¿Cómo se pagó?</legend>
            <label class="choice">
              <input type="radio" name="metodo" value="cash" checked={values.metodo !== "transfer"} /> Efectivo
            </label>
            <label class="choice" style="margin-top:6px">
              <input type="radio" name="metodo" value="transfer" checked={values.metodo === "transfer"} /> Transferencia
            </label>
          </fieldset>
        </div>
        <label class="field">
          Nota interna <span class="small muted" style="font-weight:400">(opcional, solo con sesión)</span>
          <textarea name="nota" rows={2}>
            {values.nota ?? ""}
          </textarea>
        </label>
        <label class="field">
          Comprobantes <span class="small muted" style="font-weight:400">(fotos o PDF; solo con sesión)</span>
          <input name="archivos" type="file" accept="image/*,application/pdf" multiple capture="environment" />
        </label>
        <p class="small muted archivos-info" style="margin:0" />
        <section class="card stack" style="border-style:dashed">
          <span class="eyebrow">Así se verá en público</span>
          <b id="vista-publica">—</b>
        </section>
        <button class="primary" type="submit">
          Guardar gasto
        </button>
      </form>
      <script src="/registro.js" defer />
    </main>
  </Layout>
);

export const VoidForm: FC<{ action: string; what: string }> = ({ action, what }) => (
  <details class="card">
    <summary style="color:var(--warn)">Anular {what}</summary>
    <form method="post" action={action} class="stack" style="margin-top:12px">
      <label class="field">
        ¿Por qué se anula? <span class="small muted" style="font-weight:400">(todos los vecinos lo verán)</span>
        <input name="motivo" required minlength={5} maxlength={280} placeholder="Se registró dos veces, monto equivocado…" />
      </label>
      <p class="small muted" style="margin:0">
        No se borra: queda tachado en la lista, sin contar en los totales, y aparece en “Cambios del mes”.
      </p>
      <button class="secondary" type="submit" style="border-color:var(--warn);color:var(--warn)">
        Anular {what}
      </button>
    </form>
  </details>
);

export interface PaymentDetail {
  id: number;
  apartmentLabel: string;
  apartmentNumber: number;
  paidOn: IsoDate;
  amountCents: number;
  method: string;
  reference: string | null;
  note: string | null;
  recordedBy: string;
  createdAt: string;
  voidedAt: string | null;
  voidReason: string | null;
}

export const PagoDetailPage: FC<{ data: PublicData; viewer: Viewer; p: PaymentDetail; canRecord: boolean; ok?: string; error?: string }> = ({
  data,
  viewer,
  p,
  canRecord,
  ok,
  error,
}) => (
  <Layout title={`Pago de ${p.apartmentLabel}`} tab="deptos" buildingName={data.buildingName} term={data.term} viewer={viewer}>
    <main>
      <a href={`/app/deptos/${p.apartmentNumber}`}>‹ {p.apartmentLabel}</a>
      <Flash ok={ok} error={error} />
      <section class="card stack">
        <h2>Pago de {p.apartmentLabel}</h2>
        <div class={`big num${p.voidedAt ? " voided" : ""}`} style="font-size:2rem">
          {formatCents(p.amountCents)}
        </div>
        {p.voidedAt && (
          <p class="notice err" style="margin:0">
            Anulado el {dayShortYear(p.voidedAt.slice(0, 10))}: {p.voidReason}
          </p>
        )}
        <dl class="kv">
          <dt>Fecha</dt>
          <dd>{dayLong(p.paidOn)}</dd>
          <dt>Forma</dt>
          <dd>{p.method === "transfer" ? "Transferencia" : "Efectivo"}</dd>
          {p.reference && (
            <>
              <dt>Referencia</dt>
              <dd>{p.reference}</dd>
            </>
          )}
          {p.note && (
            <>
              <dt>Nota</dt>
              <dd>{p.note}</dd>
            </>
          )}
          <dt>Registró</dt>
          <dd>{p.recordedBy === "import" ? "Importado de la hoja" : p.recordedBy}</dd>
        </dl>
      </section>
      {canRecord && !p.voidedAt && <VoidForm action={`/app/pagos/${p.id}/anular`} what="este pago" />}
    </main>
  </Layout>
);
