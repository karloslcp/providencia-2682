/**
 * One-time import of the "Control de Fondos" Google Sheet, exported as .xlsx.
 *
 *   npx tsx scripts/import-sheet.ts data/Control_de_Fondos.xlsx
 *
 * Reads the values the Sheet last calculated (formulas aren't re-evaluated,
 * so Google-only functions like QUERY are fine), converts them to the app's
 * tables, checks every month's figures against the Sheet's own rules, and
 * writes data/import.sql. Nothing touches the database: review the report,
 * then apply the SQL to an empty database with
 *
 *   npx wrangler d1 execute providencia --remote --file data/import.sql
 *
 * Real data, including people's names (data/import-config.json), stays in
 * data/, which Git ignores.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { readSheet } from "read-excel-file/node";
import { addDays, addMonths, periodOf, periodsBetween, todayIn, type IsoDate, type Period } from "../src/domain/dates";
import { allocate, apartmentStatus, type Charge, type Payment } from "../src/domain/ledger";
import { formatCents } from "../src/domain/money";
import { monthlyReport, type Expense } from "../src/domain/report";

type Cell = string | number | boolean | Date | null;
type Row = Cell[];

// ------------------------------------------------------------ settings

/**
 * People's names, the employee and the recurring bills live in a config
 * file next to the export, in data/ (git-ignored), because this repository
 * is public. scripts/import-config.example.json shows the shape.
 */
interface ImportConfig {
  /** What the public site shows instead of a person's name. Editable in the app later. */
  publicLabels: Record<string, string>;
  employee: { name: string; startDate: IsoDate };
  /** Month (1–12) when building-admin terms usually change hands, as agreed in assembly. Optional. */
  termEndMonth?: number;
  /**
   * Bills that repeat, by payee. Next due dates come from the last payment.
   * Amounts are left empty: the employee's comes from the current salary,
   * the others vary.
   */
  recurring: Record<string, { every: number; unit: "week" | "month"; remind: number; concept: string; description: string }>;
}
const CATEGORIES = ["Limpieza", "Electricidad", "Agua", "Jardinería", "Trabajos de Mantenimiento", "Otros Insumos"];

// ------------------------------------------------------------- helpers

const warnings: string[] = [];
const problems: string[] = [];

function isoDate(v: Cell, where: string): IsoDate {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  throw new Error(`${where}: se esperaba una fecha y hay ${JSON.stringify(v)}`);
}

function cents(v: Cell, where: string): number {
  if (typeof v !== "number") throw new Error(`${where}: se esperaba un monto y hay ${JSON.stringify(v)}`);
  const exact = v * 100;
  const rounded = Math.round(exact);
  if (Math.abs(exact - rounded) > 1e-6) {
    warnings.push(`${where}: ${v} no es un monto en centavos; se redondea a ${formatCents(rounded)}. Confirma cuánto se pagó realmente.`);
  }
  return rounded;
}

const text = (v: Cell) => (v === null || v === undefined ? "" : String(v).trim());
const sql = (v: string | number | null) =>
  v === null ? "NULL" : typeof v === "number" ? String(v) : `'${v.replace(/'/g, "''")}'`;

function headerIndex(rows: Row[], names: string[], sheet: string): { at: number; col: Record<string, number> } {
  for (let r = 0; r < rows.length; r++) {
    const cells = rows[r]!.map(text);
    if (names.every((n) => cells.includes(n))) {
      return { at: r, col: Object.fromEntries(names.map((n) => [n, cells.indexOf(n)])) };
    }
  }
  throw new Error(`${sheet}: no encontré los encabezados ${names.join(", ")}`);
}

function apartmentNumber(label: string, where: string): number {
  const m = /^Depto\s+(\d+)$/i.exec(label);
  if (!m) throw new Error(`${where}: "${label}" no es un departamento`);
  return Number(m[1]);
}

// ---------------------------------------------------------------- read

const file = process.argv[2];
const until: Period = process.argv.includes("--until")
  ? process.argv[process.argv.indexOf("--until") + 1]!
  : periodOf(todayIn("America/Mexico_City"));
const configPath = process.argv.includes("--config")
  ? process.argv[process.argv.indexOf("--config") + 1]!
  : "data/import-config.json";
const out = process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1]! : "data/import.sql";
if (!file) {
  console.error("Uso: npx tsx scripts/import-sheet.ts <archivo.xlsx> [--config data/import-config.json] [--until YYYY-MM] [--out data/import.sql]");
  process.exit(1);
}
if (!existsSync(configPath)) {
  console.error(`Falta ${configPath}. Copia scripts/import-config.example.json ahí y complétalo.`);
  process.exit(1);
}
const config = JSON.parse(readFileSync(configPath, "utf8")) as ImportConfig;
const PUBLIC_LABELS = config.publicLabels;
const EMPLOYEE = config.employee;
const RECURRING = config.recurring;
if (config.termEndMonth !== undefined && !(Number.isInteger(config.termEndMonth) && config.termEndMonth >= 1 && config.termEndMonth <= 12)) {
  console.error(`termEndMonth debe ser un mes del 1 al 12, no ${config.termEndMonth}.`);
  process.exit(1);
}
const today = todayIn("America/Mexico_City");

const cuotasRows = (await readSheet(file, "Cuotas de Mantenimiento")) as Row[];
const gastosRows = (await readSheet(file, "Gastos")) as Row[];
const resumenRows = (await readSheet(file, "Resumen")) as Row[];
const actividadesRows = (await readSheet(file, "Actividades")) as Row[];

// -------------------------------------------------------------- cuotas

interface CuotaRow {
  line: number;
  apartment: number;
  period: Period;
  paidOn: IsoDate | null;
  amountCents: number;
}
const cuotas: CuotaRow[] = [];
{
  const { at, col } = headerIndex(cuotasRows, ["Depto", "Cuota de", "Fecha de Pago", "Cuota"], "Cuotas");
  for (let r = at + 1; r < cuotasRows.length; r++) {
    const row = cuotasRows[r]!;
    const where = `Cuotas, fila ${r + 1}`;
    const label = text(row[col["Depto"]!] ?? null);
    if (!label) continue;
    const paid = row[col["Fecha de Pago"]!] ?? null;
    cuotas.push({
      line: r + 1,
      apartment: apartmentNumber(label, where),
      period: periodOf(isoDate(row[col["Cuota de"]!] ?? null, where)),
      paidOn: paid === null || paid === "" ? null : isoDate(paid, where),
      amountCents: cents(row[col["Cuota"]!] ?? null, where),
    });
  }
}

// Charges: one per row, up to `until`. Later months are created by the monthly job.
let nextId = 1;
const charges: (Charge & { line: number })[] = cuotas
  .filter((c) => c.period <= until)
  .map((c) => ({ id: nextId++, apartmentId: c.apartment, period: c.period, kind: "monthly" as const, amountCents: c.amountCents, line: c.line }));
const seen = new Set<string>();
for (const c of charges) {
  const key = `${c.apartmentId}/${c.period}`;
  if (seen.has(key)) problems.push(`Depto ${c.apartmentId} tiene dos cuotas para ${c.period} (fila ${c.line}).`);
  seen.add(key);
}

// Payments: rows paid by the same apartment on the same day are one payment.
const paymentMap = new Map<string, Payment>();
for (const c of cuotas) {
  if (!c.paidOn) continue;
  const key = `${c.apartment}/${c.paidOn}`;
  const p = paymentMap.get(key) ?? { id: nextId++, apartmentId: c.apartment, paidOn: c.paidOn, amountCents: 0 };
  p.amountCents += c.amountCents;
  paymentMap.set(key, p);
}
const payments = [...paymentMap.values()].sort((a, b) => a.paidOn.localeCompare(b.paidOn) || a.apartmentId - b.apartmentId);

// Fees: the most common amount is the standard fee; anything else is an exception.
const amountCount = new Map<number, number>();
for (const c of charges) amountCount.set(c.amountCents, (amountCount.get(c.amountCents) ?? 0) + 1);
const standardCents = [...amountCount.entries()].sort((a, b) => b[1] - a[1])[0]![0];
const firstPeriod = charges.map((c) => c.period).sort()[0]!;
const overrides: { apartmentId: number; amountCents: number | null; effectiveFrom: Period }[] = [];
for (let apt = 1; apt <= 10; apt++) {
  let current: number | null = null; // null = standard
  for (const c of charges.filter((x) => x.apartmentId === apt).sort((a, b) => a.period.localeCompare(b.period))) {
    const wanted = c.amountCents === standardCents ? null : c.amountCents;
    if (wanted !== current) {
      overrides.push({ apartmentId: apt, amountCents: wanted, effectiveFrom: c.period });
      current = wanted;
    }
  }
}

// -------------------------------------------------------------- gastos

interface GastoRow {
  line: number;
  spentOn: IsoDate;
  category: string;
  payee: string;
  description: string;
  amountCents: number;
}
const gastos: GastoRow[] = [];
{
  const { at, col } = headerIndex(gastosRows, ["Fecha", "Servicio", "Pagado A", "Descripción", "Monto"], "Gastos");
  for (let r = at + 1; r < gastosRows.length; r++) {
    const row = gastosRows[r]!;
    const where = `Gastos, fila ${r + 1}`;
    const date = row[col["Fecha"]!] ?? null;
    if (date === null || date === "") continue;
    const category = text(row[col["Servicio"]!] ?? null);
    if (!CATEGORIES.includes(category)) problems.push(`${where}: categoría desconocida "${category}".`);
    gastos.push({
      line: r + 1,
      spentOn: isoDate(date, where),
      category,
      payee: text(row[col["Pagado A"]!] ?? null),
      description: text(row[col["Descripción"]!] ?? null),
      amountCents: cents(row[col["Monto"]!] ?? null, where),
    });
  }
}
const payeeNames = [...new Set(gastos.map((g) => g.payee))].sort();
const payeeId = new Map(payeeNames.map((n, i) => [n, i + 1]));
const publicLabel = (name: string) => PUBLIC_LABELS[name] ?? name;
const categoryId = (name: string) => CATEGORIES.indexOf(name) + 1;

/** The public description never names a person: their name becomes their public label. */
function publicDescription(g: GastoRow): string {
  let d = g.description || (RECURRING[g.payee]?.description ?? g.category);
  for (const person of Object.keys(PUBLIC_LABELS)) {
    const first = person.split(" ")[0]!;
    if (d.includes(person) || d.includes(first)) {
      const masked = d.replaceAll(person, PUBLIC_LABELS[person]!.toLowerCase()).replaceAll(first, PUBLIC_LABELS[person]!.toLowerCase());
      warnings.push(`Gastos, fila ${g.line}: "${d}" nombra a una persona; en público dirá "${masked}".`);
      d = masked;
    }
  }
  return d;
}

const expenses: (Expense & { row: GastoRow })[] = gastos.map((g) => ({
  id: nextId++,
  spentOn: g.spentOn,
  categoryId: categoryId(g.category),
  amountCents: g.amountCents,
  row: g,
}));

// The employee's weekly salary: each distinct amount of a plain weekly payment, from its first date.
const salaryHistory: { weeklyCents: number; from: IsoDate }[] = [];
for (const g of gastos.filter((x) => x.payee === EMPLOYEE.name && x.category === "Limpieza" && !x.description)) {
  if (salaryHistory.at(-1)?.weeklyCents !== g.amountCents) salaryHistory.push({ weeklyCents: g.amountCents, from: g.spentOn });
}

// ---------------------------------------------------------- actividades

const actividades: { doneOn: IsoDate; description: string }[] = [];
for (const [i, row] of actividadesRows.entries()) {
  const d = row[0] ?? null;
  const desc = text(row[1] ?? null);
  if (d instanceof Date && desc) actividades.push({ doneOn: isoDate(d, `Actividades, fila ${i + 1}`), description: desc });
}

// ------------------------------------------------------------- checks

// 1. Every month, against the Sheet's own rules (cash basis, row by row).
const firstMonth = [firstPeriod, payments[0]?.paidOn.slice(0, 7) ?? until, expenses[0]?.spentOn.slice(0, 7) ?? until].sort()[0]!;
const input = { openingBalanceCents: 0, charges, payments, expenses };
const monthLines: string[] = [];
for (const period of periodsBetween(firstMonth, until)) {
  const start = `${period}-01`;
  const end = addDays(addMonths(start, 1, 1), -1);
  const report = monthlyReport(input, period, today);
  const sheetInicio =
    cuotas.filter((c) => c.paidOn && c.paidOn < start).reduce((s, c) => s + c.amountCents, 0) -
    gastos.filter((g) => g.spentOn < start).reduce((s, g) => s + g.amountCents, 0);
  const sheetPagadas = cuotas.filter((c) => c.paidOn && c.paidOn >= start && c.paidOn <= end).reduce((s, c) => s + c.amountCents, 0);
  const sheetGastos = gastos.filter((g) => g.spentOn >= start && g.spentOn <= end).reduce((s, g) => s + g.amountCents, 0);
  const ok =
    report.fondosInicioCents === sheetInicio && report.cuotasPagadasCents === sheetPagadas && report.gastosCents === sheetGastos;
  if (!ok) problems.push(`${period}: el reporte no coincide con la hoja.`);
  monthLines.push(
    `| ${period} | ${formatCents(report.fondosInicioCents)} | ${formatCents(report.cuotasPagadasCents)} | ${formatCents(report.gastosCents)} | ${formatCents(report.fondosDisponiblesCents)} | ${ok ? "✓" : "✗"} |`,
  );
}

// 2. Unpaid months per apartment: the Sheet marks paid rows; the app applies payments oldest first.
const statusLines: string[] = [];
for (let apt = 1; apt <= 10; apt++) {
  const sheetUnpaid = cuotas.filter((c) => c.apartment === apt && !c.paidOn && c.period <= until).map((c) => c.period).sort();
  const ledger = allocate(
    charges.filter((c) => c.apartmentId === apt),
    payments.filter((p) => p.apartmentId === apt),
  );
  const appUnpaid = ledger.charges.filter((b) => b.remainingCents > 0).map((b) => b.charge.period);
  const partial = ledger.charges.filter((b) => b.remainingCents > 0 && b.paidCents > 0);
  if (sheetUnpaid.join() !== appUnpaid.join()) {
    problems.push(
      `Depto ${apt}: la hoja tiene sin pagar [${sheetUnpaid.join(", ")}] y la app, aplicando pagos al mes más antiguo, [${appUnpaid.join(", ")}].`,
    );
  }
  for (const b of partial) warnings.push(`Depto ${apt}: ${b.charge.period} queda pagado en parte (${formatCents(b.paidCents)}).`);
  const s = apartmentStatus(charges.filter((c) => c.apartmentId === apt), payments.filter((p) => p.apartmentId === apt), today);
  const label =
    s.kind === "al-corriente" ? "Al corriente" : s.kind === "saldo-a-favor" ? `Saldo a favor ${formatCents(s.creditCents)}` :
    s.kind === "mes-en-curso" ? `Mes en curso, debe ${formatCents(s.owedCents)}` : `Con adeudos, debe ${formatCents(s.owedCents)}`;
  statusLines.push(`| Depto ${apt} | ${label} | ${ledger.creditCents ? formatCents(ledger.creditCents) : ""} |`);
}

// 3. The Resumen tab's saved figures, for the month it shows.
{
  const find = (label: string) => {
    const row = resumenRows.find((r) => r.some((c) => text(c) === label));
    const value = row?.find((c) => typeof c === "number");
    return typeof value === "number" ? value : null;
  };
  const shownRow = resumenRows.find((r) => r.some((c) => text(c) === "Resumen del Mes"));
  const shown = shownRow?.find((c) => c instanceof Date) as Date | undefined;
  if (shown) {
    const period = shown.toISOString().slice(0, 7);
    const report = monthlyReport(input, period, today);
    const pairs: [string, number][] = [
      ["Fondos a Inicio de Mes", report.fondosInicioCents],
      ["Cuotas Pagadas en el Mes", report.cuotasPagadasCents],
      ["Gastos del Mes", report.gastosCents],
      ["Fondos Disponibles", report.fondosDisponiblesCents],
      ["Cuotas del Mes aún no Pagadas", report.cuotasMesNoPagadasCents],
      ["Cuotas Anteriores aún no Pagadas", report.cuotasAnterioresNoPagadasCents],
    ];
    for (const [label, app] of pairs) {
      const sheet = find(label);
      if (sheet === null) continue;
      const diff = app - Math.round(sheet * 100);
      if (diff !== 0) {
        warnings.push(`Resumen ${period}, "${label}": la hoja dice ${sheet} y la app ${formatCents(app)} (diferencia de ${diff} centavos, por redondeo).`);
      }
    }
  }
}

// ----------------------------------------------------------------- SQL

const lines: string[] = [
  "-- Generated by scripts/import-sheet.ts. Apply ONCE, to a database with migrations",
  "-- applied and no data besides the seed (settings, apartments, categories).",
  `-- Source: ${file} · until ${until} · generated ${new Date().toISOString()}`,
  "",
  `UPDATE settings SET opening_balance_cents = 0, opening_date = '${firstMonth}-01', term_end_month = ${config.termEndMonth ?? "NULL"} WHERE id = 1;`,
  "",
  "-- Fees",
  `INSERT INTO building_fees (amount_cents, effective_from, created_by) VALUES (${standardCents}, '${firstPeriod}', 'import');`,
  ...overrides.map(
    (o) => `INSERT INTO fee_overrides (apartment_id, amount_cents, effective_from, created_by) VALUES (${o.apartmentId}, ${sql(o.amountCents)}, '${o.effectiveFrom}', 'import');`,
  ),
  "",
  "-- Charges",
  ...charges.map(
    (c) => `INSERT INTO charges (id, apartment_id, period, kind, amount_cents) VALUES (${c.id}, ${c.apartmentId}, '${c.period}', 'monthly', ${c.amountCents});`,
  ),
  "",
  "-- Payments (the Sheet doesn't say cash or transfer: recorded as cash)",
  ...payments.map(
    (p) =>
      `INSERT INTO payments (id, apartment_id, paid_on, amount_cents, method, note, recorded_by, created_at) VALUES (${p.id}, ${p.apartmentId}, '${p.paidOn}', ${p.amountCents}, 'cash', 'Importado de la hoja', 'import', '${p.paidOn}T12:00:00.000Z');`,
  ),
  "",
  "-- Payees",
  ...payeeNames.map((n) => `INSERT INTO payees (id, name, public_label) VALUES (${payeeId.get(n)}, ${sql(n)}, ${sql(publicLabel(n))});`),
  "",
  "-- Employee",
  `INSERT INTO employees (id, name, start_date, payee_id) VALUES (1, ${sql(EMPLOYEE.name)}, '${EMPLOYEE.startDate}', ${payeeId.get(EMPLOYEE.name)});`,
  ...salaryHistory.map(
    (s) => `INSERT INTO employee_salaries (employee_id, weekly_cents, effective_from) VALUES (1, ${s.weeklyCents}, '${s.from}');`,
  ),
  "",
  "-- Expenses",
  ...expenses.map((e) => {
    const g = e.row;
    const employee = g.payee === EMPLOYEE.name ? "1" : "NULL";
    return `INSERT INTO expenses (id, spent_on, category_id, payee_id, employee_id, amount_cents, public_description, internal_note, recorded_by, created_at) VALUES (${e.id}, '${g.spentOn}', ${categoryId(g.category)}, ${payeeId.get(g.payee)}, ${employee}, ${g.amountCents}, ${sql(publicDescription(g))}, ${sql(g.description || null)}, 'import', '${g.spentOn}T12:00:00.000Z');`;
  }),
  "",
  "-- Recurring bills, due again one period after their last payment",
  ...Object.entries(RECURRING).flatMap(([payee, r], i) => {
    const last = gastos.filter((g) => g.payee === payee && (payee !== EMPLOYEE.name || !g.description)).at(-1);
    if (!last) return [];
    const next = r.unit === "week" ? addDays(last.spentOn, 7 * r.every) : addMonths(last.spentOn, r.every);
    return [
      `INSERT INTO recurring_expenses (id, title, category_id, payee_id, employee_id, concept, public_description, amount_cents, every, unit, starts_on, next_due_on, remind_days_before) VALUES (${i + 1}, ${sql(`${payee} · ${r.concept}`)}, ${categoryId(last.category)}, ${payeeId.get(payee)}, ${payee === EMPLOYEE.name ? 1 : "NULL"}, ${sql(r.concept)}, ${sql(r.description)}, NULL, ${r.every}, '${r.unit}', '${last.spentOn}', '${next}', ${r.remind});`,
    ];
  }),
  "",
  "-- Activities",
  ...actividades.map((a) => `INSERT INTO activities (done_on, description, public, recorded_by) VALUES ('${a.doneOn}', ${sql(a.description)}, 1, 'import');`),
  "",
];
writeFileSync(out, lines.join("\n"));

// -------------------------------------------------------------- report

const last = monthlyReport(input, until, today);
console.log(`# Importación de ${file}

Hoy: ${today} · Cuotas hasta: ${until}

| Concepto | Cantidad |
| --- | --- |
| Cuotas (cargos) | ${charges.length} |
| Pagos (agrupados por depto y fecha) | ${payments.length} |
| Gastos | ${expenses.length} |
| Beneficiarios | ${payeeNames.length} |
| Actividades | ${actividades.length} |
| Cuota estándar | ${formatCents(standardCents)} desde ${firstPeriod} |
| Excepciones | ${overrides.map((o) => `Depto ${o.apartmentId}: ${o.amountCents === null ? "estándar" : formatCents(o.amountCents)} desde ${o.effectiveFrom}`).join("; ") || "ninguna"} |
| Pago semanal de ${EMPLOYEE.name} | ${salaryHistory.map((s) => `${formatCents(s.weeklyCents)} desde ${s.from}`).join("; ")} |
| Fondos disponibles (${until}) | ${formatCents(last.fondosDisponiblesCents)} |

## Mes por mes, contra las reglas de la hoja

| Mes | Fondos al inicio | Cuotas pagadas | Gastos | Fondos disponibles | ¿Coincide? |
| --- | --- | --- | --- | --- | --- |
${monthLines.join("\n")}

## Estado de cada departamento hoy

| Depto | Estado | Saldo a favor |
| --- | --- | --- |
${statusLines.join("\n")}

## Beneficiarios (nombre → cómo aparece en público)

${payeeNames.map((n) => `- ${n} → ${publicLabel(n)}`).join("\n")}

## Problemas (${problems.length})

${problems.map((p) => `- ${p}`).join("\n") || "Ninguno."}

## Avisos (${warnings.length})

${warnings.map((w) => `- ${w}`).join("\n") || "Ninguno."}

SQL escrito en ${out}.`);
if (problems.length) process.exitCode = 2;
