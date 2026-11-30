import { FILE_TYPES, FormError, type ExpenseInput, type PaymentInput } from "../domain/forms";
import { canChangeRecord, LOCKED_RECORD } from "../domain/roles";
import { nextDue, type RecurrenceUnit } from "../domain/recurring";
import { audit } from "./admin";
import type { Viewer } from "./session";

export interface FormOptions {
  apartments: { id: number; label: string; tenantName: string | null }[];
  categories: { id: number; name: string }[];
  /** Most paid first. */
  payees: {
    id: number;
    name: string;
    publicLabel: string;
    employeeId: number | null;
    /** Categories they've been paid under (expenses and recurring bills), to suggest them first. */
    categoryIds: number[];
    /** The public description of their latest expense, to prefill it. */
    lastDescription: string | null;
  }[];
  earliest: string;
}

export async function loadFormOptions(db: D1Database): Promise<FormOptions> {
  const [apts, cats, payees, settings, used] = await db.batch([
    db.prepare("SELECT id, label, tenant_name FROM apartments WHERE active = 1 ORDER BY number"),
    db.prepare("SELECT id, name FROM expense_categories ORDER BY sort, name"),
    db.prepare(
      `SELECT p.id, p.name, p.public_label,
              (SELECT e.id FROM employees e WHERE e.payee_id = p.id AND e.active = 1 LIMIT 1) AS employee_id,
              (SELECT x.public_description FROM expenses x WHERE x.payee_id = p.id AND x.voided_at IS NULL
                ORDER BY x.spent_on DESC, x.id DESC LIMIT 1) AS last_description
         FROM payees p
        ORDER BY (SELECT count(*) FROM expenses x WHERE x.payee_id = p.id) DESC, p.name`,
    ),
    db.prepare("SELECT opening_date FROM settings WHERE id = 1"),
    db.prepare(
      `SELECT payee_id, category_id FROM expenses WHERE voided_at IS NULL
       UNION SELECT payee_id, category_id FROM recurring_expenses`,
    ),
  ]);
  type R = Record<string, unknown>;
  const rows = (r: D1Result | undefined) => (r?.results ?? []) as R[];
  const categoriesOf = new Map<number, number[]>();
  for (const u of rows(used)) {
    const id = Number(u.payee_id);
    categoriesOf.set(id, [...(categoriesOf.get(id) ?? []), Number(u.category_id)]);
  }
  return {
    apartments: rows(apts).map((a) => ({ id: Number(a.id), label: String(a.label), tenantName: a.tenant_name === null ? null : String(a.tenant_name) })),
    categories: rows(cats).map((c) => ({ id: Number(c.id), name: String(c.name) })),
    payees: rows(payees).map((p) => ({
      id: Number(p.id),
      name: String(p.name),
      publicLabel: String(p.public_label),
      employeeId: p.employee_id === null ? null : Number(p.employee_id),
      categoryIds: categoriesOf.get(Number(p.id)) ?? [],
      lastDescription: p.last_description === null || p.last_description === undefined ? null : String(p.last_description),
    })),
    earliest: String(rows(settings)[0]?.opening_date ?? "2000-01-01"),
  };
}

export async function recordPayment(db: D1Database, by: Viewer, p: PaymentInput): Promise<number> {
  const row = await db
    .prepare(
      `INSERT INTO payments (apartment_id, paid_on, amount_cents, method, reference, note, recorded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    )
    .bind(p.apartmentId, p.paidOn, p.amountCents, p.method, p.reference, p.note, by.email)
    .first<{ id: number }>();
  const id = Number(row!.id);
  await audit(db, by.email, "create", "payments", String(id), null, p).run();
  return id;
}

/** Creates the payee if new, then the expense. Returns the expense id. */
export async function recordExpense(db: D1Database, by: Viewer, e: ExpenseInput, options: FormOptions): Promise<number> {
  let payeeId: number;
  if ("id" in e.payee) {
    payeeId = e.payee.id;
  } else {
    const created = await db
      .prepare("INSERT INTO payees (name, public_label) VALUES (?, ?) RETURNING id")
      .bind(e.payee.name, e.payee.publicLabel)
      .first<{ id: number }>();
    payeeId = Number(created!.id);
    await audit(db, by.email, "create", "payees", String(payeeId), null, e.payee).run();
  }
  const employeeId = options.payees.find((p) => p.id === payeeId)?.employeeId ?? null;
  const row = await db
    .prepare(
      `INSERT INTO expenses (spent_on, category_id, payee_id, employee_id, amount_cents, public_description, internal_note, recorded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    )
    .bind(e.spentOn, e.categoryId, payeeId, employeeId, e.amountCents, e.publicDescription, e.internalNote, by.email)
    .first<{ id: number }>();
  const id = Number(row!.id);
  await audit(db, by.email, "create", "expenses", String(id), null, { ...e, payeeId }).run();
  return id;
}

/** Stores receipts in the private bucket and links them to the expense. */
export async function addAttachments(db: D1Database, bucket: R2Bucket, by: Viewer, expenseId: number, files: File[]): Promise<void> {
  const rows: { key: string; mime: string; size: number; name: string }[] = [];
  for (const f of files) {
    const key = `comprobantes/${expenseId}/${crypto.randomUUID()}.${FILE_TYPES[f.type] ?? "bin"}`;
    await bucket.put(key, await f.arrayBuffer(), { httpMetadata: { contentType: f.type } });
    rows.push({ key, mime: f.type, size: f.size, name: (f.name || "comprobante").slice(0, 120) });
  }
  if (rows.length === 0) return;
  await db.batch(
    rows.flatMap((r) => [
      db
        .prepare("INSERT INTO attachments (expense_id, r2_key, mime, size_bytes, original_name, uploaded_by) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(expenseId, r.key, r.mime, r.size, r.name, by.email),
      audit(db, by.email, "create", "attachments", r.key, null, { expenseId, name: r.name, size: r.size }),
    ]),
  );
}

/** Nothing is deleted: a mistaken record is voided with a reason, and stays in the history. */
export async function voidRecord(db: D1Database, by: Viewer, table: "payments" | "expenses", id: number, reason: string): Promise<boolean> {
  const before = await db.prepare(`SELECT * FROM ${table} WHERE id = ? AND voided_at IS NULL`).bind(id).first();
  if (!before) return false;
  if (!canChangeRecord(by, { recordedBy: String(before.recorded_by), createdAt: String(before.created_at) })) throw new FormError(LOCKED_RECORD);
  const at = new Date().toISOString();
  const statements = [
    db.prepare(`UPDATE ${table} SET voided_at = ?, void_reason = ? WHERE id = ? AND voided_at IS NULL`).bind(at, reason, id),
    audit(db, by.email, "void", table, String(id), before, { voidedAt: at, voidReason: reason }),
  ];
  // A voided recurring payment is pending again, if it was the latest one.
  if (table === "expenses" && before.recurring_expense_id !== null) {
    const bill = await db.prepare("SELECT * FROM recurring_expenses WHERE id = ?").bind(before.recurring_expense_id).first<Record<string, unknown>>();
    const dueOn = String(before.due_on);
    if (bill && String(bill.next_due_on) === nextDue(dueOn, { every: Number(bill.every), unit: bill.unit as RecurrenceUnit, startsOn: String(bill.starts_on) })) {
      statements.push(db.prepare("UPDATE recurring_expenses SET next_due_on = ? WHERE id = ?").bind(dueOn, Number(bill.id)));
    }
  }
  await db.batch(statements);
  return true;
}

export interface RecentRecord {
  kind: "pago" | "gasto";
  id: number;
  date: string;
  title: string;
  amountCents: number;
  recordedBy: string;
}

export async function loadRecent(db: D1Database, limit = 8): Promise<RecentRecord[]> {
  const { results } = await db
    .prepare(
      `SELECT r.*, COALESCE(u.name, r.recorded_by) AS recorder_name FROM (
         SELECT 'pago' AS kind, p.id, p.paid_on AS date, a.label AS title, p.amount_cents, p.recorded_by, p.created_at
           FROM payments p JOIN apartments a ON a.id = p.apartment_id WHERE p.voided_at IS NULL AND p.recorded_by <> 'import'
         UNION ALL
         SELECT 'gasto', e.id, e.spent_on, py.name || ' – ' || e.public_description, e.amount_cents, e.recorded_by, e.created_at
           FROM expenses e JOIN payees py ON py.id = e.payee_id WHERE e.voided_at IS NULL AND e.recorded_by <> 'import'
       ) r LEFT JOIN users u ON u.email = r.recorded_by
       ORDER BY r.created_at DESC LIMIT ?`,
    )
    .bind(limit)
    .all<Record<string, unknown>>();
  return results.map((r) => ({
    kind: r.kind === "pago" ? "pago" : "gasto",
    id: Number(r.id),
    date: String(r.date),
    title: String(r.title),
    amountCents: Number(r.amount_cents),
    /** The person's name; their email only if they're no longer a user. */
    recordedBy: String(r.recorder_name),
  }));
}
