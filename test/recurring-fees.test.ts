import { describe, expect, it } from "vitest";
import { applyPlan, feeFor, planFeeChange } from "../src/domain/fees";
import { FormError, validateFeeChange, validateOccurrence, validateRecurring } from "../src/domain/forms";
import { billsToShow, expectedAmount, frequencyLabel, salaryOn } from "../src/domain/recurring";

describe("recurring bills", () => {
  const salaries = [
    { weeklyCents: 150000, effectiveFrom: "2025-06-01" },
    { weeklyCents: 175000, effectiveFrom: "2026-01-05" },
  ];

  it("uses the salary in effect on the due date", () => {
    expect(salaryOn(salaries, "2025-12-29")).toBe(150000);
    expect(salaryOn(salaries, "2026-01-05")).toBe(175000);
    expect(salaryOn(salaries, "2025-01-01")).toBeNull();
  });

  it("knows the amount for fixed bills and weekly salaries, and asks otherwise", () => {
    expect(expectedAmount({ amountCents: 50000, employeeId: null, every: 1, unit: "month" }, null)).toBe(50000);
    expect(expectedAmount({ amountCents: null, employeeId: 1, every: 1, unit: "week" }, 175000)).toBe(175000);
    expect(expectedAmount({ amountCents: null, employeeId: 1, every: 2, unit: "week" }, 175000)).toBe(350000);
    expect(expectedAmount({ amountCents: null, employeeId: 1, every: 1, unit: "week" }, null)).toBeNull();
    expect(expectedAmount({ amountCents: null, employeeId: null, every: 2, unit: "month" }, null)).toBeNull();
  });

  it("shows overdue bills first and hides ones not due yet or paused", () => {
    const bill = (id: number, nextDueOn: string, active = true) => ({ id, nextDueOn, remindDaysBefore: 3, active });
    const shown = billsToShow([bill(1, "2026-12-02"), bill(2, "2026-11-20"), bill(3, "2026-12-20"), bill(4, "2026-11-01", false), bill(5, "2026-11-29")], "2026-11-29");
    expect(shown.map((s) => [s.bill.id, s.state.kind])).toEqual([
      [2, "overdue"],
      [5, "due-today"],
      [1, "upcoming"],
    ]);
  });

  it("labels frequencies in Spanish", () => {
    expect(frequencyLabel(1, "week")).toBe("Cada semana");
    expect(frequencyLabel(2, "month")).toBe("Cada 2 meses");
  });
});

describe("paying an occurrence", () => {
  const ctx = { nextDueOn: "2026-11-27", expected: 175000, today: "2026-11-29", earliest: "2025-06-01" };

  it("uses the usual amount when the field is empty", () => {
    expect(validateOccurrence({ vence: "2026-11-27", metodo: "cash" }, ctx)).toEqual({
      dueOn: "2026-11-27",
      spentOn: "2026-11-29",
      amountCents: 175000,
      method: "cash",
    });
    expect(validateOccurrence({ vence: "2026-11-27", metodo: "transfer", monto: "1,800", fecha: "2026-11-28" }, ctx).amountCents).toBe(180000);
  });

  it("asks for the amount when it varies", () => {
    expect(() => validateOccurrence({ vence: "2026-11-27", metodo: "cash" }, { ...ctx, expected: null })).toThrow(FormError);
  });

  it("refuses a stale page, so a double tap can't pay the next one", () => {
    expect(() => validateOccurrence({ vence: "2026-11-20", metodo: "cash" }, ctx)).toThrow(/ya se había registrado/);
  });
});

describe("recurring bill settings", () => {
  const ctx = { categoryIds: [1, 2], payeeIds: [7], today: "2026-11-29" };
  const form = {
    titulo: "Recibo de agua",
    categoria: "2",
    beneficiario: "7",
    descripcion: "Agua",
    monto_tipo: "varia",
    cada: "1",
    unidad: "month",
    proximo: "2026-12-10",
    aviso: "5",
  };

  it("accepts a varying monthly bill", () => {
    expect(validateRecurring(form, ctx)).toMatchObject({ amountCents: null, every: 1, unit: "month", nextDueOn: "2026-12-10", active: true });
  });

  it("requires the amount when it's fixed, and can pause", () => {
    expect(() => validateRecurring({ ...form, monto_tipo: "fijo" }, ctx)).toThrow(FormError);
    expect(validateRecurring({ ...form, monto_tipo: "fijo", monto: "350", activo: "0" }, ctx)).toMatchObject({ amountCents: 35000, active: false });
  });

  it("rejects bad frequencies and far-off dates", () => {
    expect(() => validateRecurring({ ...form, cada: "0" }, ctx)).toThrow(FormError);
    expect(() => validateRecurring({ ...form, unidad: "day" }, ctx)).toThrow(FormError);
    expect(() => validateRecurring({ ...form, proximo: "2028-01-01" }, ctx)).toThrow(FormError);
  });
});

describe("fee changes from the form", () => {
  const ctx = { apartmentIds: [1, 2, 3], currentPeriod: "2026-11" };

  it("maps the three choices", () => {
    expect(validateFeeChange({ tipo: "general", monto: "1,100", desde: "2027-01" }, ctx)).toEqual({ kind: "standard-keep-exceptions", amountCents: 110000, from: "2027-01" });
    expect(validateFeeChange({ tipo: "todos", monto: "1100", desde: "2026-11" }, ctx)).toEqual({ kind: "standard-all", amountCents: 110000, from: "2026-11" });
    expect(validateFeeChange({ tipo: "depto", depto: "2", monto: "0", desde: "2026-12" }, ctx)).toEqual({ kind: "apartment", apartmentId: 2, amountCents: 0, from: "2026-12" });
  });

  it("never changes past months, and needs an apartment for a one-apartment change", () => {
    expect(() => validateFeeChange({ tipo: "general", monto: "1100", desde: "2026-10" }, ctx)).toThrow(/pasados/);
    expect(() => validateFeeChange({ tipo: "depto", monto: "500", desde: "2026-12" }, ctx)).toThrow(FormError);
    expect(() => validateFeeChange({ tipo: "general", monto: "0", desde: "2026-12" }, ctx)).toThrow(FormError);
  });

  it("applies a plan on top of the existing rows", () => {
    const state = {
      buildingFees: [{ amountCents: 100000, effectiveFrom: "2025-06" }],
      overrides: [{ apartmentId: 2, amountCents: 50000, effectiveFrom: "2025-06" }],
      apartmentIds: [1, 2, 3],
    };
    const after = applyPlan(state, planFeeChange({ kind: "standard-all", amountCents: 120000, from: "2027-01" }, state));
    expect([1, 2, 3].map((id) => feeFor(id, "2026-12", after.buildingFees, after.overrides))).toEqual([100000, 50000, 100000]);
    expect([1, 2, 3].map((id) => feeFor(id, "2027-01", after.buildingFees, after.overrides))).toEqual([120000, 120000, 120000]);

    // Fixing a change for the same month replaces it instead of piling up.
    const fixed = applyPlan(after, planFeeChange({ kind: "standard-keep-exceptions", amountCents: 110000, from: "2027-01" }, { ...after, apartmentIds: [1, 2, 3] }));
    expect(fixed.buildingFees.filter((f) => f.effectiveFrom === "2027-01")).toEqual([{ amountCents: 110000, effectiveFrom: "2027-01" }]);
  });
});
