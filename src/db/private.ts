import type { IsoDate } from "../domain/dates";
import type { Cents } from "../domain/money";

/**
 * What logged-in users see on top of the public data: names, notes,
 * payment methods and attachments. Loaded only under /app, after the
 * Access token and the user have been checked.
 */
export interface PrivateExtras {
  tenantNames: Map<number, string>;
  expenses: Map<number, { payeeId: number; payeeName: string; internalNote: string | null; method: string | null; recordedBy: string; recordedByEmail: string; createdAt: string; recurringId: number | null }>;
  attachments: Map<number, { id: number; originalName: string | null; mime: string; sizeBytes: number }[]>;
  payments: Map<number, { method: string; reference: string | null; note: string | null; recordedBy: string }>;
}

export async function loadPrivateExtras(db: D1Database): Promise<PrivateExtras> {
  const [apts, expenses, attachments, payments] = await db.batch([
    db.prepare("SELECT id, tenant_name FROM apartments WHERE tenant_name IS NOT NULL AND tenant_name <> ''"),
    db.prepare(
      `SELECT e.id, e.payee_id, p.name AS payee_name, e.internal_note, e.method, COALESCE(u.name, e.recorded_by) AS recorded_by, e.recorded_by AS recorded_by_email, e.created_at, e.recurring_expense_id
         FROM expenses e JOIN payees p ON p.id = e.payee_id LEFT JOIN users u ON u.email = e.recorded_by`,
    ),
    db.prepare("SELECT id, expense_id, original_name, mime, size_bytes FROM attachments WHERE expense_id IS NOT NULL ORDER BY id"),
    db.prepare(
      `SELECT p.id, p.method, p.reference, p.note, COALESCE(u.name, p.recorded_by) AS recorded_by
         FROM payments p LEFT JOIN users u ON u.email = p.recorded_by`,
    ),
  ]);
  type R = Record<string, unknown>;
  const rows = (r: D1Result | undefined) => (r?.results ?? []) as R[];
  const str = (v: unknown) => (v === null || v === undefined ? null : String(v));

  const byExpense = new Map<number, { id: number; originalName: string | null; mime: string; sizeBytes: number }[]>();
  for (const a of rows(attachments)) {
    const list = byExpense.get(Number(a.expense_id)) ?? [];
    list.push({ id: Number(a.id), originalName: str(a.original_name), mime: String(a.mime), sizeBytes: Number(a.size_bytes) });
    byExpense.set(Number(a.expense_id), list);
  }
  return {
    tenantNames: new Map(rows(apts).map((r) => [Number(r.id), String(r.tenant_name)])),
    expenses: new Map(
      rows(expenses).map((r) => [
        Number(r.id),
        { payeeId: Number(r.payee_id), payeeName: String(r.payee_name), internalNote: str(r.internal_note), method: str(r.method), recordedBy: String(r.recorded_by), recordedByEmail: String(r.recorded_by_email), createdAt: String(r.created_at), recurringId: r.recurring_expense_id === null ? null : Number(r.recurring_expense_id) },
      ]),
    ),
    attachments: byExpense,
    payments: new Map(
      rows(payments).map((r) => [
        Number(r.id),
        { method: String(r.method), reference: str(r.reference), note: str(r.note), recordedBy: String(r.recorded_by) },
      ]),
    ),
  };
}

export interface EmployeeView {
  id: number;
  name: string;
  startDate: IsoDate;
  salaries: { weeklyCents: Cents; effectiveFrom: IsoDate }[];
  paidThisYear: { spentOn: IsoDate; description: string; amountCents: Cents }[];
}

export async function loadEmployees(db: D1Database, year: number): Promise<EmployeeView[]> {
  const [employees, salaries, paid] = await db.batch([
    db.prepare("SELECT id, name, start_date FROM employees WHERE active = 1 ORDER BY name"),
    db.prepare("SELECT employee_id, weekly_cents, effective_from FROM employee_salaries ORDER BY effective_from"),
    db
      .prepare(
        `SELECT employee_id, spent_on, public_description, amount_cents FROM expenses
          WHERE employee_id IS NOT NULL AND voided_at IS NULL AND spent_on >= ? AND spent_on <= ?
          ORDER BY spent_on`,
      )
      .bind(`${year}-01-01`, `${year}-12-31`),
  ]);
  type R = Record<string, unknown>;
  const rows = (r: D1Result | undefined) => (r?.results ?? []) as R[];
  return rows(employees).map((e) => ({
    id: Number(e.id),
    name: String(e.name),
    startDate: String(e.start_date),
    salaries: rows(salaries)
      .filter((s) => Number(s.employee_id) === Number(e.id))
      .map((s) => ({ weeklyCents: Number(s.weekly_cents), effectiveFrom: String(s.effective_from) })),
    paidThisYear: rows(paid)
      .filter((p) => Number(p.employee_id) === Number(e.id))
      .map((p) => ({ spentOn: String(p.spent_on), description: String(p.public_description), amountCents: Number(p.amount_cents) })),
  }));
}
