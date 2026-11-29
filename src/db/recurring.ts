import { FormError, type OccurrenceInput, type RecurringInput } from "../domain/forms";
import { nextDue, salaryOn, type RecurringBill } from "../domain/recurring";
import type { IsoDate } from "../domain/dates";
import { audit } from "./admin";
import type { Viewer } from "./session";

type R = Record<string, unknown>;
const rows = (r: D1Result | undefined) => (r?.results ?? []) as R[];

export interface RecurringState {
  bills: RecurringBill[];
  /** Weekly salary history per employee id. */
  salaries: Map<number, { weeklyCents: number; effectiveFrom: IsoDate }[]>;
}

export async function loadRecurring(db: D1Database): Promise<RecurringState> {
  const [bills, salaries] = await db.batch([
    db.prepare(
      `SELECT r.*, p.name AS payee_name, p.public_label,
              (SELECT e.method FROM expenses e
                WHERE e.recurring_expense_id = r.id AND e.voided_at IS NULL AND e.method IS NOT NULL
                ORDER BY e.due_on DESC LIMIT 1) AS last_method
         FROM recurring_expenses r JOIN payees p ON p.id = r.payee_id
        ORDER BY r.active DESC, r.next_due_on`,
    ),
    db.prepare("SELECT employee_id, weekly_cents, effective_from FROM employee_salaries ORDER BY effective_from"),
  ]);
  const byEmployee = new Map<number, { weeklyCents: number; effectiveFrom: IsoDate }[]>();
  for (const s of rows(salaries)) {
    const id = Number(s.employee_id);
    byEmployee.set(id, [...(byEmployee.get(id) ?? []), { weeklyCents: Number(s.weekly_cents), effectiveFrom: String(s.effective_from) }]);
  }
  return {
    salaries: byEmployee,
    bills: rows(bills).map((r) => ({
      id: Number(r.id),
      title: String(r.title),
      publicDescription: String(r.public_description),
      payeeId: Number(r.payee_id),
      payeeName: String(r.payee_name),
      publicLabel: String(r.public_label),
      categoryId: Number(r.category_id),
      employeeId: r.employee_id === null ? null : Number(r.employee_id),
      amountCents: r.amount_cents === null ? null : Number(r.amount_cents),
      every: Number(r.every),
      unit: r.unit as RecurringBill["unit"],
      startsOn: String(r.starts_on),
      nextDueOn: String(r.next_due_on),
      remindDaysBefore: Number(r.remind_days_before),
      active: Number(r.active) === 1,
      lastMethod: r.last_method === "cash" || r.last_method === "transfer" ? r.last_method : null,
    })),
  };
}

/** The weekly salary that applies to a bill's next occurrence, if it pays an employee. */
export const weeklySalaryFor = (state: RecurringState, bill: RecurringBill) =>
  bill.employeeId === null ? null : salaryOn(state.salaries.get(bill.employeeId) ?? [], bill.nextDueOn);

const isUniqueViolation = (e: unknown) => /UNIQUE constraint failed/i.test(String((e as Error)?.message ?? e));

/**
 * Records the occurrence as an expense and moves the bill to its next due
 * date, in one transaction. The unique index on (bill, due date) turns a
 * double tap into a friendly error instead of a second payment.
 */
export async function payOccurrence(db: D1Database, by: Viewer, bill: RecurringBill, o: OccurrenceInput): Promise<number> {
  const next = nextDue(o.dueOn, bill);
  try {
    const [inserted] = await db.batch([
      db
        .prepare(
          `INSERT INTO expenses (spent_on, category_id, payee_id, employee_id, recurring_expense_id, due_on, amount_cents, method, public_description, recorded_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
        )
        .bind(o.spentOn, bill.categoryId, bill.payeeId, bill.employeeId, bill.id, o.dueOn, o.amountCents, o.method, bill.publicDescription, by.email),
      db.prepare("UPDATE recurring_expenses SET next_due_on = ? WHERE id = ? AND next_due_on = ?").bind(next, bill.id, o.dueOn),
      audit(db, by.email, "pay", "recurring_expenses", String(bill.id), { nextDueOn: o.dueOn }, { ...o, nextDueOn: next }),
    ]);
    const id = Number((inserted?.results?.[0] as R | undefined)?.id);
    await audit(db, by.email, "create", "expenses", String(id), null, { recurringExpenseId: bill.id, ...o }).run();
    return id;
  } catch (e) {
    if (isUniqueViolation(e)) throw new FormError("Ese pago ya se había registrado.");
    throw e;
  }
}

/** "No aplica": nothing is paid this time; the reason is public. */
export async function skipOccurrence(db: D1Database, by: Viewer, bill: RecurringBill, dueOn: IsoDate, reason: string): Promise<void> {
  const next = nextDue(dueOn, bill);
  try {
    await db.batch([
      db
        .prepare("INSERT INTO recurring_skips (recurring_expense_id, due_on, reason, recorded_by) VALUES (?, ?, ?, ?)")
        .bind(bill.id, dueOn, reason, by.email),
      db.prepare("UPDATE recurring_expenses SET next_due_on = ? WHERE id = ? AND next_due_on = ?").bind(next, bill.id, dueOn),
      audit(db, by.email, "skip", "recurring_expenses", String(bill.id), { nextDueOn: dueOn }, { dueOn, reason, nextDueOn: next }),
    ]);
  } catch (e) {
    if (isUniqueViolation(e)) throw new FormError("Ese pago ya se había marcado como “No aplica”.");
    throw e;
  }
}

/**
 * Creates a bill (id null) or updates one. Changing the next due date also
 * moves the anchor, so a monthly bill keeps the new day of the month.
 */
export async function saveRecurring(db: D1Database, by: Viewer, id: number | null, r: RecurringInput): Promise<number> {
  const employee = await db.prepare("SELECT id FROM employees WHERE payee_id = ? AND active = 1 LIMIT 1").bind(r.payeeId).first<{ id: number }>();
  const employeeId = employee ? Number(employee.id) : null;
  if (id === null) {
    const row = await db
      .prepare(
        `INSERT INTO recurring_expenses (title, category_id, payee_id, employee_id, public_description, amount_cents, every, unit, starts_on, next_due_on, remind_days_before, active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      )
      .bind(r.title, r.categoryId, r.payeeId, employeeId, r.publicDescription, r.amountCents, r.every, r.unit, r.nextDueOn, r.nextDueOn, r.remindDaysBefore, r.active ? 1 : 0)
      .first<{ id: number }>();
    const newId = Number(row!.id);
    await audit(db, by.email, "create", "recurring_expenses", String(newId), null, r).run();
    return newId;
  }
  const before = await db.prepare("SELECT * FROM recurring_expenses WHERE id = ?").bind(id).first<R>();
  if (!before) throw new FormError("Ese pago recurrente no existe.");
  const startsOn = before.next_due_on === r.nextDueOn ? String(before.starts_on) : r.nextDueOn;
  await db.batch([
    db
      .prepare(
        `UPDATE recurring_expenses SET title = ?, category_id = ?, payee_id = ?, employee_id = ?, public_description = ?, amount_cents = ?,
                every = ?, unit = ?, starts_on = ?, next_due_on = ?, remind_days_before = ?, active = ? WHERE id = ?`,
      )
      .bind(r.title, r.categoryId, r.payeeId, employeeId, r.publicDescription, r.amountCents, r.every, r.unit, startsOn, r.nextDueOn, r.remindDaysBefore, r.active ? 1 : 0, id),
    audit(db, by.email, "update", "recurring_expenses", String(id), before, r),
  ]);
  return id;
}
