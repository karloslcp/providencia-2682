import type { Period } from "./dates";
import type { Cents } from "./money";

export interface BuildingFee {
  amountCents: Cents;
  effectiveFrom: Period;
}

/** amountCents null ends the exception: the apartment goes back to the standard fee. */
export interface FeeOverride {
  apartmentId: number;
  amountCents: Cents | null;
  effectiveFrom: Period;
}

function latest<T extends { effectiveFrom: Period }>(rows: readonly T[], period: Period): T | undefined {
  let best: T | undefined;
  for (const r of rows) {
    if (r.effectiveFrom <= period && (!best || r.effectiveFrom > best.effectiveFrom)) best = r;
  }
  return best;
}

export function standardFeeFor(period: Period, buildingFees: readonly BuildingFee[]): Cents | null {
  return latest(buildingFees, period)?.amountCents ?? null;
}

/** The exception in effect for an apartment in a period, or null if it pays the standard fee. */
export function exceptionFor(apartmentId: number, period: Period, overrides: readonly FeeOverride[]): Cents | null {
  return latest(overrides.filter((o) => o.apartmentId === apartmentId), period)?.amountCents ?? null;
}

/** What an apartment owes for a month: its exception if one is in effect, otherwise the standard fee. */
export function feeFor(
  apartmentId: number,
  period: Period,
  buildingFees: readonly BuildingFee[],
  overrides: readonly FeeOverride[],
): Cents | null {
  return exceptionFor(apartmentId, period, overrides) ?? standardFeeFor(period, buildingFees);
}

export type FeeChange =
  /** New standard fee; apartments with an exception keep paying their own amount. */
  | { kind: "standard-keep-exceptions"; amountCents: Cents; from: Period }
  /** New standard fee for everyone; every exception in effect at `from` ends. */
  | { kind: "standard-all"; amountCents: Cents; from: Period }
  /** New fee for one apartment. Setting it to the standard fee ends its exception. */
  | { kind: "apartment"; apartmentId: number; amountCents: Cents; from: Period };

export interface FeeChangePlan {
  buildingFees: BuildingFee[];
  overrides: FeeOverride[];
}

/**
 * Turns a fee change into the rows to write. Nothing is updated in place, so
 * the history of fees is kept; charges already created don't change.
 */
export function planFeeChange(
  change: FeeChange,
  state: { buildingFees: readonly BuildingFee[]; overrides: readonly FeeOverride[]; apartmentIds: readonly number[] },
): FeeChangePlan {
  if (!Number.isInteger(change.amountCents) || change.amountCents < 0) {
    throw new Error("The fee must be a whole number of centavos, zero or more");
  }
  switch (change.kind) {
    case "standard-keep-exceptions":
      return { buildingFees: [{ amountCents: change.amountCents, effectiveFrom: change.from }], overrides: [] };

    case "standard-all":
      return {
        buildingFees: [{ amountCents: change.amountCents, effectiveFrom: change.from }],
        overrides: state.apartmentIds
          .filter((id) => exceptionFor(id, change.from, state.overrides) !== null)
          .map((apartmentId) => ({ apartmentId, amountCents: null, effectiveFrom: change.from })),
      };

    case "apartment": {
      const standard = standardFeeFor(change.from, state.buildingFees);
      const current = exceptionFor(change.apartmentId, change.from, state.overrides);
      if (change.amountCents === standard) {
        // Back to the standard fee: end the exception, if there is one.
        return {
          buildingFees: [],
          overrides: current === null ? [] : [{ apartmentId: change.apartmentId, amountCents: null, effectiveFrom: change.from }],
        };
      }
      return {
        buildingFees: [],
        overrides: [{ apartmentId: change.apartmentId, amountCents: change.amountCents, effectiveFrom: change.from }],
      };
    }
  }
}

/** The fee rows as they'll be once a plan is written (a row for the same month replaces the old one). */
export function applyPlan(
  state: { buildingFees: readonly BuildingFee[]; overrides: readonly FeeOverride[] },
  plan: FeeChangePlan,
): { buildingFees: BuildingFee[]; overrides: FeeOverride[] } {
  return {
    buildingFees: [
      ...state.buildingFees.filter((f) => !plan.buildingFees.some((p) => p.effectiveFrom === f.effectiveFrom)),
      ...plan.buildingFees,
    ],
    overrides: [
      ...state.overrides.filter(
        (o) => !plan.overrides.some((p) => p.apartmentId === o.apartmentId && p.effectiveFrom === o.effectiveFrom),
      ),
      ...plan.overrides,
    ],
  };
}
