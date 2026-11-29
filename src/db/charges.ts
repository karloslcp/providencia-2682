import { monthlyChargesToCreate, type NewMonthlyCharge } from "../domain/charges";
import type { Period } from "../domain/dates";

/**
 * Creates the period's monthly charges that don't exist yet, at each
 * apartment's fee for that month. Safe to run any number of times: it
 * skips apartments that already have the charge, and the unique index on
 * charges turns a race into a no-op. Returns what it created.
 */
export async function createMonthlyCharges(db: D1Database, period: Period): Promise<NewMonthlyCharge[]> {
  const [apartments, existing, fees, overrides] = await db.batch([
    db.prepare("SELECT id FROM apartments WHERE active = 1"),
    db.prepare("SELECT apartment_id FROM charges WHERE period = ? AND kind = 'monthly' AND voided_at IS NULL").bind(period),
    db.prepare("SELECT amount_cents, effective_from FROM building_fees"),
    db.prepare("SELECT apartment_id, amount_cents, effective_from FROM fee_overrides"),
  ]);
  type R = Record<string, unknown>;
  const rows = (r: D1Result | undefined) => (r?.results ?? []) as R[];

  const toCreate = monthlyChargesToCreate(
    period,
    rows(apartments).map((r) => Number(r.id)),
    new Set(rows(existing).map((r) => Number(r.apartment_id))),
    rows(fees).map((r) => ({ amountCents: Number(r.amount_cents), effectiveFrom: String(r.effective_from) })),
    rows(overrides).map((r) => ({
      apartmentId: Number(r.apartment_id),
      amountCents: r.amount_cents === null ? null : Number(r.amount_cents),
      effectiveFrom: String(r.effective_from),
    })),
  );
  if (toCreate.length === 0) return [];

  await db.batch(
    toCreate.flatMap((c) => [
      db
        .prepare("INSERT OR IGNORE INTO charges (apartment_id, period, kind, amount_cents) VALUES (?, ?, 'monthly', ?)")
        .bind(c.apartmentId, c.period, c.amountCents),
      db
        .prepare(
          "INSERT INTO audit_log (user_email, action, entity, entity_id, after_json) VALUES ('sistema', 'create', 'charges', ?, ?)",
        )
        .bind(`${c.apartmentId}/${c.period}`, JSON.stringify(c)),
    ]),
  );
  return toCreate;
}
