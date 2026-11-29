import { describe, expect, it } from "vitest";
import { FormError, reasonText, validateHandoverDraft, validateSubstitute } from "../src/domain/forms";

describe("handover form", () => {
  const ctx = { candidates: ["nuevo@example.com"] };

  it("accepts cash and transfer, with empty meaning zero", () => {
    expect(validateHandoverDraft({ recibe: "Nuevo@Example.com", efectivo: "2,500", transferencia: "", otros: " Llaves  del cuarto " }, ctx)).toEqual({
      toEmail: "nuevo@example.com",
      cashCents: 250000,
      transferCents: 0,
      differenceNote: null,
      itemsNote: "Llaves del cuarto",
    });
  });

  it("needs someone to receive it, and no negative amounts", () => {
    expect(() => validateHandoverDraft({ recibe: "otro@example.com" }, ctx)).toThrow(FormError);
    expect(() => validateHandoverDraft({ recibe: "nuevo@example.com", efectivo: "-1" }, ctx)).toThrow(FormError);
    expect(() => validateHandoverDraft({ recibe: "nuevo@example.com", efectivo: "mil" }, ctx)).toThrow(FormError);
  });

  it("asks for a real reason", () => {
    expect(() => reasonText("no", "el motivo")).toThrow(FormError);
    expect(reasonText("  Recibí $500 menos ", "el motivo")).toBe("Recibí $500 menos");
  });
});

describe("substitute form", () => {
  const ctx = { candidates: ["vecina@example.com"], today: "2026-11-29" };

  it("defaults to starting today, open-ended", () => {
    expect(validateSubstitute({ usuario: "vecina@example.com", motivo: "Vacaciones de diciembre" }, ctx)).toEqual({
      userEmail: "vecina@example.com",
      startsOn: "2026-11-29",
      endsOn: null,
      reason: "Vacaciones de diciembre",
    });
  });

  it("rejects past starts, ends before the start, and unknown people", () => {
    const base = { usuario: "vecina@example.com", motivo: "Vacaciones de diciembre" };
    expect(() => validateSubstitute({ ...base, desde: "2026-11-01" }, ctx)).toThrow(/pasado/);
    expect(() => validateSubstitute({ ...base, desde: "2026-12-10", hasta: "2026-12-01" }, ctx)).toThrow(/después/);
    expect(() => validateSubstitute({ ...base, usuario: "x@example.com" }, ctx)).toThrow(FormError);
  });
});
