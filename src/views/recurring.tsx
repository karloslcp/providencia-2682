import type { FC } from "hono/jsx";
import type { IsoDate } from "../domain/dates";
import { formatCents } from "../domain/money";
import { frequencyLabel, type BillToShow, type RecurringBill } from "../domain/recurring";
import type { PublicData } from "../db/public";
import type { FormOptions } from "../db/records";
import type { Viewer } from "../db/session";
import { Flash } from "./app";
import { Layout } from "./components";
import { dayLong, dayShort } from "./format";

/** A bill as the admin home shows it: with the amount the app expects, if it knows. */
export interface DueBill {
  bill: RecurringBill;
  state: BillToShow<RecurringBill>["state"];
  expectedCents: number | null;
}

const stateText = (s: DueBill["state"]) =>
  s.kind === "overdue"
    ? `Vencido hace ${s.daysLate} ${s.daysLate === 1 ? "día" : "días"}`
    : s.kind === "due-today"
      ? "Vence hoy"
      : `Vence en ${s.daysLeft} ${s.daysLeft === 1 ? "día" : "días"}`;

const MethodChoice: FC<{ name: string; value: "cash" | "transfer" | null }> = ({ name, value }) => (
  <div class="grid2">
    <label class="choice">
      <input type="radio" name={name} value="cash" checked={value !== "transfer"} /> Efectivo
    </label>
    <label class="choice">
      <input type="radio" name={name} value="transfer" checked={value === "transfer"} /> Transferencia
    </label>
  </div>
);

/** "Por pagar" on the admin home: one card per bill that needs attention, overdue first. */
export const BillsSection: FC<{ due: DueBill[]; todayIso: IsoDate; canRecord: boolean }> = ({ due, todayIso, canRecord }) => (
  <section class="stack" aria-labelledby="por-pagar">
    <div class="row">
      <h2 id="por-pagar">Por pagar</h2>
      <a href="/app/recurrentes" class="small">
        Pagos recurrentes ›
      </a>
    </div>
    {due.length === 0 ? (
      <p class="muted" style="margin:0">
        No hay pagos recurrentes pendientes por ahora.
      </p>
    ) : (
      due.map(({ bill, state, expectedCents }) => (
        <article class={`card stack bill${state.kind === "overdue" ? " overdue" : ""}`}>
          <div class="row" style="align-items:flex-start">
            <div>
              <b>{bill.title}</b>
              <div class="small muted">
                En público: {bill.publicLabel} – {bill.publicDescription}
              </div>
            </div>
            <span class={`status ${state.kind === "upcoming" ? "info" : "warn"}`} style="white-space:nowrap">
              {stateText(state)}
            </span>
          </div>
          <div class="small muted">Corresponde al {dayLong(bill.nextDueOn)}</div>
          {canRecord && (
            <>
              <form method="post" action={`/app/recurrentes/${bill.id}/pagar`} enctype="multipart/form-data" class="stack">
                <input type="hidden" name="vence" value={bill.nextDueOn} />
                <MethodChoice name="metodo" value={bill.lastMethod} />
                {expectedCents === null ? (
                  <>
                    <div class="grid2">
                      <label class="field">
                        Monto
                        <input name="monto" inputmode="decimal" required placeholder="0.00" autocomplete="off" />
                      </label>
                      <label class="field">
                        Fecha de pago
                        <input name="fecha" type="date" required max={todayIso} value={todayIso} />
                      </label>
                    </div>
                    <label class="field">
                      Recibo <span class="small muted" style="font-weight:400">(opcional, solo con sesión)</span>
                      <input name="archivos" type="file" accept="image/*,application/pdf" multiple capture="environment" />
                    </label>
                    <p class="small muted archivos-info" style="margin:0" />
                    <button class="primary" type="submit">
                      Guardar pago
                    </button>
                  </>
                ) : (
                  <>
                    <button class="primary" type="submit">
                      Pagado · {formatCents(expectedCents)}
                    </button>
                    <details>
                      <summary class="small">Otro monto, otra fecha o con recibo</summary>
                      <div class="stack" style="margin-top:10px">
                        <div class="grid2">
                          <label class="field">
                            Monto
                            <input name="monto" inputmode="decimal" placeholder={formatCents(expectedCents)} autocomplete="off" />
                          </label>
                          <label class="field">
                            Fecha de pago
                            <input name="fecha" type="date" max={todayIso} value={todayIso} />
                          </label>
                        </div>
                        <label class="field">
                          Recibo <span class="small muted" style="font-weight:400">(opcional)</span>
                          <input name="archivos" type="file" accept="image/*,application/pdf" multiple capture="environment" />
                        </label>
                        <p class="small muted archivos-info" style="margin:0" />
                      </div>
                    </details>
                  </>
                )}
              </form>
              <details>
                <summary class="small" style="color:var(--warn)">
                  No aplica esta vez
                </summary>
                <form method="post" action={`/app/recurrentes/${bill.id}/no-aplica`} class="stack" style="margin-top:10px">
                  <input type="hidden" name="vence" value={bill.nextDueOn} />
                  <label class="field">
                    ¿Por qué no se paga? <span class="small muted" style="font-weight:400">(todos los vecinos lo verán)</span>
                    <input name="motivo" required minlength={5} maxlength={280} placeholder="Vacaciones, el recibo llegó en ceros…" />
                  </label>
                  <button class="secondary" type="submit">
                    Marcar como “No aplica”
                  </button>
                </form>
              </details>
            </>
          )}
        </article>
      ))
    )}
  </section>
);

const amountText = (b: RecurringBill, expectedCents: number | null) =>
  b.amountCents !== null
    ? formatCents(b.amountCents)
    : expectedCents !== null
      ? `${formatCents(expectedCents)} (según el salario)`
      : "Varía: se pregunta cada vez";

export const RecurrentesPage: FC<{
  data: PublicData;
  viewer: Viewer;
  bills: { bill: RecurringBill; expectedCents: number | null }[];
  canEdit: boolean;
  ok?: string;
}> = ({ data, viewer, bills, canEdit, ok }) => (
  <Layout title="Pagos recurrentes" tab="inicio" buildingName={data.buildingName} term={data.term} viewer={viewer}>
    <main>
      <a href="/app/inicio">‹ Administración</a>
      <h2 style="font-size:1.6rem">Pagos recurrentes</h2>
      <Flash ok={ok} />
      <p class="muted" style="margin:0">
        Los pagos que se repiten aparecen en “Por pagar” unos días antes de su fecha, para registrarlos con un toque.
      </p>
      {canEdit && (
        <a class="btn" href="/app/recurrentes/nuevo">
          + Nuevo pago recurrente
        </a>
      )}
      <ul class="list">
        {bills.map(({ bill, expectedCents }) => (
          <li class="expense">
            <div class="row">
              {canEdit ? (
                <a href={`/app/recurrentes/${bill.id}`} style="font-weight:600">
                  {bill.title}
                </a>
              ) : (
                <b>{bill.title}</b>
              )}
              {!bill.active && <span class="status">Pausado</span>}
            </div>
            <div class="meta">
              <span>{frequencyLabel(bill.every, bill.unit)}</span>
              <span>{amountText(bill, expectedCents)}</span>
              {bill.active && <span>Próximo: {dayShort(bill.nextDueOn)}</span>}
            </div>
          </li>
        ))}
      </ul>
    </main>
  </Layout>
);

export const RecurrenteFormPage: FC<{
  data: PublicData;
  viewer: Viewer;
  options: FormOptions;
  id: number | null;
  values: Record<string, string>;
  error?: string;
}> = ({ data, viewer, options, id, values, error }) => {
  const fixed = values.monto_tipo === "fijo";
  return (
    <Layout title={id ? "Editar pago recurrente" : "Nuevo pago recurrente"} tab="inicio" buildingName={data.buildingName} term={data.term} viewer={viewer}>
      <main>
        <a href="/app/recurrentes">‹ Pagos recurrentes</a>
        <h2 style="font-size:1.6rem">{id ? "Editar pago recurrente" : "Nuevo pago recurrente"}</h2>
        <Flash error={error} />
        <form method="post" action={id ? `/app/recurrentes/${id}` : "/app/recurrentes/nuevo"} class="stack">
          <label class="field">
            Nombre <span class="small muted" style="font-weight:400">(solo con sesión)</span>
            <input name="titulo" required value={values.titulo ?? ""} placeholder="Recibo de agua" />
          </label>
          <div class="grid2">
            <label class="field">
              Pagado a
              <select name="beneficiario" required>
                <option value="">Elige…</option>
                {options.payees.map((p) => (
                  <option value={String(p.id)} selected={values.beneficiario === String(p.id)}>
                    {p.name}
                  </option>
                ))}
              </select>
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
          <p class="small muted" style="margin:0">
            ¿No está en la lista? Registra primero un gasto con “+ Alguien nuevo…”.
          </p>
          <label class="field">
            Descripción pública <span class="small muted" style="font-weight:400">(todos la verán)</span>
            <input name="descripcion" required value={values.descripcion ?? ""} placeholder="Agua" />
          </label>
          <fieldset class="stack" style="border:0;margin:0;padding:0">
            <legend style="font-weight:600;margin-bottom:6px">Monto</legend>
            <div class="grid2">
              <label class="choice">
                <input type="radio" name="monto_tipo" value="varia" checked={!fixed} /> Varía
              </label>
              <label class="choice">
                <input type="radio" name="monto_tipo" value="fijo" checked={fixed} /> Siempre igual
              </label>
            </div>
            <label class="field">
              Monto fijo <span class="small muted" style="font-weight:400">(solo si es siempre igual)</span>
              <input name="monto" inputmode="decimal" value={values.monto ?? ""} placeholder="0.00" autocomplete="off" />
            </label>
            <p class="small muted" style="margin:0">
              Para el personal con salario registrado, deja “Varía”: el monto sale de su salario semanal.
            </p>
          </fieldset>
          <div class="grid2">
            <label class="field">
              Cada
              <input name="cada" type="number" min={1} max={12} required value={values.cada ?? "1"} />
            </label>
            <label class="field">
              &nbsp;
              <select name="unidad">
                <option value="week" selected={values.unidad === "week"}>
                  semana(s)
                </option>
                <option value="month" selected={values.unidad !== "week"}>
                  mes(es)
                </option>
              </select>
            </label>
          </div>
          <div class="grid2">
            <label class="field">
              Próximo pago
              <input name="proximo" type="date" required value={values.proximo ?? ""} />
            </label>
            <label class="field">
              Avisar días antes
              <input name="aviso" type="number" min={0} max={30} required value={values.aviso ?? "3"} />
            </label>
          </div>
          {id && (
            <label class="choice">
              <input type="checkbox" name="activo" value="0" checked={values.activo === "0"} /> Pausar (ya no aparece en “Por pagar”)
            </label>
          )}
          <button class="primary" type="submit">
            Guardar
          </button>
        </form>
      </main>
    </Layout>
  );
};
