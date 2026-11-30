import type { IsoDate, Period } from "../domain/dates";
import { todayIn } from "../domain/dates";
import type { BuildingFee, FeeChange, FeeOverride } from "../domain/fees";
import type { Charge, Payment } from "../domain/ledger";
import type { Cents } from "../domain/money";

/**
 * Everything the public pages need, and nothing else. The queries select
 * only public columns: no tenant or payee names, notes, references or file
 * keys. Masking is by construction, so a template mistake can't leak them.
 */
export interface PublicData {
  buildingName: string;
  openingBalanceCents: Cents;
  apartments: { id: number; number: number; label: string }[];
  buildingFees: BuildingFee[];
  overrides: FeeOverride[];
  charges: Charge[];
  payments: Payment[];
  expenses: PublicExpense[];
  categories: { id: number; name: string }[];
  skips: { dueOn: IsoDate; title: string; reason: string }[];
  /** Voided payments and expenses: kept visible, struck through, never counted. */
  voidedPayments: (Payment & Voided)[];
  voidedExpenses: (PublicExpense & Voided)[];
  /** Fee changes and handovers, for "Cambios del mes" (voids come from the lists above). */
  changes: ChangeEvent[];
  term: { apartmentLabel: string; startedAt: string } | null;
}

/** `on` is the building's local day; `at` the exact moment, to order changes within a day. */
export interface Voided {
  voidedOn: IsoDate;
  voidedAt: string;
  voidReason: string;
}

export type ChangeEvent =
  | { kind: "fee"; on: IsoDate; at: string; change: FeeChange; replacedCharges: number }
  | { kind: "handover"; on: IsoDate; at: string; fromLabel: string; toLabel: string; totalCents: Cents; differenceCents: Cents };

export interface PublicExpense {
  id: number;
  spentOn: IsoDate;
  categoryId: number;
  category: string;
  amountCents: Cents;
  /** "Personal de limpieza – Salario semanal": public label and public description. */
  title: string;
  hasReceipt: boolean;
}

const EXPENSES = `
  SELECT e.id, e.spent_on, e.category_id, c.name AS category, e.amount_cents, e.voided_at, e.void_reason,
         p.public_label, e.public_description,
         EXISTS (SELECT 1 FROM attachments a WHERE a.expense_id = e.id) AS has_receipt
    FROM expenses e
    JOIN payees p ON p.id = e.payee_id
    JOIN expense_categories c ON c.id = e.category_id`;

export async function loadPublicData(db: D1Database, timeZone = "America/Mexico_City"): Promise<PublicData> {
  const [settings, apartments, fees, overrides, charges, payments, expenses, categories, skips, term, voidedPayments, voidedExpenses, feeChanges, handovers] =
    await db.batch([
      db.prepare("SELECT name, opening_balance_cents FROM settings WHERE id = 1"),
      db.prepare("SELECT id, number, label FROM apartments WHERE active = 1 ORDER BY number"),
      db.prepare("SELECT amount_cents, effective_from FROM building_fees"),
      db.prepare("SELECT apartment_id, amount_cents, effective_from FROM fee_overrides"),
      db.prepare("SELECT id, apartment_id, period, kind, amount_cents FROM charges WHERE voided_at IS NULL"),
      db.prepare("SELECT id, apartment_id, paid_on, amount_cents FROM payments WHERE voided_at IS NULL"),
      db.prepare(`${EXPENSES} WHERE e.voided_at IS NULL ORDER BY e.spent_on DESC, e.id DESC`),
      db.prepare("SELECT id, name FROM expense_categories ORDER BY sort, name"),
      db.prepare(
        `SELECT s.due_on, p.public_label, r.public_description, s.reason
           FROM recurring_skips s
           JOIN recurring_expenses r ON r.id = s.recurring_expense_id
           JOIN payees p ON p.id = r.payee_id
          ORDER BY s.due_on DESC`,
      ),
      db.prepare(
        `SELECT a.label, t.started_at FROM admin_terms t JOIN apartments a ON a.id = t.apartment_id
          WHERE t.ended_at IS NULL LIMIT 1`,
      ),
      db.prepare("SELECT id, apartment_id, paid_on, amount_cents, voided_at, void_reason FROM payments WHERE voided_at IS NOT NULL"),
      db.prepare(`${EXPENSES} WHERE e.voided_at IS NOT NULL ORDER BY e.spent_on DESC, e.id DESC`),
      // Fee changes made in the app (the imported ones were set up, not changed).
      db.prepare("SELECT at, after_json FROM audit_log WHERE entity = 'fees' AND action = 'change' ORDER BY id"),
      db.prepare(
        `SELECT h.completed_at, fa.label AS from_label, ta.label AS to_label, h.cash_cents, h.transfer_cents, h.expected_funds_cents
           FROM handovers h
           JOIN admin_terms t ON t.id = h.from_term_id
           JOIN apartments fa ON fa.id = t.apartment_id
           JOIN apartments ta ON ta.id = h.to_apartment_id
          WHERE h.status = 'completed'`,
      ),
    ]);

  type R = Record<string, unknown>;
  const rows = (r: D1Result | undefined) => (r?.results ?? []) as R[];
  const s = rows(settings)[0];
  const t = rows(term)[0];
  const title = (label: unknown, description: unknown) =>
    description && description !== label ? `${String(label)} – ${String(description)}` : String(label);
  const expense = (r: R): PublicExpense => ({
    id: Number(r.id),
    spentOn: String(r.spent_on),
    categoryId: Number(r.category_id),
    category: String(r.category),
    amountCents: Number(r.amount_cents),
    title: title(r.public_label, r.public_description),
    hasReceipt: Boolean(r.has_receipt),
  });
  /** Timestamps are stored in UTC; the building's day is local. */
  const localDay = (iso: unknown): IsoDate => todayIn(timeZone, new Date(String(iso)));
  const voided = (r: R): Voided => ({ voidedOn: localDay(r.voided_at), voidedAt: String(r.voided_at), voidReason: String(r.void_reason ?? "") });

  return {
    buildingName: String(s?.name ?? "Providencia 2682"),
    openingBalanceCents: Number(s?.opening_balance_cents ?? 0),
    apartments: rows(apartments).map((r) => ({ id: Number(r.id), number: Number(r.number), label: String(r.label) })),
    buildingFees: rows(fees).map((r) => ({ amountCents: Number(r.amount_cents), effectiveFrom: String(r.effective_from) as Period })),
    overrides: rows(overrides).map((r) => ({
      apartmentId: Number(r.apartment_id),
      amountCents: r.amount_cents === null ? null : Number(r.amount_cents),
      effectiveFrom: String(r.effective_from) as Period,
    })),
    charges: rows(charges).map((r) => ({
      id: Number(r.id),
      apartmentId: Number(r.apartment_id),
      period: String(r.period),
      kind: r.kind === "extraordinary" ? "extraordinary" : "monthly",
      amountCents: Number(r.amount_cents),
    })),
    payments: rows(payments).map((r) => ({
      id: Number(r.id),
      apartmentId: Number(r.apartment_id),
      paidOn: String(r.paid_on),
      amountCents: Number(r.amount_cents),
    })),
    expenses: rows(expenses).map(expense),
    categories: rows(categories).map((r) => ({ id: Number(r.id), name: String(r.name) })),
    skips: rows(skips).map((r) => ({
      dueOn: String(r.due_on),
      title: title(r.public_label, r.public_description),
      reason: String(r.reason),
    })),
    voidedPayments: rows(voidedPayments).map((r) => ({
      id: Number(r.id),
      apartmentId: Number(r.apartment_id),
      paidOn: String(r.paid_on),
      amountCents: Number(r.amount_cents),
      ...voided(r),
    })),
    voidedExpenses: rows(voidedExpenses).map((r) => ({ ...expense(r), ...voided(r) })),
    changes: [
      ...rows(feeChanges).flatMap((r): ChangeEvent[] => {
        const after = JSON.parse(String(r.after_json ?? "{}")) as { change?: FeeChange; replacedCharges?: number };
        return after.change ? [{ kind: "fee", on: localDay(r.at), at: String(r.at), change: after.change, replacedCharges: Number(after.replacedCharges ?? 0) }] : [];
      }),
      ...rows(handovers).map((r): ChangeEvent => {
        const total = Number(r.cash_cents) + Number(r.transfer_cents);
        return {
          kind: "handover",
          on: localDay(r.completed_at),
          at: String(r.completed_at),
          fromLabel: String(r.from_label),
          toLabel: String(r.to_label),
          totalCents: total,
          differenceCents: total - Number(r.expected_funds_cents),
        };
      }),
    ],
    term: t ? { apartmentLabel: String(t.label), startedAt: String(t.started_at) } : null,
  };
}
