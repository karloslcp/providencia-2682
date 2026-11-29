import { applyPlan, feeFor, planFeeChange, type BuildingFee, type FeeChange, type FeeChangePlan, type FeeOverride } from "../domain/fees";
import type { Period } from "../domain/dates";
import { audit } from "./admin";
import type { Viewer } from "./session";

type R = Record<string, unknown>;
const rows = (r: D1Result | undefined) => (r?.results ?? []) as R[];

export interface FeeState {
  buildingFees: (BuildingFee & { createdBy: string | null; createdAt: string })[];
  overrides: (FeeOverride & { createdBy: string | null; createdAt: string })[];
  apartments: { id: number; number: number; label: string }[];
}

export async function loadFees(db: D1Database): Promise<FeeState> {
  const [fees, overrides, apartments] = await db.batch([
    db.prepare("SELECT amount_cents, effective_from, created_by, created_at FROM building_fees ORDER BY effective_from"),
    db.prepare("SELECT apartment_id, amount_cents, effective_from, created_by, created_at FROM fee_overrides ORDER BY effective_from"),
    db.prepare("SELECT id, number, label FROM apartments WHERE active = 1 ORDER BY number"),
  ]);
  const by = (r: R) => ({ createdBy: r.created_by === null ? null : String(r.created_by), createdAt: String(r.created_at) });
  return {
    buildingFees: rows(fees).map((r) => ({ amountCents: Number(r.amount_cents), effectiveFrom: String(r.effective_from), ...by(r) })),
    overrides: rows(overrides).map((r) => ({
      apartmentId: Number(r.apartment_id),
      amountCents: r.amount_cents === null ? null : Number(r.amount_cents),
      effectiveFrom: String(r.effective_from),
      ...by(r),
    })),
    apartments: rows(apartments).map((r) => ({ id: Number(r.id), number: Number(r.number), label: String(r.label) })),
  };
}

export interface FeePreviewRow {
  apartmentId: number;
  label: string;
  beforeCents: number | null;
  afterCents: number | null;
}

/** What each apartment pays in the change's first month, before and after it. */
export function previewFeeChange(state: FeeState, change: FeeChange): { plan: FeeChangePlan; rows: FeePreviewRow[] } {
  const plan = planFeeChange(change, { ...state, apartmentIds: state.apartments.map((a) => a.id) });
  const after = applyPlan(state, plan);
  return {
    plan,
    rows: state.apartments.map((a) => ({
      apartmentId: a.id,
      label: a.label,
      beforeCents: feeFor(a.id, change.from, state.buildingFees, state.overrides),
      afterCents: feeFor(a.id, change.from, after.buildingFees, after.overrides),
    })),
  };
}

/**
 * Writes the change. A change for the current month also replaces this
 * month's charges that were already created at the old amount (the old ones
 * are voided, not edited, so the history shows what happened). Payments
 * are re-applied on the next read, so balances update by themselves.
 */
export async function applyFeeChange(db: D1Database, by: Viewer, change: FeeChange, currentPeriod: Period): Promise<number> {
  const state = await loadFees(db);
  const { plan, rows: preview } = previewFeeChange(state, change);
  const statements: D1PreparedStatement[] = [];
  for (const f of plan.buildingFees) {
    statements.push(
      db
        .prepare(
          `INSERT INTO building_fees (amount_cents, effective_from, created_by) VALUES (?, ?, ?)
           ON CONFLICT (effective_from) DO UPDATE SET amount_cents = excluded.amount_cents, created_by = excluded.created_by`,
        )
        .bind(f.amountCents, f.effectiveFrom, by.email),
    );
  }
  for (const o of plan.overrides) {
    statements.push(
      db
        .prepare(
          `INSERT INTO fee_overrides (apartment_id, amount_cents, effective_from, created_by) VALUES (?, ?, ?, ?)
           ON CONFLICT (apartment_id, effective_from) DO UPDATE SET amount_cents = excluded.amount_cents, created_by = excluded.created_by`,
        )
        .bind(o.apartmentId, o.amountCents, o.effectiveFrom, by.email),
    );
  }

  let replaced = 0;
  if (change.from === currentPeriod) {
    const { results } = await db
      .prepare("SELECT id, apartment_id, amount_cents FROM charges WHERE period = ? AND kind = 'monthly' AND voided_at IS NULL")
      .bind(currentPeriod)
      .all<R>();
    const at = new Date().toISOString();
    for (const ch of results) {
      const after = preview.find((p) => p.apartmentId === Number(ch.apartment_id))?.afterCents ?? null;
      if (after === Number(ch.amount_cents)) continue;
      replaced++;
      statements.push(
        db.prepare("UPDATE charges SET voided_at = ?, void_reason = 'Cambio de cuota' WHERE id = ?").bind(at, Number(ch.id)),
      );
      if (after && after > 0) {
        statements.push(
          db
            .prepare("INSERT INTO charges (apartment_id, period, kind, amount_cents) VALUES (?, ?, 'monthly', ?)")
            .bind(Number(ch.apartment_id), currentPeriod, after),
        );
      }
    }
  }
  if (statements.length === 0) return 0;
  statements.push(audit(db, by.email, "change", "fees", change.from, null, { change, plan, replacedCharges: replaced }));
  await db.batch(statements);
  return replaced;
}
