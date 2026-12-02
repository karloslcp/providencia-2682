import { FormError, type PayeeInput } from "../domain/forms";
import type { IsoDate } from "../domain/dates";
import { audit } from "./admin";
import type { Viewer } from "./session";

type R = Record<string, unknown>;
const str = (v: unknown) => (v === null || v === undefined ? null : String(v));

export interface Payee {
  id: number;
  name: string;
  publicLabel: string;
  phone: string | null;
  whatsapp: boolean;
  email: string | null;
  /** What they do, one item per line. */
  services: string | null;
  featured: boolean;
}

export interface DirectoryEntry extends Payee {
  /** Categories they've been paid under, most used first. */
  categories: string[];
  jobs: number;
  lastJobOn: IsoDate | null;
}

const payee = (r: R): Payee => ({
  id: Number(r.id),
  name: String(r.name),
  publicLabel: String(r.public_label),
  phone: str(r.phone),
  whatsapp: Number(r.whatsapp) === 1,
  email: str(r.email),
  services: str(r.services),
  featured: Number(r.featured) === 1,
});

/** Everyone the building has paid or may pay, A to Z. */
export async function loadDirectory(db: D1Database): Promise<DirectoryEntry[]> {
  const [people, cats] = await db.batch([
    db.prepare(
      `SELECT p.*, COUNT(e.id) AS jobs, MAX(e.spent_on) AS last_job_on
         FROM payees p LEFT JOIN expenses e ON e.payee_id = p.id AND e.voided_at IS NULL
        GROUP BY p.id ORDER BY p.name COLLATE NOCASE`,
    ),
    db.prepare(
      `SELECT e.payee_id, c.name, COUNT(*) AS n FROM expenses e JOIN expense_categories c ON c.id = e.category_id
        WHERE e.voided_at IS NULL GROUP BY e.payee_id, c.id ORDER BY n DESC`,
    ),
  ]);
  const byPayee = new Map<number, string[]>();
  for (const r of (cats?.results ?? []) as R[]) {
    const id = Number(r.payee_id);
    byPayee.set(id, [...(byPayee.get(id) ?? []), String(r.name)]);
  }
  return ((people?.results ?? []) as R[]).map((r) => ({
    ...payee(r),
    categories: byPayee.get(Number(r.id)) ?? [],
    jobs: Number(r.jobs),
    lastJobOn: str(r.last_job_on),
  }));
}

export interface PayeeJob {
  id: number;
  spentOn: IsoDate;
  category: string;
  description: string;
  amountCents: number;
  voided: boolean;
  hasReceipt: boolean;
}

export interface PayeeProfile {
  payee: Payee;
  categories: string[];
  /** Newest first; voided ones included, struck through. */
  jobs: PayeeJob[];
  totalCents: number;
  firstJobOn: IsoDate | null;
  /** Set when they're on the Personal page (weekly pay and benefits). */
  employeeId: number | null;
  /** Recurring bills paid to them, e.g. "Pago semanal". */
  recurring: { id: number; title: string; active: boolean }[];
}

export async function loadPayeeProfile(db: D1Database, id: number): Promise<PayeeProfile | null> {
  const [p, jobs, employee, recurring] = await db.batch([
    db.prepare("SELECT * FROM payees WHERE id = ?").bind(id),
    db
      .prepare(
        `SELECT e.id, e.spent_on, c.name AS category, e.public_description, e.amount_cents, e.voided_at,
                EXISTS (SELECT 1 FROM attachments a WHERE a.expense_id = e.id) AS has_receipt
           FROM expenses e JOIN expense_categories c ON c.id = e.category_id
          WHERE e.payee_id = ? ORDER BY e.spent_on DESC, e.id DESC`,
      )
      .bind(id),
    db.prepare("SELECT id FROM employees WHERE payee_id = ? AND active = 1 LIMIT 1").bind(id),
    db.prepare("SELECT id, title, active FROM recurring_expenses WHERE payee_id = ? ORDER BY active DESC, title").bind(id),
  ]);
  const row = (p?.results?.[0] ?? null) as R | null;
  if (!row) return null;
  const list = ((jobs?.results ?? []) as R[]).map((j) => ({
    id: Number(j.id),
    spentOn: String(j.spent_on),
    category: String(j.category),
    description: String(j.public_description),
    amountCents: Number(j.amount_cents),
    voided: j.voided_at !== null,
    hasReceipt: Boolean(j.has_receipt),
  }));
  const live = list.filter((j) => !j.voided);
  const counts = new Map<string, number>();
  for (const j of live) counts.set(j.category, (counts.get(j.category) ?? 0) + 1);
  const emp = (employee?.results?.[0] ?? null) as R | null;
  return {
    payee: payee(row),
    categories: [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c),
    jobs: list,
    totalCents: live.reduce((s, j) => s + j.amountCents, 0),
    firstJobOn: live.length ? live[live.length - 1]!.spentOn : null,
    employeeId: emp ? Number(emp.id) : null,
    recurring: ((recurring?.results ?? []) as R[]).map((r) => ({ id: Number(r.id), title: String(r.title), active: Number(r.active) === 1 })),
  };
}

/** Creates a payee (id null) or updates one. Returns the id. */
export async function savePayee(db: D1Database, by: Viewer, id: number | null, p: PayeeInput): Promise<number> {
  const values = [p.name, p.publicLabel, p.phone, p.whatsapp ? 1 : 0, p.email, p.services, p.featured ? 1 : 0];
  if (id === null) {
    const row = await db
      .prepare("INSERT INTO payees (name, public_label, phone, whatsapp, email, services, featured) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id")
      .bind(...values)
      .first<{ id: number }>();
    const newId = Number(row!.id);
    await audit(db, by.email, "create", "payees", String(newId), null, p).run();
    return newId;
  }
  const before = await db.prepare("SELECT * FROM payees WHERE id = ?").bind(id).first<R>();
  if (!before) throw new FormError("Esa persona o negocio no existe.");
  await db.batch([
    db.prepare("UPDATE payees SET name = ?, public_label = ?, phone = ?, whatsapp = ?, email = ?, services = ?, featured = ? WHERE id = ?").bind(...values, id),
    audit(db, by.email, "update", "payees", String(id), before, p),
  ]);
  return id;
}
