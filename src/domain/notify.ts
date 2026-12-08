import { daysBetween, lastDay, periodOf, type IsoDate } from "./dates";
import type { RecurringBill } from "./recurring";

/**
 * Which bills get a notification today. Not every day a bill is in "Por
 * pagar", only on the days that matter, so the reminders don't become noise:
 * - the day it first shows up (remind_days_before days before it's due),
 * - the day it's due,
 * - every 3 days while it's overdue (3, 6, 9… days late).
 */
export const OVERDUE_EVERY = 3;

export interface Reminder {
  bill: Pick<RecurringBill, "id" | "title" | "nextDueOn">;
  /** "vence hoy", "vence mañana", "vence el 10 dic", "venció hace 3 días". */
  when: string;
}

export function remindersFor(bills: readonly RecurringBill[], today: IsoDate, day: (d: IsoDate) => string): Reminder[] {
  const out: Reminder[] = [];
  for (const bill of bills) {
    if (!bill.active) continue;
    const left = daysBetween(today, bill.nextDueOn);
    let when: string | null = null;
    if (left === 0) when = "vence hoy";
    else if (left > 0 && left === bill.remindDaysBefore) when = left === 1 ? "vence mañana" : `vence el ${day(bill.nextDueOn)}`;
    else if (left < 0 && -left % OVERDUE_EVERY === 0) when = `venció hace ${-left} días`;
    if (when) out.push({ bill, when });
  }
  // Overdue first, then the soonest.
  return out.sort((a, b) => a.bill.nextDueOn.localeCompare(b.bill.nextDueOn));
}

export interface Notice {
  title: string;
  body: string;
  /** Where tapping it goes. */
  url: string;
  /** A newer notice with the same tag replaces the old one instead of piling up. */
  tag: string;
}

export const BILLS_URL = "/app/gastos#por-pagar";

/** One notification for the day: the bill itself when there's one, a short list when there are several. */
export function noticeFor(reminders: readonly Reminder[]): Notice | null {
  if (reminders.length === 0) return null;
  if (reminders.length === 1) {
    const r = reminders[0]!;
    return { title: `Por pagar: ${r.bill.title} ${r.when}`, body: "Toca para registrar el pago.", url: BILLS_URL, tag: "por-pagar" };
  }
  return {
    title: `Por pagar: ${reminders.length} pagos`,
    body: reminders.map((r) => `${r.bill.title} ${r.when}`).join("\n"),
    url: BILLS_URL,
    tag: "por-pagar",
  };
}

/**
 * Fee reminders for neighbours: the 15th, 20th, 25th and the last day of the
 * month, when the fee is due. In 31-day months the 30th is skipped, so there
 * are never two days in a row: at most four reminders a month.
 */
export const FEE_REMINDER_DAYS = [15, 20, 25] as const;

export function isFeeReminderDay(today: IsoDate): boolean {
  const day = Number(today.slice(8, 10));
  return (FEE_REMINDER_DAYS as readonly number[]).includes(day) || today === lastDay(periodOf(today));
}
