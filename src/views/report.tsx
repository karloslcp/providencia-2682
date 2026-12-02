import type { FC } from "hono/jsx";
import { raw } from "hono/html";
import type { IsoDate, Period } from "../domain/dates";
import type { ApartmentStatus } from "../domain/ledger";
import { formatCents } from "../domain/money";
import type { PublicExpense } from "../db/public";
import { dayLong, dayShort, monthLower, monthTitle } from "./format";
import { ICON_SVG } from "./icon";
import { QR_SVG } from "./qr";
import type { ResumenModel } from "./model";

/**
 * The monthly report to share (for example on the building's WhatsApp group
 * on the 1st). The same figures as Resumen, laid out as a document: no
 * header, tabs or month arrows, and it prints to one or two pages.
 * It shows the funds, so it's for logged-in users; it never shows names.
 */

/** At a month's close a fee isn't late yet (it's due that day), but it wasn't paid in the month: say so. */
const statusText = (s: ApartmentStatus, closed: boolean): { text: string; tone: "ok" | "info" | "warn" } => {
  switch (s.kind) {
    case "al-corriente":
      return { text: "Al corriente", tone: "ok" };
    case "saldo-a-favor":
      return { text: `Al corriente, ${formatCents(s.creditCents)} a favor`, tone: "ok" };
    case "mes-en-curso":
      if (s.partial) return { text: `Pago parcial: faltan ${formatCents(s.owedCents)}`, tone: closed ? "warn" : "info" };
      return closed ? { text: "Falta la cuota del mes", tone: "warn" } : { text: "Pendiente del mes", tone: "info" };
    case "con-adeudos":
      return { text: `Debe ${formatCents(s.owedCents)} (${s.months} ${s.months === 1 ? "mes" : "meses"})`, tone: "warn" };
  }
};

const CSS = `
@page{size:letter;margin:14mm}
*{box-sizing:border-box}
body{margin:0;font-family:"Atkinson Hyperlegible Next",system-ui,sans-serif;color:#1d1b18;background:#f4f1ea;font-size:15px;line-height:1.4}
.toolbar{max-width:8.5in;margin:16px auto 0;padding:0 12px;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between}
.toolbar a{color:#0E5A60;font-weight:600}
.toolbar form{display:flex;gap:8px;align-items:center}
.toolbar select,.toolbar button{font:inherit;font-size:16px;padding:10px 12px;border-radius:10px;border:1px solid #cfc9bc;background:#fff}
.toolbar button.print{background:#0E5A60;color:#fff;border-color:#0E5A60;font-weight:700}
.sheet{max-width:8.5in;margin:12px auto 24px;padding:28px 26px;background:#fff;box-shadow:0 1px 6px rgba(0,0,0,.12);border-radius:6px}
header.top{display:flex;gap:14px;align-items:center;border-bottom:3px solid #0E5A60;padding-bottom:14px}
header.top > svg{width:52px;height:52px;flex:none}
header.top .title{flex:1}
.online{flex:none;display:flex;flex-direction:column;align-items:center;gap:4px;text-align:center;color:inherit;text-decoration:none}
.online .qr{width:96px;height:96px}
.online .qr svg{width:100%;height:100%;display:block}
.online .url{font-weight:700;font-size:14px;color:#0E5A60}
.online .hint{font-size:11px;color:#57534c;max-width:130px;line-height:1.25}
header.top .building{margin:0;font-size:14px;letter-spacing:.06em;text-transform:uppercase;color:#57534c;font-weight:700}
h1{margin:2px 0 0;font-size:26px;color:#0E5A60}
.asof{margin:2px 0 0;color:#57534c;font-size:14px}
h2{font-size:17px;margin:22px 0 8px;color:#0E5A60}
.funds{display:flex;flex-wrap:wrap;gap:16px;align-items:stretch;margin-top:18px}
.big{flex:1 1 220px;background:#EAF3F3;border-radius:10px;padding:14px 16px}
.big .label{font-size:14px;color:#3d3a35;font-weight:600}
.big .amount{font-size:30px;font-weight:700;color:#0E5A60;font-variant-numeric:tabular-nums}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
td,th{padding:7px 4px;border-bottom:1px solid #ebe6dc;text-align:left;vertical-align:top}
th{font-size:13px;color:#57534c;font-weight:700}
td.num,th.num{text-align:right;white-space:nowrap}
tbody td:first-child{white-space:nowrap}
tr.total td{font-weight:700;border-bottom:0;border-top:2px solid #1d1b18}
.flow{flex:1 1 260px}
.flow td{border-bottom:0;padding:4px}
.tone-ok{color:#2e6b3a}
.tone-info{color:#1f5a85}
.tone-warn{color:#9A3A00;font-weight:600}
.muted{color:#57534c}
.small{font-size:13px}
ul.changes{margin:0;padding-left:18px}
ul.changes li{margin:4px 0}
footer{margin-top:24px;padding-top:10px;border-top:1px solid #ebe6dc;color:#57534c;font-size:12px;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap}
section.funds,tr,li{break-inside:avoid}
h2{break-after:avoid}
@media screen and (max-width:560px){.online{display:none}}
@media print{
  body{background:#fff;font-size:13px}
  .toolbar{display:none}
  .sheet{margin:0;padding:0;box-shadow:none;max-width:none}
}
`;

export const ReportPage: FC<{
  buildingName: string;
  host: string;
  m: ResumenModel;
  expenses: PublicExpense[];
  months: Period[];
  generatedOn: IsoDate;
}> = ({ buildingName, host, m, expenses, months, generatedOn }) => {
  const r = m.report;
  const period = m.nav.period;
  const categories = m.categories.filter((c) => c.cents > 0);
  return (
    <html lang="es">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex, nofollow" />
        <title>{`Reporte de ${monthLower(period)} · ${buildingName}`}</title>
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="icon" href="/favicon.png" type="image/png" sizes="32x32" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible+Next:wght@400;600;700&display=swap" />
        <style>{raw(CSS)}</style>
      </head>
      <body>
        <div class="toolbar">
          <a href="/app/inicio">‹ Volver</a>
          <form method="get" action="/app/reporte">
            <label class="muted small" for="mes">
              Mes
            </label>
            <select id="mes" name="mes" onchange="this.form.submit()">
              {months.map((p) => (
                <option value={p} selected={p === period}>
                  {monthTitle(p)}
                </option>
              ))}
            </select>
            <noscript>
              <button type="submit">Ver</button>
            </noscript>
          </form>
          <button type="button" class="print" onclick="window.print()">
            Imprimir o guardar como PDF
          </button>
        </div>

        <main class="sheet">
          <header class="top">
            {raw(ICON_SVG)}
            <div class="title">
              <p class="building">{buildingName}</p>
              <h1>Reporte de {monthLower(period)}</h1>
              <p class="asof">
                {m.nav.isCurrent ? `Mes en curso: cifras al ${dayLong(m.nav.asOf)}` : `Cierre al ${dayLong(m.nav.asOf)}`}
              </p>
            </div>
            <a class="online" href={`https://${host}`}>
              <span class="qr" role="img" aria-label={`Código QR que abre ${host}`}>
                {raw(QR_SVG)}
              </span>
              <span class="url">{host}</span>
              <span class="hint">Escanea con la cámara para ver los detalles en línea</span>
            </a>
          </header>

          <section class="funds" aria-label="Fondos">
            <div class="big">
              <div class="label">Fondos disponibles</div>
              <div class="amount">{formatCents(r.fondosDisponiblesCents)}</div>
              <div class="small muted">al {dayLong(m.nav.asOf)}</div>
            </div>
            <table class="flow">
              <tbody>
                <tr>
                  <td>Fondos a inicio de mes</td>
                  <td class="num">{formatCents(r.fondosInicioCents)}</td>
                </tr>
                <tr>
                  <td>+ Cuotas cobradas</td>
                  <td class="num">{formatCents(r.cuotasPagadasCents)}</td>
                </tr>
                <tr>
                  <td>− Gastos</td>
                  <td class="num">{formatCents(r.gastosCents)}</td>
                </tr>
                <tr class="total">
                  <td>= Fondos disponibles</td>
                  <td class="num">{formatCents(r.fondosDisponiblesCents)}</td>
                </tr>
              </tbody>
            </table>
          </section>

          <section>
            <h2>Cuotas por departamento</h2>
            <table>
              <thead>
                <tr>
                  <th>Depto</th>
                  <th>Estado al {dayShort(m.nav.asOf)}</th>
                  <th class="num">Pagó en el mes</th>
                </tr>
              </thead>
              <tbody>
                {m.apartments.map((a) => {
                  const s = statusText(a.status, !m.nav.isCurrent);
                  return (
                    <tr>
                      <td>{a.label}</td>
                      <td class={`tone-${s.tone}`}>{s.text}</td>
                      <td class="num">{a.paidInMonthCents ? formatCents(a.paidInMonthCents) : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p class="small muted" style="margin:8px 0 0">
              Cuotas del mes sin pagar: {formatCents(r.cuotasMesNoPagadasCents)} · de meses anteriores:{" "}
              {formatCents(r.cuotasAnterioresNoPagadasCents)}
            </p>
          </section>

          <section>
            <h2>Gastos del mes</h2>
            {expenses.length === 0 ? (
              <p class="muted">No hubo gastos.</p>
            ) : (
              <>
                <table>
                  <tbody>
                    {categories.map((c) => (
                      <tr>
                        <td>{c.name}</td>
                        <td class="num">{formatCents(c.cents)}</td>
                      </tr>
                    ))}
                    <tr class="total">
                      <td>Total</td>
                      <td class="num">{formatCents(r.gastosCents)}</td>
                    </tr>
                  </tbody>
                </table>
                <h2 style="font-size:15px">Detalle</h2>
                <table>
                  <thead>
                    <tr>
                      <th>Fecha</th>
                      <th>Concepto</th>
                      <th class="num">Monto</th>
                    </tr>
                  </thead>
                  <tbody>
                    {expenses.map((e) => (
                      <tr>
                        <td style="white-space:nowrap">{dayShort(e.spentOn)}</td>
                        <td>
                          {e.title}
                          <span class="muted small"> · {e.category}</span>
                        </td>
                        <td class="num">{formatCents(e.amountCents)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </section>

          {m.changes.length > 0 && (
            <section>
              <h2>Cambios del mes</h2>
              <ul class="changes">
                {m.changes.map((ch) => (
                  <li>
                    {ch.text}
                    {ch.detail && <span class="muted"> {ch.detail}</span>}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <footer>
            <span>
              Detalle, comprobantes y estado de cada depto en <strong>{host}</strong>. Para ver los comprobantes, pide tu acceso a la
              administración.
            </span>
            <span>Generado el {dayLong(generatedOn)}</span>
          </footer>
        </main>
      </body>
    </html>
  );
};
