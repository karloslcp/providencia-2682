import { describe, expect, it } from "vitest";
import { isFeeReminderDay } from "../src/domain/notify";
import { avisosCopy } from "../src/views/avisos-copy";
import { feeReminder, paymentRecorded, paymentVoided } from "../src/views/notices";

const daysIn = (period: string) => {
  const out: number[] = [];
  for (let d = 1; d <= 31; d++) {
    const day = `${period}-${String(d).padStart(2, "0")}`;
    if (new Date(`${day}T00:00:00Z`).toISOString().startsWith(day) && isFeeReminderDay(day)) out.push(d);
  }
  return out;
};

describe("fee reminder days", () => {
  it("the 15th, 20th, 25th and the last day; never two days in a row", () => {
    expect(daysIn("2027-02")).toEqual([15, 20, 25, 28]);
    expect(daysIn("2028-02")).toEqual([15, 20, 25, 29]);
    expect(daysIn("2027-03")).toEqual([15, 20, 25, 31]);
    expect(daysIn("2027-04")).toEqual([15, 20, 25, 30]);
  });
});

const APT = { number: 2, label: "Depto 2" };

describe("what the neighbours read", () => {
  it("reminds only an apartment that still owes: a short title, the facts first", () => {
    expect(feeReminder(APT, { kind: "mes-en-curso", owedCents: 120000, partial: false }, "2026-12-15")).toEqual({
      title: "Tu cuota",
      body: "Vence el 31 dic: faltan $1,200.00 de diciembre. Depto 2.",
      url: "/app/deptos/2",
      tag: "cuota",
    });
    expect(feeReminder(APT, { kind: "mes-en-curso", owedCents: 60000, partial: true }, "2026-12-31")).toMatchObject({
      title: "Tu cuota",
      body: "Vence hoy: faltan $600.00 de diciembre. Depto 2.",
    });
    expect(feeReminder(APT, { kind: "con-adeudos", owedCents: 360000, months: 3, oldestPeriod: "2026-10" }, "2026-12-20")).toMatchObject({
      title: "Cuota atrasada",
      body: "Depto 2 debe $3,600.00 (3 meses), desde octubre.",
    });
    expect(feeReminder(APT, { kind: "al-corriente" }, "2026-12-15")).toBeNull();
    expect(feeReminder(APT, { kind: "saldo-a-favor", creditCents: 5000 }, "2026-12-15")).toBeNull();
  });

  it("confirms a payment with where the apartment stands, and tells them if it's voided", () => {
    expect(paymentRecorded(APT, 120000, "2026-12-05", { kind: "al-corriente" }, "2026-12-05")).toMatchObject({
      title: "Pago registrado",
      body: "$1,200.00 del 5 dic. Depto 2 queda al corriente.",
      url: "/app/deptos/2",
    });
    expect(paymentRecorded(APT, 60000, "2026-12-05", { kind: "mes-en-curso", owedCents: 60000, partial: true }, "2026-12-05").body).toBe(
      "$600.00 del 5 dic. Depto 2: faltan $600.00 de la cuota de diciembre.",
    );
    expect(paymentRecorded(APT, 150000, "2026-12-05", { kind: "saldo-a-favor", creditCents: 30000 }, "2026-12-05").body).toBe(
      "$1,500.00 del 5 dic. Depto 2 queda al corriente, con $300.00 a favor.",
    );
    expect(paymentVoided(APT, 120000, "2026-12-05", { kind: "con-adeudos", owedCents: 240000, months: 2, oldestPeriod: "2026-11" }, "2026-12-08")).toMatchObject({
      title: "Pago anulado",
      body: "$1,200.00 del 5 dic. Depto 2 debe $2,400.00 (2 meses). Dudas: con la administración.",
    });
  });

  it("titles stay short enough to read next to the site's address", () => {
    const titles = [
      feeReminder(APT, { kind: "mes-en-curso", owedCents: 1, partial: false }, "2026-12-15")!.title,
      feeReminder(APT, { kind: "con-adeudos", owedCents: 1, months: 2, oldestPeriod: "2026-10" }, "2026-12-15")!.title,
      paymentRecorded(APT, 1, "2026-12-05", { kind: "al-corriente" }, "2026-12-05").title,
      paymentVoided(APT, 1, "2026-12-05", { kind: "al-corriente" }, "2026-12-05").title,
    ];
    for (const t of titles) expect(t.length).toBeLessThanOrEqual(16);
  });

  it("the invitation speaks to each: the admin, a neighbour, or both", () => {
    expect(avisosCopy({ role: "vecino", apartmentId: 2 }).inviteTitle).toBe("¿Te avisamos de tu cuota?");
    expect(avisosCopy({ role: "administracion", apartmentId: null }).inviteTitle).toBe("¿Te avisamos de los pagos?");
    expect(avisosCopy({ role: "administracion", apartmentId: 7 }).box).toContain("tu cuota");
    expect(avisosCopy({ role: "administracion", apartmentId: null }).box).not.toContain("tu cuota");
  });
});
