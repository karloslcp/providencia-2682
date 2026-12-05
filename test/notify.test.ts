import { describe, expect, it } from "vitest";
import { noticeFor, remindersFor } from "../src/domain/notify";
import type { RecurringBill } from "../src/domain/recurring";
import { parseSubscription } from "../src/db/push";
import { dayShort } from "../src/views/format";

const bill = (over: Partial<RecurringBill>): RecurringBill => ({
  id: 1, title: "CFE · luz", publicDescription: "Electricidad", payeeId: 2, payeeName: "CFE", publicLabel: "CFE", categoryId: 2,
  employeeId: null, amountCents: null, nextDueOn: "2026-12-10", remindDaysBefore: 5, active: true, every: 2, unit: "month", startsOn: "2026-02-10",
  ...over,
});

const on = (today: string, b: RecurringBill) => remindersFor([b], today, dayShort).map((r) => r.when);

describe("bill reminders: only on the days that matter", () => {
  it("the day it shows up, the day it's due, and every 3 days late", () => {
    const b = bill({});
    const days: Record<string, string[]> = {};
    for (let d = 1; d <= 31; d++) {
      const today = `2026-12-${String(d).padStart(2, "0")}`;
      const w = on(today, b);
      if (w.length) days[today] = w;
    }
    expect(days).toEqual({
      "2026-12-05": ["vence el 10 dic"],
      "2026-12-10": ["vence hoy"],
      "2026-12-13": ["venció hace 3 días"],
      "2026-12-16": ["venció hace 6 días"],
      "2026-12-19": ["venció hace 9 días"],
      "2026-12-22": ["venció hace 12 días"],
      "2026-12-25": ["venció hace 15 días"],
      "2026-12-28": ["venció hace 18 días"],
      "2026-12-31": ["venció hace 21 días"],
    });
  });

  it("says 'mañana' a day before, and once on the day when there's no warning before", () => {
    expect(on("2026-12-09", bill({ remindDaysBefore: 1 }))).toEqual(["vence mañana"]);
    expect(on("2026-12-10", bill({ remindDaysBefore: 0 }))).toEqual(["vence hoy"]);
    expect(on("2026-12-09", bill({ remindDaysBefore: 0 }))).toEqual([]);
    expect(on("2026-12-10", bill({ active: false }))).toEqual([]);
  });

  it("one bill names it in the title; several make a short list", () => {
    const one = remindersFor([bill({})], "2026-12-10", dayShort);
    expect(noticeFor(one)).toEqual({
      title: "Por pagar: CFE · luz vence hoy",
      body: "Toca para registrar el pago.",
      url: "/app/gastos#por-pagar",
      tag: "por-pagar",
    });
    const two = remindersFor(
      [bill({}), bill({ id: 2, title: "Pago semanal", nextDueOn: "2026-12-07", remindDaysBefore: 1 })],
      "2026-12-10",
      dayShort,
    );
    expect(noticeFor(two)).toMatchObject({ title: "Por pagar: 2 pagos", body: "Pago semanal venció hace 3 días\nCFE · luz vence hoy" });
    expect(noticeFor([])).toBeNull();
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
