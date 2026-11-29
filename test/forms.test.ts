import { describe, expect, it } from "vitest";
import { checkFiles, validateExpense, validatePayment, voidReason } from "../src/domain/forms";
import { previewPayment } from "../src/views/model";
import type { PublicData } from "../src/db/public";

const ctx = { apartmentIds: [1, 2], today: "2026-12-02", earliest: "2025-06-01" };

describe("validatePayment", () => {
  it("accepts a normal payment and tidies the text", () => {
    expect(
      validatePayment({ depto: "2", monto: "$1,000", fecha: "2026-12-01", metodo: "transfer", referencia: "  ABC 123 ", nota: "" }, ctx),
    ).toEqual({ apartmentId: 2, paidOn: "2026-12-01", amountCents: 100_000, method: "transfer", reference: "ABC 123", note: null });
  });

  it("explains what's wrong", () => {
    const ok = { depto: "2", monto: "1000", fecha: "2026-12-01", metodo: "cash" };
    expect(() => validatePayment({ ...ok, depto: "9" }, ctx)).toThrow(/departamento/);
    expect(() => validatePayment({ ...ok, monto: "mil" }, ctx)).toThrow(/número/);
    expect(() => validatePayment({ ...ok, monto: "0" }, ctx)).toThrow(/mayor que cero/);
    expect(() => validatePayment({ ...ok, fecha: "2026-12-03" }, ctx)).toThrow(/futura/);
    expect(() => validatePayment({ ...ok, fecha: "2025-01-01" }, ctx)).toThrow(/anterior/);
    expect(() => validatePayment({ ...ok, metodo: "" }, ctx)).toThrow(/efectivo/);
  });
});

describe("validateExpense", () => {
  const ectx = { categoryIds: [1, 3], payeeIds: [5], today: "2026-12-02", earliest: "2025-06-01" };
  const base = { fecha: "2026-12-02", categoria: "1", beneficiario: "5", descripcion: "Salario semanal", monto: "1,200", metodo: "cash" };

  it("an existing payee", () => {
    expect(validateExpense(base, ectx)).toMatchObject({ payee: { id: 5 }, amountCents: 120_000, publicDescription: "Salario semanal" });
  });

  it("a new business shows its own name; a new person shows the label given", () => {
    expect(validateExpense({ ...base, beneficiario: "nuevo", nuevo_nombre: "Ferretería X" }, ectx).payee).toEqual({
      name: "Ferretería X",
      publicLabel: "Ferretería X",
    });
    expect(validateExpense({ ...base, beneficiario: "nuevo", nuevo_nombre: "Juan Pérez", nuevo_etiqueta: "Plomero" }, ectx).payee).toEqual({
      name: "Juan Pérez",
      publicLabel: "Plomero",
    });
  });

  it("requires a public description", () => {
    expect(() => validateExpense({ ...base, descripcion: " " }, ectx)).toThrow(/descripción/);
  });
});

describe("voidReason and files", () => {
  it("a void needs a reason", () => {
    expect(() => voidReason("x")).toThrow();
    expect(voidReason(" Se registró dos veces ")).toBe("Se registró dos veces");
  });

  it("accepts photos and PDFs up to 10 MB, five at a time", () => {
    expect(() => checkFiles([{ size: 300_000, type: "image/jpeg" }, { size: 2_000_000, type: "application/pdf" }])).not.toThrow();
    expect(() => checkFiles([{ size: 300, type: "text/html" }])).toThrow(/PDF/);
    expect(() => checkFiles([{ size: 11 * 1024 * 1024, type: "image/png" }])).toThrow(/10 MB/);
    expect(() => checkFiles(Array.from({ length: 6 }, () => ({ size: 1, type: "image/png" })))).toThrow(/5/);
  });
});

describe("previewPayment", () => {
  const data = {
    charges: [
      { id: 1, apartmentId: 1, period: "2026-11", kind: "monthly", amountCents: 100_000 },
      { id: 2, apartmentId: 1, period: "2026-12", kind: "monthly", amountCents: 100_000 },
    ],
    payments: [{ id: 9, apartmentId: 1, paidOn: "2026-11-10", amountCents: 50_000 }],
  } as unknown as PublicData;

  it("finishes November first, then December, and keeps the rest as credit", () => {
    const p = previewPayment(data, 1, 200_000, "2026-12-02", "2026-12-02");
    expect(p.lines).toEqual([
      { label: "Parte de noviembre 2026", cents: 50_000 },
      { label: "diciembre 2026", cents: 100_000 },
    ]);
    expect(p.creditCents).toBe(50_000);
    expect(p.statusAfter).toEqual({ kind: "saldo-a-favor", creditCents: 50_000 });
  });
});
