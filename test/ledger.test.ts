import { describe, expect, it } from "vitest";
import { allocate, apartmentStatus, type Charge, type Payment } from "../src/domain/ledger";
import { periodsBetween } from "../src/domain/dates";

let nextId = 1;
const monthly = (period: string, amountCents = 100_000, apartmentId = 1): Charge => ({
  id: nextId++,
  apartmentId,
  period,
  kind: "monthly",
  amountCents,
});
const pay = (paidOn: string, amountCents: number, apartmentId = 1): Payment => ({ id: nextId++, apartmentId, paidOn, amountCents });

describe("allocate", () => {
  it("fills the oldest charge first", () => {
    const charges = [monthly("2026-11"), monthly("2026-10")];
    const ledger = allocate(charges, [pay("2026-11-05", 100_000)]);
    expect(ledger.charges.map((b) => [b.charge.period, b.remainingCents])).toEqual([
      ["2026-10", 0],
      ["2026-11", 100_000],
    ]);
  });

  it("a partial payment covers part of a charge, and the next one finishes it", () => {
    const charges = [monthly("2026-10"), monthly("2026-11")];
    const first = allocate(charges, [pay("2026-10-10", 75_000)]);
    expect(first.charges[0]).toMatchObject({ paidCents: 75_000, remainingCents: 25_000 });

    const second = allocate(charges, [pay("2026-10-10", 75_000), pay("2026-11-02", 100_000)]);
    expect(second.charges.map((b) => b.remainingCents)).toEqual([0, 25_000]);
  });

  it("keeps any excess as credit", () => {
    const ledger = allocate([monthly("2026-11")], [pay("2026-10-20", 200_000)]);
    expect(ledger.creditCents).toBe(100_000);
  });

  it("one catch-up payment can cover many months (Depto 3, April 2026)", () => {
    const charges = periodsBetween("2025-06", "2026-03").map((p) => monthly(p));
    const ledger = allocate(charges, [pay("2026-04-23", 1_000_000)]);
    expect(ledger.charges.every((b) => b.remainingCents === 0)).toBe(true);
    expect(ledger.creditCents).toBe(0);
  });
});

describe("apartmentStatus", () => {
  it("al corriente when everything up to this month is paid", () => {
    expect(apartmentStatus([monthly("2026-11")], [pay("2026-11-03", 100_000)], "2026-11-28")).toEqual({ kind: "al-corriente" });
  });

  it("mes en curso while only this month is unpaid, until the month's last day", () => {
    const charges = [monthly("2026-10"), monthly("2026-11")];
    const payments = [pay("2026-10-05", 100_000)];
    expect(apartmentStatus(charges, payments, "2026-11-30")).toEqual({ kind: "mes-en-curso", owedCents: 100_000, partial: false });
  });

  it("con adeudos from the first day of the next month", () => {
    const charges = [monthly("2026-11"), monthly("2026-12")];
    expect(apartmentStatus(charges, [], "2026-12-01")).toEqual({
      kind: "con-adeudos",
      owedCents: 200_000,
      months: 2,
      oldestPeriod: "2026-11",
    });
  });

  it("a partial payment this month shows what is still owed", () => {
    expect(apartmentStatus([monthly("2026-11")], [pay("2026-11-10", 75_000)], "2026-11-28")).toEqual({
      kind: "mes-en-curso",
      owedCents: 25_000,
      partial: true,
    });
  });

  it("an unfinished earlier month makes it con adeudos", () => {
    const charges = [monthly("2026-10"), monthly("2026-11")];
    const s = apartmentStatus(charges, [pay("2026-10-10", 75_000)], "2026-11-28");
    expect(s).toEqual({ kind: "con-adeudos", owedCents: 125_000, months: 2, oldestPeriod: "2026-10" });
  });

  it("the next payment finishes the earlier month first, leaving this month partly paid", () => {
    const charges = [monthly("2026-10"), monthly("2026-11")];
    const s = apartmentStatus(charges, [pay("2026-10-10", 75_000), pay("2026-11-05", 100_000)], "2026-11-28");
    expect(s).toEqual({ kind: "mes-en-curso", owedCents: 25_000, partial: true });
  });

  it("paying December in October leaves saldo a favor, then al corriente once December's charge exists (Depto 8)", () => {
    const payments = [pay("2026-10-20", 300_000)];
    const oct = monthly("2026-10");
    const nov = monthly("2026-11");
    expect(apartmentStatus([oct, nov], payments, "2026-11-28")).toEqual({ kind: "saldo-a-favor", creditCents: 100_000 });
    expect(apartmentStatus([oct, nov, monthly("2026-12")], payments, "2026-12-01")).toEqual({ kind: "al-corriente" });
  });

  it("ignores payments after the day asked about", () => {
    expect(apartmentStatus([monthly("2026-11")], [pay("2026-12-02", 100_000)], "2026-11-28").kind).toBe("mes-en-curso");
  });
});
