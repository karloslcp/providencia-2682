import type { Period } from "./dates";
import { feeFor, type BuildingFee, type FeeOverride } from "./fees";
import type { Cents } from "./money";

export interface NewMonthlyCharge {
  apartmentId: number;
  period: Period;
  amountCents: Cents;
}

/**
 * The monthly charges the cron should create for `period`: one per active
 * apartment that doesn't already have one, at the fee in effect that month.
 * Apartments with no fee (none defined yet) or a fee of 0 are skipped.
 * The unique index on charges makes a second run harmless anyway.
 */
export function monthlyChargesToCreate(
  period: Period,
  activeApartmentIds: readonly number[],
  existingMonthly: ReadonlySet<number>,
  buildingFees: readonly BuildingFee[],
  overrides: readonly FeeOverride[],
): NewMonthlyCharge[] {
  const out: NewMonthlyCharge[] = [];
  for (const apartmentId of activeApartmentIds) {
    if (existingMonthly.has(apartmentId)) continue;
    const amountCents = feeFor(apartmentId, period, buildingFees, overrides);
    if (amountCents && amountCents > 0) out.push({ apartmentId, period, amountCents });
  }
  return out;
}
