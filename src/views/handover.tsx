import type { FC } from "hono/jsx";
import { differenceCents } from "../domain/handover";
import { formatCents } from "../domain/money";
import type { HandoverRow, HandoverState, SubstituteRow } from "../db/handover";
import type { PublicData } from "../db/public";
import type { Viewer } from "../db/session";
import { Flash } from "./app";
import { Layout } from "./components";
import { dayLong, dayShortYear } from "./format";

const cents = (c: number) => (c / 100).toFixed(2);
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const DifferenceLine: FC<{ diff: number }> = ({ diff }) =>
  diff === 0 ? (
    <span style="color:var(--ok)">Coincide con los registros</span>
  ) : (
    <span style="color:var(--warn)">
      {diff < 0 ? `Faltan ${formatCents(-diff)}` : `Sobran ${formatCents(diff)}`} respecto a los registros
    </span>
  );

/** What was handed over: shown to the incoming admin to confirm, and as the record afterwards. */
export const HandoverSummary: FC<{ h: HandoverRow }> = ({ h }) => (
  <div class="stack">
    <div class="row">
      <span class="muted">Entrega</span>
      <b>
        {h.fromApartmentLabel} ({h.fromName})
      </b>
    </div>
    <div class="row">
      <span class="muted">Recibe</span>
      <b>
        {h.toApartmentLabel} ({h.toName})
      </b>
    </div>
    <ul class="list">
      <li class="expense">
        <div class="row">
          <span>Fondos según los registros</span>
          <span class="num">{formatCents(h.expectedFundsCents)}</span>
        </div>
      </li>
      <li class="expense">
        <div class="row">
          <span>En efectivo</span>
          <span class="num">{formatCents(h.cashCents)}</span>
        </div>
      </li>
      <li class="expense">
        <div class="row">
          <span>Por transferencia</span>
          <span class="num">{formatCents(h.transferCents)}</span>
        </div>
      </li>
      <li class="expense">
        <div class="row">
          <b>Total entregado</b>
          <b class="num">{formatCents(h.cashCents + h.transferCents)}</b>
        </div>
        <div class="small">
          <DifferenceLine diff={differenceCents(h)} />
        </div>
      </li>
    </ul>
    {h.differenceNote && (
      <p style="margin:0">
        <span class="muted">Sobre la diferencia:</span> {h.differenceNote}
      </p>
    )}
    {h.itemsNote && (
      <p style="margin:0">
        <span class="muted">También se entrega:</span> {h.itemsNote}
      </p>
    )}
  </div>
);

export const EntregaPage: FC<{
  data: PublicData;
  viewer: Viewer;
  state: HandoverState;
  expectedFundsCents: number;
  actsForOutgoing: boolean;
  values: Record<string, string>;
  ok?: string;
  error?: string;
}> = ({ data, viewer, state, expectedFundsCents, actsForOutgoing, values, ok, error }) => {
  const h = state.pending;
  const incoming = !!h && same(h.toEmail, viewer.email);
  const c = state.custody;
  // Suggest the estimate only when it adds up; otherwise let the admin count.
  const suggest = !h && c && c.unknownCents === 0 && c.cashCents >= 0 && c.transferCents >= 0 && c.cashCents + c.transferCents === expectedFundsCents;
  const v = {
    recibe: values.recibe ?? h?.toEmail ?? "",
    efectivo: values.efectivo ?? (h ? cents(h.cashCents) : suggest ? cents(c!.cashCents) : ""),
    transferencia: values.transferencia ?? (h ? cents(h.transferCents) : suggest ? cents(c!.transferCents) : ""),
    diferencia: values.diferencia ?? h?.differenceNote ?? "",
    otros: values.otros ?? h?.itemsNote ?? "",
  };

  return (
    <Layout title="Entrega de la administración" tab="entrega" buildingName={data.buildingName} term={data.term} viewer={viewer}>
      <main>
        <h2 style="font-size:1.6rem">Entrega de la administración</h2>
        <Flash ok={ok} error={error} />
        <p class="muted" style="margin:0">
          Al terminar el turno, quien administra entrega los fondos y quien sigue confirma que los recibió. En ese momento cambia la
          administración.
        </p>

        {!state.openTerm ? (
          <p class="notice err">
            Todavía no hay un turno registrado.{" "}
            {viewer.role === "superadmin" ? <a href="/app/usuarios">Regístralo en Usuarios.</a> : "Un Superadmin debe registrarlo."}
          </p>
        ) : h?.status === "sent" ? (
          <section class="card stack">
            <h2>{incoming ? "Confirma lo que recibiste" : `Esperando a ${h.toName}`}</h2>
            <p class="small muted" style="margin:0">
              Enviada el {dayLong(h.sentAt!.slice(0, 10))}. Mientras tanto, el registro de pagos y gastos está en pausa.
            </p>
            <HandoverSummary h={h} />
            {incoming ? (
              <>
                <form method="post" action="/app/entrega/confirmar">
                  <input type="hidden" name="id" value={String(h.id)} />
                  <button class="primary" type="submit" style="width:100%">
                    Confirmo que recibí esto
                  </button>
                </form>
                <p class="small muted" style="margin:0">
                  Al confirmar, empiezas tu turno como administración con {formatCents(h.cashCents)} en efectivo y{" "}
                  {formatCents(h.transferCents)} por transferencia.
                </p>
                <details>
                  <summary class="small" style="color:var(--warn)">
                    No estoy de acuerdo
                  </summary>
                  <form method="post" action="/app/entrega/rechazar" class="stack" style="margin-top:10px">
                    <input type="hidden" name="id" value={String(h.id)} />
                    <label class="field">
                      ¿Qué no coincide?
                      <input name="motivo" required minlength={5} maxlength={280} placeholder="Recibí $500 menos en efectivo…" />
                    </label>
                    <button class="secondary" type="submit">
                      Regresar a {h.fromName}
                    </button>
                  </form>
                </details>
              </>
            ) : (
              actsForOutgoing && <CancelForm id={h.id} />
            )}
          </section>
        ) : actsForOutgoing ? (
          <>
            {state.lastRejection && h && (
              <p class="notice err" role="alert">
                {h.toName} regresó la entrega: “{state.lastRejection.reason}”. Corrige y vuelve a enviarla.
              </p>
            )}
            <section class="card stack">
              <h2>Fondos a entregar</h2>
              <div class="row">
                <span>Según los registros, hoy</span>
                <b class="num" id="entrega-esperado" data-cents={String(expectedFundsCents)}>
                  {formatCents(expectedFundsCents)}
                </b>
              </div>
              {c && (
                <p class="small muted" style="margin:0">
                  Estimado desde el inicio del turno: {formatCents(c.cashCents)} en efectivo y {formatCents(c.transferCents)} en cuenta
                  {c.unknownCents !== 0 && `, más ${formatCents(-c.unknownCents)} de gastos sin indicar cómo se pagaron`}. Es solo una guía:
                  escribe lo que de verdad entregas.
                </p>
              )}
            </section>
            <form method="post" action="/app/entrega" class="card stack" id="entrega">
              <h2>{h ? "Borrador de la entrega" : "Preparar la entrega"}</h2>
              <label class="field">
                ¿Quién recibe?
                <select name="recibe" required>
                  <option value="">Elige…</option>
                  {state.candidates.map((p) => (
                    <option value={p.email} selected={v.recibe === p.email}>
                      {p.apartmentLabel} · {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <div class="grid2">
                <label class="field">
                  En efectivo
                  <input name="efectivo" inputmode="decimal" placeholder="0.00" value={v.efectivo} autocomplete="off" />
                </label>
                <label class="field">
                  Transferencia
                  <input name="transferencia" inputmode="decimal" placeholder="0.00" value={v.transferencia} autocomplete="off" />
                </label>
              </div>
              <p class="small" style="margin:0" id="entrega-dif" aria-live="polite" />
              <label class="field">
                Si no coincide, ¿por qué? <span class="small muted" style="font-weight:400">(obligatorio si hay diferencia)</span>
                <input name="diferencia" maxlength={500} value={v.diferencia} placeholder="Un recibo de CFE quedó sin registrar…" />
              </label>
              <label class="field">
                ¿Qué más entregas? <span class="small muted" style="font-weight:400">(opcional)</span>
                <textarea name="otros" rows={3} maxlength={1000} placeholder="Llaves del cuarto de servicio, recibos en papel, pagos pendientes…">
                  {v.otros}
                </textarea>
              </label>
              <button class="primary" type="submit" name="accion" value="enviar">
                Ya entregué: pedir confirmación
              </button>
              <p class="small muted" style="margin:0">
                Al pedir confirmación se pausa el registro de pagos y gastos hasta que quien recibe confirme o la regrese.
              </p>
              <button class="secondary" type="submit" name="accion" value="guardar">
                Guardar borrador
              </button>
              <script src="/registro.js" defer />
            </form>
            {h && <CancelForm id={h.id} />}
          </>
        ) : (
          h && (
            <p class="notice" style="background:var(--info-bg);color:var(--info)">
              {h.fromName} está preparando la entrega para ti. Cuando la envíe, aquí podrás confirmarla.
            </p>
          )
        )}

        {state.past.length > 0 && (
          <section class="stack" aria-labelledby="anteriores">
            <h2 id="anteriores">Entregas anteriores</h2>
            {state.past.map((p) => (
              <details class="card">
                <summary>
                  <b>{dayShortYear(p.completedAt!.slice(0, 10))}</b> · {p.fromApartmentLabel} → {p.toApartmentLabel} ·{" "}
                  {formatCents(p.cashCents + p.transferCents)}
                </summary>
                <div style="margin-top:10px">
                  <HandoverSummary h={p} />
                </div>
              </details>
            ))}
          </section>
        )}
      </main>
    </Layout>
  );
};

const CancelForm: FC<{ id: number }> = ({ id }) => (
  <details>
    <summary class="small" style="color:var(--warn)">
      Cancelar la entrega
    </summary>
    <form method="post" action="/app/entrega/cancelar" class="stack" style="margin-top:10px">
      <input type="hidden" name="id" value={String(id)} />
      <label class="field">
        Motivo
        <input name="motivo" required minlength={5} maxlength={280} placeholder="Se eligió a otra persona…" />
      </label>
      <button class="secondary" type="submit">
        Cancelar la entrega
      </button>
    </form>
  </details>
);

export const SuplentesPage: FC<{
  data: PublicData;
  viewer: Viewer;
  substitutes: SubstituteRow[];
  candidates: { email: string; name: string }[];
  todayIso: string;
  values: Record<string, string>;
  ok?: string;
  error?: string;
}> = ({ data, viewer, substitutes, candidates, todayIso, values, ok, error }) => (
  <Layout title="Suplentes" tab="inicio" buildingName={data.buildingName} term={data.term} viewer={viewer}>
    <main>
      <a href="/app/inicio">‹ Administración</a>
      <h2 style="font-size:1.6rem">Suplentes</h2>
      <Flash ok={ok} error={error} />
      <p class="muted" style="margin:0">
        Alguien que cubre a la administración, por ejemplo en vacaciones, puede registrar pagos y gastos. La suplencia termina en la
        fecha que indiques, cuando la quites, o con la entrega de la administración.
      </p>
      {substitutes.length > 0 && (
        <ul class="list">
          {substitutes.map((s) => (
            <li class="expense stack" style="gap:8px">
              <div class="row">
                <b>{s.userName}</b>
                <span class="small muted" style="white-space:nowrap">
                  {s.startsOn > todayIso ? `desde ${dayShortYear(s.startsOn)}` : "activa"}
                </span>
              </div>
              <div class="meta">
                <span>{s.endsOn ? `hasta el ${dayLong(s.endsOn)}` : "hasta que se quite"}</span>
                <span>{s.reason}</span>
              </div>
              <form method="post" action={`/app/suplentes/${s.id}/quitar`}>
                <button class="secondary" type="submit">
                  Quitar suplencia
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
      <form method="post" action="/app/suplentes" class="card stack">
        <h2>Nueva suplencia</h2>
        <label class="field">
          ¿Quién suple?
          <select name="usuario" required>
            <option value="">Elige…</option>
            {candidates.map((u) => (
              <option value={u.email} selected={values.usuario === u.email}>
                {u.name}
              </option>
            ))}
          </select>
        </label>
        <div class="grid2">
          <label class="field">
            Desde
            <input name="desde" type="date" required min={todayIso} value={values.desde ?? todayIso} />
          </label>
          <label class="field">
            Hasta <span class="small muted" style="font-weight:400">(opcional)</span>
            <input name="hasta" type="date" min={todayIso} value={values.hasta ?? ""} />
          </label>
        </div>
        <label class="field">
          Motivo
          <input name="motivo" required minlength={5} maxlength={280} value={values.motivo ?? ""} placeholder="Vacaciones del 20 al 31 de diciembre" />
        </label>
        <button class="primary" type="submit">
          Dar suplencia
        </button>
      </form>
    </main>
  </Layout>
);
