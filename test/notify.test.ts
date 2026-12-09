import { describe, expect, it } from "vitest";
import { remindersFor } from "../src/domain/notify";
import type { RecurringBill } from "../src/domain/recurring";
import { parseSubscription } from "../src/db/push";
import { billsNotice } from "../src/views/notices";

const bill = (over: Partial<RecurringBill>): RecurringBill => ({
  id: 1, title: "CFE · luz", publicDescription: "Electricidad", payeeId: 2, payeeName: "CFE", publicLabel: "CFE", categoryId: 2,
  employeeId: null, amountCents: null, nextDueOn: "2026-12-10", remindDaysBefore: 5, active: true, every: 2, unit: "month", startsOn: "2026-02-10",
  ...over,
});

const on = (today: string, b: RecurringBill) => remindersFor([b], today).map((r) => r.days);

describe("bill reminders: only on the days that matter", () => {
  it("the day it shows up, the day it's due, and every 3 days late", () => {
    const b = bill({});
    const days: Record<string, number[]> = {};
    for (let d = 1; d <= 31; d++) {
      const today = `2026-12-${String(d).padStart(2, "0")}`;
      const w = on(today, b);
      if (w.length) days[today] = w;
    }
    expect(days).toEqual({
      "2026-12-05": [5],
      "2026-12-10": [0],
      "2026-12-13": [-3],
      "2026-12-16": [-6],
      "2026-12-19": [-9],
      "2026-12-22": [-12],
      "2026-12-25": [-15],
      "2026-12-28": [-18],
      "2026-12-31": [-21],
    });
  });

  it("once on the day when there's no warning before, and never for an inactive bill", () => {
    expect(on("2026-12-09", bill({ remindDaysBefore: 1 }))).toEqual([1]);
    expect(on("2026-12-10", bill({ remindDaysBefore: 0 }))).toEqual([0]);
    expect(on("2026-12-09", bill({ remindDaysBefore: 0 }))).toEqual([]);
    expect(on("2026-12-10", bill({ active: false }))).toEqual([]);
  });
});

describe("what the admin reads: a short title, the facts first", () => {
  const amount = (id: number) => (id === 1 ? 51000 : null);
  const one = (today: string, over: Partial<RecurringBill> = {}) => billsNotice(remindersFor([bill(over)], today), amount);

  it("one bill: who in the title; when, what and how much in the body", () => {
    expect(one("2026-12-10")).toEqual({
      title: "Hoy vence pago a CFE",
      body: "Vence hoy: Electricidad · $510.00. Toca para registrarlo.",
      url: "/app/gastos#por-pagar",
      tag: "por-pagar",
    });
    expect(one("2026-12-05")!.body).toBe("Vence el 10 dic: Electricidad · $510.00. Toca para registrarlo.");
    // A day ahead, like the weekly pay: "Vence mañana".
    expect(one("2026-12-09", { remindDaysBefore: 1, payeeName: "Martín Hernández", publicDescription: "Pago semanal" })).toMatchObject({
      title: "Próximo pago a Martín Hernández",
      body: "Vence mañana: Pago semanal · $510.00. Toca para registrarlo.",
    });
    expect(one("2026-12-13")).toMatchObject({ title: "Pago atrasado a CFE", body: expect.stringMatching(/^Atrasado 3 días: Electricidad/) });
    expect(one("2026-12-05")!.title).toBe("Próximo pago a CFE");
  });

  it("several: a count in the title, one line each, overdue first; no amount when it varies", () => {
    const n = billsNotice(
      remindersFor(
        [bill({}), bill({ id: 2, payeeName: "Martín Hernández", publicDescription: "Pago semanal", nextDueOn: "2026-12-07", remindDaysBefore: 1 })],
        "2026-12-10",
      ),
      amount,
    );
    expect(n).toMatchObject({ title: "2 pagos por hacer", body: "Atrasado 3 días: Martín Hernández · Pago semanal\nVence hoy: CFE · Electricidad · $510.00" });
    expect(billsNotice([], amount)).toBeNull();
  });
});

describe("what the browser sends to turn notifications on", () => {
  const ok = { endpoint: "https://fcm.googleapis.com/fcm/send/abc:def", keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) } };
  it("accepts a real subscription and rejects anything else", () => {
    expect(parseSubscription(ok)).toEqual({ endpoint: ok.endpoint, p256dh: "B".repeat(87), auth: "a".repeat(22) });
    expect(parseSubscription({ ...ok, endpoint: "http://insecure.example/x" })).toBeNull();
    expect(parseSubscription({ ...ok, keys: { p256dh: "short", auth: "a".repeat(22) } })).toBeNull();
    expect(parseSubscription(null)).toBeNull();
    expect(parseSubscription("nope")).toBeNull();
  });
});
