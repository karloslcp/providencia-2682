import type { FC } from "hono/jsx";
import type { IsoDate } from "../domain/dates";
import type { TermEndNotice } from "../domain/handover";
import { formatCents } from "../domain/money";
import type { PublicData } from "../db/public";
import type { FormOptions, RecentRecord } from "../db/records";
import type { Viewer } from "../db/session";
import { Flash } from "./app";
import { Icon, Layout, StatusPill, statusDetail, type IconName } from "./components";
import { dayLong, dayShortYear, monthLower } from "./format";
import type { PaymentPreview, ResumenModel } from "./model";
import { BillsSection, stateText, type DueBill } from "./recurring";
import type { ReturnTo } from "./nav";
import { AvisosBox } from "./avisos";
import { avisosCopy } from "./avisos-copy";
import { ReceiptPicker } from "./receipts";
import { CLIENT_SRC } from "./assets";

export const PausedNotice: FC = () => (
  <p class="notice err" role="alert">
    Hay un traspaso de la administración esperando confirmación: el registro de pagos y gastos está en pausa hasta que se confirme o se cancele.
  </p>
);

/** "Más opciones" on the admin home: each with a line saying what it's for. */
const MoreOptions: FC<{ viewer: Viewer }> = ({ viewer }) => {
  const runsTerm = viewer.holdsTerm || viewer.role === "superadmin";
  const items: { href: string; icon: IconName; title: string; desc: string }[] = [
    { href: "/app/reporte", icon: "receipt", title: "Reporte del mes", desc: "Para compartir con los vecinos" },
    { href: "/app/cuotas", icon: "coins", title: "Cuotas", desc: "Cuánto paga cada departamento" },
    { href: "/app/recurrentes", icon: "repeat", title: "Pagos recurrentes", desc: "Agua, luz y pago semanal" },
    { href: "/app/directorio", icon: "book", title: "Directorio", desc: "A quién llamar y qué ha hecho" },
    ...(runsTerm
      ? [
          { href: "/app/suplentes", icon: "people" as IconName, title: "Suplentes", desc: "Alguien que te cubra unos días" },
          { href: "/app/traspaso", icon: "swap" as IconName, title: "Traspaso", desc: "Al terminar tu turno" },
        ]
      : []),
    { href: "/app/personal", icon: "person", title: "Personal", desc: "Pago semanal y prestaciones" },
    ...(viewer.role === "superadmin"
      ? [{ href: "/app/usuarios", icon: "shield" as IconName, title: "Usuarios", desc: "Quién puede entrar y con qué permisos" }]
      : []),
    { href: "/cartel", icon: "qr", title: "Cartel con QR", desc: "Para imprimir y pegar en la entrada" },
  ];
  return (
    <section class="stack" aria-labelledby="mas-opciones">
      <h2 id="mas-opciones">Más opciones</h2>
      <ul class="menu-list">
        {items.map((it) => (
          <li>
            <a href={it.href}>
              <span class="menu-icon">
                <Icon name={it.icon} size={22} />
              </span>
              <span class="menu-text">
                <b>{it.title}</b>
                <span class="small muted">{it.desc}</span>
              </span>
              <Icon name="chevron" size={18} />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
};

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
              Cuando se elija a quien sigue, <a href="/app/traspaso">prepara el traspaso</a>.
            </p>
          </section>
        )}

        <div class="grid2">
          <a class="btn big-btn" href="/app/pagos/nuevo" aria-disabled={!canRecord}>
            <Icon name="wallet" size={26} />
            Registrar pago
            <span class="small">de una cuota</span>
          </a>
          <a class="btn big-btn" href="/app/gastos/nuevo" aria-disabled={!canRecord}>
            <Icon name="receipt" size={26} />
            Registrar gasto
            <span class="small">del edificio</span>
          </a>
        </div>

        <BillsSection due={due} todayIso={todayIso} canRecord={canRecord} />
        <AvisosBox intro={avisosCopy(viewer).box} />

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
                    <a class="row-link" href={x.kind === "gasto" ? `/app/gastos/${x.id}` : `/app/pagos/${x.id}`} style="font-weight:600">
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

        <script src={CLIENT_SRC} defer />
        <MoreOptions viewer={viewer} />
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
  back: ReturnTo;
  error?: string;
}> = ({ data, viewer, options, todayIso, values, back, error }) => (
  <Layout title="Registrar pago" tab={back.tab} buildingName={data.buildingName} term={data.term} viewer={viewer}>
    <main>
      <a href={back.href}>‹ {back.label}</a>
      <h2 style="font-size:1.6rem">Registrar pago</h2>
      <Flash error={error} />
      <form method="post" action="/app/pagos/nuevo" class="stack" id="pago">
        <input type="hidden" name="volver" value={back.href} />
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
        <details class="note" open={!!values.nota}>
          <summary class="small">Agregar una nota (opcional)</summary>
          <label class="field" style="margin-top:8px">
            Nota
            <textarea name="nota" rows={2}>
              {values.nota ?? ""}
            </textarea>
          </label>
        </details>
        <section id="vista-previa" class="card stack" aria-live="polite">
          <p class="muted" style="margin:0">
            Elige el departamento y el monto para ver a qué meses se aplica.
          </p>
        </section>
        <button class="primary" type="submit">
          Registrar pago
        </button>
        <p class="small muted" style="margin:0">
          Los pagos no se borran: si hay un error, se anulan con un motivo y queda registrado quién lo hizo.
        </p>
      </form>
      <script src={CLIENT_SRC} defer />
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
  back: ReturnTo;
  /** Bills in "Por pagar": if the payee and category match one, the form offers to record it as that payment. */
  due?: DueBill[];
  error?: string;
}> = ({ data, viewer, options, todayIso, values, back, due = [], error }) => (
  <Layout title="Registrar gasto" tab={back.tab} buildingName={data.buildingName} term={data.term} viewer={viewer}>
    <main>
      <a href={back.href}>‹ {back.label}</a>
      <h2 style="font-size:1.6rem">Registrar gasto</h2>
      <Flash error={error} />
      <form method="post" action="/app/gastos/nuevo" enctype="multipart/form-data" class="stack" id="gasto">
        <input type="hidden" name="volver" value={back.href} />
        <fieldset class="step">
          <legend>¿En qué se gastó?</legend>
          <div class="grid2">
            {options.categories.map((c) => (
              <label class="choice wrap">
                <input type="radio" name="categoria" value={String(c.id)} required checked={values.categoria === String(c.id)} /> {c.name}
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset class="step" id="pagado-a">
          <legend>¿A quién se le pagó?</legend>
          <p class="small muted payee-hint" hidden>
            Primero elige en qué se gastó.
          </p>
          <p class="small muted payee-none" hidden>
            Nadie ha cobrado en esta categoría todavía.
          </p>
          <div class="stack payee-list" style="gap:8px">
            {options.payees.map((p) => (
              <label class="choice wrap payee" data-cats={p.categoryIds.join(",")} data-label={p.publicLabel} data-desc={p.lastDescription ?? ""}>
                <input type="radio" name="beneficiario" value={String(p.id)} required checked={values.beneficiario === String(p.id)} />
                <span>
                  {p.name}
                  {p.publicLabel !== p.name && <span class="small muted block">En público: {p.publicLabel}</span>}
                </span>
              </label>
            ))}
          </div>
          <button type="button" class="link-button payee-all" hidden>
            Ver a todos
          </button>
          <details class="new-payee" open={values.beneficiario === "nuevo"}>
            <summary class="button-like">
              <span class="when-closed">
                <Icon name="plus" size={18} /> Agregar a alguien nuevo
              </span>
              <span class="when-open">Cancelar y elegir de la lista</span>
            </summary>
            <div class="stack" style="margin-top:12px">
              <label class="choice wrap new-payee-check">
                <input type="radio" name="beneficiario" value="nuevo" checked={values.beneficiario === "nuevo"} /> Es alguien nuevo
              </label>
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
          </details>
        </fieldset>

        {due.map(({ bill, state, expectedCents }) => (
          // Shown by registro.js when the chosen payee and category are this bill's; disabled (not sent) otherwise.
          <div
            class="due-match"
            data-payee={String(bill.payeeId)}
            data-cat={String(bill.categoryId)}
            data-desc={bill.publicDescription}
            data-monto={expectedCents === null ? "" : (expectedCents / 100).toFixed(2)}
            hidden
          >
            <label class="choice wrap">
              <input type="checkbox" name="recurrente" value={`${bill.id}:${bill.nextDueOn}`} checked disabled />
              <span>
                <b>Es el pago pendiente “{bill.title}”</b>
                <span class="small block">
                  {stateText(state)}. Se quitará de Por pagar.
                </span>
              </span>
            </label>
          </div>
        ))}

        <div class="grid2">
          <label class="field">
            Monto
            <input name="monto" inputmode="decimal" required placeholder="0.00" value={values.monto ?? ""} autocomplete="off" />
          </label>
          <label class="field">
            Fecha
            <input name="fecha" type="date" required max={todayIso} min={options.earliest} value={values.fecha ?? todayIso} />
          </label>
        </div>
        <label class="field">
          Descripción <span class="small muted" style="font-weight:400">(todos la verán)</span>
          <input name="descripcion" required value={values.descripcion ?? ""} placeholder="Pago semanal, recibo de agua, focos…" />
        </label>
        <p class="preview">
          <span class="eyebrow">Así se verá en público</span>
          <b id="vista-publica">—</b>
        </p>
        <ReceiptPicker />
        <details class="note" open={!!values.nota}>
          <summary class="small">Agregar una nota interna (opcional)</summary>
          <label class="field" style="margin-top:8px">
            Nota
            <textarea name="nota" rows={2}>
              {values.nota ?? ""}
            </textarea>
          </label>
        </details>
        <button class="primary" type="submit">
          Registrar gasto
        </button>
      </form>
      <script src={CLIENT_SRC} defer />
    </main>
  </Layout>
);

/** Shown to an admin looking at a record they can't change: who recorded it, and who can. */
export const LockedNote: FC<{ recordedBy: string; recordedByEmail: string; what: string; viewerEmail: string }> = ({
  recordedBy,
  recordedByEmail,
  what,
  viewerEmail,
}) => {
  const mine = recordedByEmail.toLowerCase() === viewerEmail.toLowerCase();
  const text =
    recordedByEmail === "import"
      ? `Este ${what} se importó de la hoja de cálculo. Solo un Superadmin puede anularlo o agregarle comprobantes.`
      : mine
        ? `Registraste este ${what} en un turno anterior. Ya solo un Superadmin puede anularlo o agregarle comprobantes.`
        : `Este ${what} lo registró ${recordedBy}. Solo esa persona, durante su mismo turno, o un Superadmin puede anularlo o agregarle comprobantes.`;
  return (
    <p class="notice locked" role="note">
      <Icon name="lock" size={16} />
      <span>{text}</span>
    </p>
  );
};

export const VoidForm: FC<{ action: string; what: string }> = ({ action, what }) => (
  <details class="omit danger">
    <summary class="button-like">Anular {what}</summary>
    <form method="post" action={action} class="stack card" style="margin-top:12px">
      <label class="field">
        ¿Por qué se anula? <span class="small muted" style="font-weight:400">(todos los vecinos lo verán)</span>
        <input name="motivo" required minlength={5} maxlength={280} placeholder="Se registró dos veces, monto equivocado…" />
      </label>
      <p class="small muted" style="margin:0">
        No se borra: queda tachado en la lista, sin contar en los totales, y aparece en “Cambios del mes”.
      </p>
      <button class="secondary" type="submit" style="border-color:var(--warn);color:var(--warn)">
        Confirmar que se anula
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
  recordedByEmail: string;
  createdAt: string;
  voidedAt: string | null;
  voidReason: string | null;
}

export const PagoDetailPage: FC<{ data: PublicData; viewer: Viewer; p: PaymentDetail; canRecord: boolean; locked: boolean; ok?: string; error?: string }> = ({
  data,
  viewer,
  p,
  canRecord,
  locked,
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
      {locked && !p.voidedAt && <LockedNote recordedBy={p.recordedBy} recordedByEmail={p.recordedByEmail} what="pago" viewerEmail={viewer.email} />}
    </main>
  </Layout>
);
