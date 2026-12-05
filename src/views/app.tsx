import type { FC } from "hono/jsx";
import { benefits } from "../domain/benefits";
import type { IsoDate } from "../domain/dates";
import { formatCents } from "../domain/money";
import type { AdminState } from "../db/admin";
import type { EmployeeView, PrivateExtras } from "../db/private";
import type { PublicData, PublicExpense, Voided } from "../db/public";
import type { Viewer } from "../db/session";
import { ReceiptPicker } from "./receipts";
import { Icon, Layout } from "./components";
import { LockedNote, VoidForm } from "./record";
import { dayLong, dayShortYear, MONTH_NAMES } from "./format";
import { CLIENT_SRC } from "./assets";

const SIZE = (b: number) => (b > 1_000_000 ? `${(b / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1000))} KB`);

export const Flash: FC<{ ok?: string; error?: string }> = ({ ok, error }) =>
  error ? (
    <p class="notice err" role="alert">
      {error}
    </p>
  ) : ok ? (
    <p class="notice ok" role="status">
      {ok}
    </p>
  ) : null;

export const NoAccessPage: FC<{ email: string | null; reason: string }> = ({ email, reason }) => (
  <Layout title="Sin acceso" tab={null} buildingName="Providencia 2682" term={null}>
    <main>
      <section class="card stack">
        <h2>No tienes acceso todavía</h2>
        <p style="margin:0">
          {email ? (
            <>
              Entraste como <b>{email}</b>, pero ese correo no tiene cuenta en la app.
            </>
          ) : (
            reason
          )}
        </p>
        <p style="margin:0">Pide a la administración del edificio que te agregue. Mientras tanto, todo lo público sigue disponible.</p>
        <a class="btn" href="/">
          Ir al resumen público
        </a>
        {email && (
          <a class="btn" href="/cdn-cgi/access/logout">
            Salir y entrar con otro correo
          </a>
        )}
      </section>
    </main>
  </Layout>
);

export const ExpensePage: FC<{
  data: PublicData;
  priv: PrivateExtras;
  viewer: Viewer;
  e: PublicExpense & Partial<Voided>;
  canRecord: boolean;
  /** An admin who can record, but not change this one (someone else recorded it). */
  locked?: boolean;
  /** Can record: offer "Repetir este gasto" (it creates a recurring bill, it doesn't change this one). */
  canRepeat?: boolean;
  ok?: string;
  error?: string;
}> = ({ data, priv, viewer, e, canRecord: canRecordAny, locked, canRepeat, ok, error }) => {
  const info = priv.expenses.get(e.id);
  const voided = e.voidedOn !== undefined;
  const canRecord = canRecordAny && !voided;
  const files = priv.attachments.get(e.id) ?? [];
  return (
    <Layout title={e.title} tab="gastos" buildingName={data.buildingName} term={data.term} viewer={viewer}>
      <main>
        <a href={`/app/gastos?mes=${e.spentOn.slice(0, 7)}`}>‹ Gastos de ese mes</a>
        <Flash ok={ok} error={error} />
        {voided && (
          <p class="notice err" role="note">
            Anulado el {dayLong(e.voidedOn!)}: {e.voidReason}. No cuenta en los totales.
          </p>
        )}
        <section class="card stack">
          <h2>{voided ? <s>{e.title}</s> : e.title}</h2>
          <div class="big num" style="font-size:2rem">
            {formatCents(e.amountCents)}
          </div>
          <dl class="kv">
            <dt>Fecha</dt>
            <dd>{dayLong(e.spentOn)}</dd>
            <dt>Categoría</dt>
            <dd>{e.category}</dd>
            <dt>Pagado a</dt>
            <dd>{info ? <a href={`/app/directorio/${info.payeeId}`}>{info.payeeName} ›</a> : "—"}</dd>
            {info?.internalNote && (
              <>
                <dt>Nota</dt>
                <dd>{info.internalNote}</dd>
              </>
            )}
            <dt>Registró</dt>
            <dd>{info?.recordedBy === "import" ? "Importado de la hoja" : (info?.recordedBy ?? "—")}</dd>
          </dl>
          <p class="small muted" style="margin:0">
            En la página pública aparece como “{e.title}”.
          </p>
          {canRepeat && !voided && info && info.recurringId === null && (
            <a class="small repeat-link" href={`/app/recurrentes/nuevo?gasto=${e.id}`}>
              <Icon name="repeat" size={16} /> Repetir este gasto
            </a>
          )}
        </section>
        <section class="stack" aria-labelledby="comprobantes">
          <h2 id="comprobantes">Comprobantes</h2>
          {files.length === 0 ? (
            <p class="muted" style="margin:0">
              Sin comprobantes.
            </p>
          ) : (
            <div class="files">
              {files.map((f) =>
                f.mime.startsWith("image/") ? (
                  <a href={`/app/archivos/${f.id}`}>
                    <img src={`/app/archivos/${f.id}`} alt={f.originalName ?? "Comprobante"} loading="lazy" />
                  </a>
                ) : (
                  // registro.js puts the PDF itself here where the browser can show it inline.
                  <a class="pdf-tile" href={`/app/archivos/${f.id}`} data-pdf={`/app/archivos/${f.id}`}>
                    <span class="pdf-face">
                      <Icon name="file" size={32} />
                      <b>PDF</b>
                    </span>
                    <span class="pdf-name">{f.originalName ?? "Comprobante"}</span>
                    <span class="small muted">{SIZE(f.sizeBytes)} · Ver PDF</span>
                  </a>
                ),
              )}
            </div>
          )}
          {canRecord && (
            <form method="post" action={`/app/gastos/${e.id}/comprobantes`} enctype="multipart/form-data" class="stack" id="gasto-archivos">
              <ReceiptPicker title="Agregar comprobantes" required />
              <button class="primary" type="submit">
                Guardar comprobantes
              </button>
            </form>
          )}
        </section>
        {canRecord && <VoidForm action={`/app/gastos/${e.id}/anular`} what="este gasto" />}
        {locked && !voided && info && <LockedNote recordedBy={info.recordedBy} recordedByEmail={info.recordedByEmail} what="gasto" viewerEmail={viewer.email} />}
        <script src={CLIENT_SRC} defer />
      </main>
    </Layout>
  );
};

export const PersonalPage: FC<{ data: PublicData; viewer: Viewer; employees: EmployeeView[]; today: IsoDate }> = ({
  data,
  viewer,
  employees,
  today,
}) => (
  <Layout title="Personal" tab="personal" buildingName={data.buildingName} term={data.term} viewer={viewer}>
    <main>
      {employees.length === 0 && <p class="card muted">No hay personal registrado.</p>}
      {employees.map((emp) => {
        const current = emp.salaries.filter((s) => s.effectiveFrom <= today).at(-1);
        const b = current ? benefits(current.weeklyCents, emp.startDate, today) : null;
        // Weekly pay (named "Salario semanal" before December 2026).
        const weekly = (d: string) => /^(pago|salario) semanal/i.test(d);
        const salaries = emp.paidThisYear.filter((p) => weekly(p.description));
        const others = emp.paidThisYear.filter((p) => !weekly(p.description));
        return (
          <section class="stack" aria-labelledby={`emp-${emp.id}`}>
            <h2 id={`emp-${emp.id}`}>{emp.name}</h2>
            <p class="muted" style="margin:0">
              Desde el {dayLong(emp.startDate)}
              {b && ` · ${b.years} años de antigüedad`}
            </p>
            {b && current && (
              <div class="card stack">
                <dl class="kv">
                  <dt>Pago semanal</dt>
                  <dd class="num">
                    {formatCents(current.weeklyCents)} desde {dayShortYear(current.effectiveFrom)}
                  </dd>
                  <dt>Pago diario</dt>
                  <dd class="num">{formatCents(b.dailyCents)}</dd>
                  <dt>Aguinaldo (15 días)</dt>
                  <dd class="num">{formatCents(b.aguinaldoCents)}</dd>
                  <dt>Vacaciones ({b.vacationDays} días)</dt>
                  <dd class="num">{formatCents(b.vacationPayCents)}</dd>
                  <dt>Prima vacacional (25%)</dt>
                  <dd class="num">{formatCents(b.primaVacacionalCents)}</dd>
                </dl>
                <p class="small muted" style="margin:0">
                  Mínimos de la Ley Federal del Trabajo (arts. 76, 80 y 87), calculados con el pago de hoy. Confírmalos con un contador.
                </p>
              </div>
            )}
            <div class="card stack">
              <h3 style="margin:0;font-size:1rem">Pagado en {today.slice(0, 4)}</h3>
              <div class="row">
                <span>Pagos semanales ({salaries.length})</span>
                <b class="num">{formatCents(salaries.reduce((s, p) => s + p.amountCents, 0))}</b>
              </div>
              {others.map((p) => (
                <div class="row">
                  <span>
                    {p.description} <span class="small muted">· {dayShortYear(p.spentOn)}</span>
                  </span>
                  <b class="num">{formatCents(p.amountCents)}</b>
                </div>
              ))}
            </div>
            {emp.salaries.length > 1 && (
              <details class="card">
                <summary>Historial del pago semanal</summary>
                {emp.salaries.map((s) => (
                  <div class="row">
                    <span>Desde {dayShortYear(s.effectiveFrom)}</span>
                    <span class="num">{formatCents(s.weeklyCents)} a la semana</span>
                  </div>
                ))}
              </details>
            )}
          </section>
        );
      })}
    </main>
  </Layout>
);

export const UsuariosPage: FC<{
  data: PublicData;
  viewer: Viewer;
  state: AdminState;
  fundsCents: number;
  ok?: string;
  error?: string;
  now: string;
}> = ({ data, viewer, state, fundsCents, ok, error, now }) => {
  const label = (id: number | null) => state.apartments.find((a) => a.id === id)?.label ?? "Sin depto";
  const AptSelect: FC<{ name: string; value: number | null }> = ({ name, value }) => (
    <select name={name}>
      <option value="">Sin departamento</option>
      {state.apartments.map((a) => (
        <option value={String(a.id)} selected={a.id === value}>
          {a.label}
        </option>
      ))}
    </select>
  );
  return (
    <Layout title="Usuarios y turnos" tab="usuarios" buildingName={data.buildingName} term={data.term} viewer={viewer}>
      <main>
        <Flash ok={ok} error={error} />

        <section class="card stack" aria-labelledby="turno">
          <h2 id="turno">Administración en turno</h2>
          {state.openTerm ? (
            <>
              <div style="font-size:1.3rem;font-weight:700">
                {state.openTerm.apartmentLabel} · {state.openTerm.userName}
              </div>
              <div class="muted">Desde el {dayLong(state.openTerm.startedAt.slice(0, 10))}</div>
              <p class="small muted" style="margin:0">
                El siguiente turno empieza con un <a href="/app/traspaso">traspaso de la administración</a>.
              </p>
            </>
          ) : state.termsCount === 0 ? (
            <form method="post" action="/app/usuarios/primer-turno" class="stack">
              <p style="margin:0">
                Todavía no hay nadie en turno, así que nadie puede registrar pagos ni gastos (salvo Superadmin). Registra a quien administra hoy; los
                siguientes turnos empiezan con un traspaso.
              </p>
              <label class="field">
                ¿Quién administra hoy?
                <select name="user" required>
                  {state.users
                    .filter((u) => u.active && u.apartmentId !== null)
                    .map((u) => (
                      <option value={u.email}>
                        {label(u.apartmentId)} · {u.name}
                      </option>
                    ))}
                </select>
              </label>
              <p class="small muted" style="margin:0">
                Su turno empieza con los {formatCents(fundsCents)} que hay según los registros.
              </p>
              <input type="hidden" name="startedAt" value={now} />
              <button class="primary" type="submit">
                Registrar turno
              </button>
            </form>
          ) : (
            <p class="muted" style="margin:0">
              No hay turno abierto. Hay un traspaso en proceso.
            </p>
          )}
        </section>

        <section class="card stack" aria-labelledby="mes">
          <h2 id="mes">Mes de cambio de administración</h2>
          <form method="post" action="/app/usuarios/mes" class="stack">
            <label class="field">
              Se avisa a la administración 30 días antes de que termine
              <select name="month">
                <option value="">Sin mes</option>
                {MONTH_NAMES.map((m, i) => (
                  <option value={String(i + 1)} selected={state.termEndMonth === i + 1}>
                    {m.charAt(0).toUpperCase() + m.slice(1)}
                  </option>
                ))}
              </select>
            </label>
            <button class="secondary" type="submit">
              Guardar mes
            </button>
          </form>
        </section>

        <section class="stack" aria-labelledby="usuarios">
          <h2 id="usuarios">Usuarios</h2>
          <p class="small muted" style="margin:0">
            Cada correo también debe estar en la política “Vecinos” de Cloudflare Access para poder entrar.
          </p>
          <ul class="list">
            {state.users.map((u) => (
              <li style="padding:12px 16px">
                <details>
                  <summary style="cursor:pointer;display:flex;justify-content:space-between;gap:8px;min-height:32px">
                    <span>
                      <b>{u.name}</b> <span class="small muted">· {label(u.apartmentId)}</span>
                      <div class="small muted">{u.email}</div>
                    </span>
                    <span class="small" style="white-space:nowrap">
                      {u.active ? (u.baseRole === "superadmin" ? "Superadmin" : "Vecino") : "Inactivo"}
                      {state.openTerm?.userEmail === u.email && " · en turno"}
                    </span>
                  </summary>
                  <form method="post" action={`/app/usuarios/editar?email=${encodeURIComponent(u.email)}`} class="stack" style="margin-top:12px">
                    <label class="field">
                      Nombre
                      <input name="name" value={u.name} required />
                    </label>
                    <label class="field">
                      Departamento
                      <AptSelect name="apartment" value={u.apartmentId} />
                    </label>
                    <label class="field">
                      Rol
                      <select name="role">
                        <option value="vecino" selected={u.baseRole === "vecino"}>
                          Vecino
                        </option>
                        <option value="superadmin" selected={u.baseRole === "superadmin"}>
                          Superadmin
                        </option>
                      </select>
                    </label>
                    <label class="field">
                      Estado
                      <select name="active">
                        <option value="1" selected={u.active}>
                          Activo
                        </option>
                        <option value="0" selected={!u.active}>
                          Inactivo (ya no puede entrar)
                        </option>
                      </select>
                    </label>
                    <button class="secondary" type="submit">
                      Guardar cambios
                    </button>
                  </form>
                </details>
              </li>
            ))}
          </ul>
          <details class="card">
            <summary>+ Agregar usuario</summary>
            <form method="post" action="/app/usuarios/nuevo" class="stack" style="margin-top:12px">
              <label class="field">
                Correo
                <input name="email" type="email" required autocomplete="off" />
              </label>
              <label class="field">
                Nombre
                <input name="name" required />
              </label>
              <label class="field">
                Departamento
                <AptSelect name="apartment" value={null} />
              </label>
              <label class="field">
                Rol
                <select name="role">
                  <option value="vecino">Vecino</option>
                  <option value="superadmin">Superadmin</option>
                </select>
              </label>
              <button class="primary" type="submit">
                Agregar
              </button>
            </form>
          </details>
        </section>

        <section class="stack" aria-labelledby="inquilinos">
          <h2 id="inquilinos">Quién vive en cada departamento</h2>
          <p class="small muted" style="margin:0">
            Solo se ve con sesión. En público solo aparece el número de departamento.
          </p>
          <form method="post" action="/app/usuarios/inquilinos" class="card stack">
            {state.apartments.map((a) => (
              <label class="field">
                {a.label}
                <input name={`apt-${a.id}`} value={a.tenantName ?? ""} />
              </label>
            ))}
            <button class="secondary" type="submit">
              Guardar nombres
            </button>
          </form>
        </section>
      </main>
    </Layout>
  );
};
