import type { FC } from "hono/jsx";
import { addMonthsToPeriod, type Period } from "../domain/dates";
import { exceptionFor, feeFor, standardFeeFor, type FeeChange } from "../domain/fees";
import { formatCents } from "../domain/money";
import type { FeePreviewRow, FeeState } from "../db/fees";
import type { PublicData } from "../db/public";
import type { Viewer } from "../db/session";
import { Flash } from "./app";
import { Layout } from "./components";
import { dayShortYear, monthLower } from "./format";
import { CLIENT_SRC } from "./assets";

const fee = (c: number | null) => (c === null ? "Sin cuota" : c === 0 ? "Exento" : formatCents(c));

export function changeSummary(change: FeeChange, state: FeeState): string {
  const from = `desde ${monthLower(change.from)}`;
  switch (change.kind) {
    case "standard-keep-exceptions":
      return `Cuota general de ${formatCents(change.amountCents)} ${from}; los departamentos con cuota especial la conservan.`;
    case "standard-all":
      return `Cuota de ${formatCents(change.amountCents)} para todos ${from}; se terminan las cuotas especiales.`;
    case "apartment": {
      const label = state.apartments.find((a) => a.id === change.apartmentId)?.label ?? "El departamento";
      return `${label} paga ${fee(change.amountCents)} ${from}.`;
    }
  }
}

export const CuotasPage: FC<{
  data: PublicData;
  viewer: Viewer;
  state: FeeState;
  current: Period;
  canEdit: boolean;
  values: Record<string, string>;
  ok?: string;
  error?: string;
}> = ({ data, viewer, state, current, canEdit, values, ok, error }) => {
  const standard = standardFeeFor(current, state.buildingFees);
  const upcoming = [
    ...state.buildingFees.filter((f) => f.effectiveFrom > current).map((f) => ({ from: f.effectiveFrom, text: `Cuota general: ${fee(f.amountCents)}` })),
    ...state.overrides
      .filter((o) => o.effectiveFrom > current)
      .map((o) => ({
        from: o.effectiveFrom,
        text: `${state.apartments.find((a) => a.id === o.apartmentId)?.label ?? "?"}: ${o.amountCents === null ? "vuelve a la cuota general" : fee(o.amountCents)}`,
      })),
  ].sort((a, b) => (a.from < b.from ? -1 : 1));
  const history = [
    ...state.buildingFees.map((f) => ({ from: f.effectiveFrom, at: f.createdAt, by: f.createdBy, text: `Cuota general: ${fee(f.amountCents)}` })),
    ...state.overrides.map((o) => ({
      from: o.effectiveFrom,
      at: o.createdAt,
      by: o.createdBy,
      text: `${state.apartments.find((a) => a.id === o.apartmentId)?.label ?? "?"}: ${o.amountCents === null ? "vuelve a la cuota general" : fee(o.amountCents)}`,
    })),
  ].sort((a, b) => (a.from > b.from ? -1 : a.from < b.from ? 1 : a.at > b.at ? -1 : 1));
  const months = Array.from({ length: 13 }, (_, i) => addMonthsToPeriod(current, i));
  const tipo = values.tipo ?? "general";

  return (
    <Layout title="Cuotas" tab="inicio" buildingName={data.buildingName} term={data.term} viewer={viewer}>
      <main>
        <a href="/app/inicio">‹ Administración</a>
        <h2 style="font-size:1.6rem">Cuotas de mantenimiento</h2>
        <Flash ok={ok} error={error} />

        <section class="card stack" aria-labelledby="vigentes">
          <h2 id="vigentes">En {monthLower(current)}</h2>
          <div class="row">
            <span>Cuota general</span>
            <b class="num">{fee(standard)}</b>
          </div>
          <ul class="list">
            {state.apartments.map((a) => {
              const special = exceptionFor(a.id, current, state.overrides) !== null;
              return (
                <li class="expense">
                  <div class="row">
                    <span>
                      {a.label} {special && <span class="status info">Cuota especial</span>}
                    </span>
                    <span class="num">{fee(feeFor(a.id, current, state.buildingFees, state.overrides))}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        {upcoming.length > 0 && (
          <section class="card stack" aria-labelledby="programados">
            <h2 id="programados">Cambios programados</h2>
            {upcoming.map((u) => (
              <div class="row">
                <span>{u.text}</span>
                <span class="small muted" style="white-space:nowrap">
                  desde {monthLower(u.from)}
                </span>
              </div>
            ))}
          </section>
        )}

        {canEdit && (
          <form method="post" action="/app/cuotas/revisar" class="card stack" id="cuota">
            <h2>Cambiar cuota</h2>
            <p class="small muted" style="margin:0">
              Los meses ya pasados no cambian. Antes de guardar verás cuánto pagará cada departamento.
            </p>
            <fieldset class="stack" style="border:0;margin:0;padding:0">
              <legend style="font-weight:600;margin-bottom:6px">¿Qué cambia?</legend>
              <label class="choice wrap">
                <input type="radio" name="tipo" value="general" checked={tipo === "general"} />
                <span>
                  Cuota general
                  <span class="small muted block">Las cuotas especiales se conservan</span>
                </span>
              </label>
              <label class="choice wrap">
                <input type="radio" name="tipo" value="todos" checked={tipo === "todos"} />
                <span>
                  Cuota para todos
                  <span class="small muted block">Se terminan las cuotas especiales</span>
                </span>
              </label>
              <label class="choice wrap">
                <input type="radio" name="tipo" value="depto" checked={tipo === "depto"} />
                <span>
                  Un departamento
                  <span class="small muted block">Su cuota especial; 0 lo exenta</span>
                </span>
              </label>
            </fieldset>
            <label class="field" id="cuota-depto">
              Departamento <span class="small muted" style="font-weight:400">(solo para “Un departamento”)</span>
              <select name="depto">
                <option value="">Elige…</option>
                {state.apartments.map((a) => (
                  <option value={String(a.id)} selected={values.depto === String(a.id)}>
                    {a.label}
                  </option>
                ))}
              </select>
            </label>
            <div class="grid2">
              <label class="field">
                Nueva cuota
                <input name="monto" inputmode="decimal" required placeholder="1,000.00" value={values.monto ?? ""} autocomplete="off" />
              </label>
              <label class="field">
                Desde
                <select name="desde">
                  {months.map((p) => (
                    <option value={p} selected={(values.desde ?? addMonthsToPeriod(current, 1)) === p}>
                      {monthLower(p)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <button class="primary" type="submit">
              Revisar cambio
            </button>
            <script src={CLIENT_SRC} defer />
          </form>
        )}

        <section class="stack" aria-labelledby="historial">
          <h2 id="historial">Historial</h2>
          <ul class="list">
            {history.map((h) => (
              <li class="expense">
                <div class="row">
                  <span>{h.text}</span>
                  <span class="small muted" style="white-space:nowrap">
                    desde {monthLower(h.from)}
                  </span>
                </div>
                <div class="meta">
                  <span>{h.by && h.by !== "import" ? `${h.by}, ${dayShortYear(h.at.slice(0, 10))}` : "Importado de la hoja"}</span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </Layout>
  );
};

export const CuotasConfirmPage: FC<{
  data: PublicData;
  viewer: Viewer;
  state: FeeState;
  change: FeeChange;
  rows: FeePreviewRow[];
  current: Period;
  values: Record<string, string>;
}> = ({ data, viewer, state, change, rows, current, values }) => {
  const changed = rows.filter((r) => r.beforeCents !== r.afterCents);
  return (
    <Layout title="Revisar cambio de cuota" tab="inicio" buildingName={data.buildingName} term={data.term} viewer={viewer}>
      <main>
        <a href="/app/cuotas">‹ Cuotas</a>
        <h2 style="font-size:1.6rem">Revisa el cambio</h2>
        <section class="card stack">
          <p style="margin:0">
            <b>{changeSummary(change, state)}</b>
          </p>
          <ul class="list">
            {rows.map((r) => (
              <li class="expense">
                <div class="row">
                  <span>{r.label}</span>
                  {r.beforeCents === r.afterCents ? (
                    <span class="num muted">{fee(r.afterCents)}</span>
                  ) : (
                    <span class="num">
                      <s class="muted">{fee(r.beforeCents)}</s> → <b>{fee(r.afterCents)}</b>
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {changed.length === 0 ? (
            <p class="notice err" style="margin:0">
              Con este cambio nadie paga distinto en {monthLower(change.from)}.
            </p>
          ) : (
            change.from === current && (
              <p class="notice" style="margin:0;background:var(--info-bg);color:var(--info)">
                Aplica desde este mes: las cuotas de {monthLower(current)} que ya se cobraron con el monto anterior se reemplazan, y los
                pagos se vuelven a aplicar solos.
              </p>
            )
          )}
        </section>
        <form method="post" action="/app/cuotas" class="stack">
          {["tipo", "depto", "monto", "desde"].map((k) => (
            <input type="hidden" name={k} value={values[k] ?? ""} />
          ))}
          <button class="primary" type="submit" disabled={changed.length === 0}>
            Guardar cambio
          </button>
        </form>
        <form method="post" action="/app/cuotas/editar">
          {["tipo", "depto", "monto", "desde"].map((k) => (
            <input type="hidden" name={k} value={values[k] ?? ""} />
          ))}
          <button class="secondary" type="submit" style="width:100%">
            Corregir
          </button>
        </form>
      </main>
    </Layout>
  );
};
