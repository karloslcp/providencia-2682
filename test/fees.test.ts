import { describe, expect, it } from "vitest";
import { feeFor, planFeeChange, type BuildingFee, type FeeOverride } from "../src/domain/fees";
import { monthlyChargesToCreate } from "../src/domain/charges";

const apartments = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
// Today: everyone pays $1,000 except Depto 1, $790.
const buildingFees: BuildingFee[] = [{ amountCents: 100_000, effectiveFrom: "2025-06" }];
const overrides: FeeOverride[] = [{ apartmentId: 1, amountCents: 79_000, effectiveFrom: "2025-06" }];

describe("feeFor", () => {
  it("uses the exception when one is in effect, the standard fee otherwise", () => {
    expect(feeFor(1, "2026-11", buildingFees, overrides)).toBe(79_000);
    expect(feeFor(2, "2026-11", buildingFees, overrides)).toBe(100_000);
  });

  it("has no fee before the first one takes effect", () => {
    expect(feeFor(2, "2025-05", buildingFees, overrides)).toBeNull();
  });

  it("goes back to the standard fee once an exception ends", () => {
    const ended = [...overrides, { apartmentId: 1, amountCents: null, effectiveFrom: "2027-01" }];
    expect(feeFor(1, "2026-12", buildingFees, ended)).toBe(79_000);
    expect(feeFor(1, "2027-01", buildingFees, ended)).toBe(100_000);
  });
});

describe("planFeeChange", () => {
  const state = { buildingFees, overrides, apartmentIds: apartments };

  function apply(plan: ReturnType<typeof planFeeChange>) {
    return { fees: [...buildingFees, ...plan.buildingFees], ovs: [...overrides, ...plan.overrides] };
  }

  it("new standard fee keeping exceptions: Depto 1 still pays $790", () => {
    const { fees, ovs } = apply(planFeeChange({ kind: "standard-keep-exceptions", amountCents: 110_000, from: "2027-01" }, state));
    expect(feeFor(1, "2027-01", fees, ovs)).toBe(79_000);
    expect(feeFor(2, "2027-01", fees, ovs)).toBe(110_000);
    expect(feeFor(2, "2026-12", fees, ovs)).toBe(100_000); // earlier months unchanged
  });

  it("new standard fee for everyone ends Depto 1's exception", () => {
    const plan = planFeeChange({ kind: "standard-all", amountCents: 110_000, from: "2027-01" }, state);
    expect(plan.overrides).toEqual([{ apartmentId: 1, amountCents: null, effectiveFrom: "2027-01" }]);
    const { fees, ovs } = apply(plan);
    for (const id of apartments) expect(feeFor(id, "2027-01", fees, ovs)).toBe(110_000);
    expect(feeFor(1, "2026-12", fees, ovs)).toBe(79_000);
  });

  it("a different fee for one apartment makes it an exception", () => {
    const { fees, ovs } = apply(planFeeChange({ kind: "apartment", apartmentId: 5, amountCents: 85_000, from: "2027-01" }, state));
    expect(feeFor(5, "2027-01", fees, ovs)).toBe(85_000);
    expect(feeFor(6, "2027-01", fees, ovs)).toBe(100_000);
  });

  it("setting an apartment back to the standard fee ends its exception", () => {
    const plan = planFeeChange({ kind: "apartment", apartmentId: 1, amountCents: 100_000, from: "2027-01" }, state);
    expect(plan.overrides).toEqual([{ apartmentId: 1, amountCents: null, effectiveFrom: "2027-01" }]);
  });

  it("setting a standard apartment to the standard fee changes nothing", () => {
    expect(planFeeChange({ kind: "apartment", apartmentId: 2, amountCents: 100_000, from: "2027-01" }, state)).toEqual({
      buildingFees: [],
      overrides: [],
    });
  });

  it("rejects fractional or negative amounts", () => {
    expect(() => planFeeChange({ kind: "standard-all", amountCents: -1, from: "2027-01" }, state)).toThrow();
    expect(() => planFeeChange({ kind: "standard-all", amountCents: 10.5, from: "2027-01" }, state)).toThrow();
  });
});

describe("monthlyChargesToCreate", () => {
  it("creates one charge per active apartment at its fee, skipping ones that exist", () => {
    const out = monthlyChargesToCreate("2026-12", apartments, new Set([8]), buildingFees, overrides);
    expect(out).toHaveLength(9);
    expect(out.find((c) => c.apartmentId === 1)?.amountCents).toBe(79_000);
    expect(out.some((c) => c.apartmentId === 8)).toBe(false);
  });
});
