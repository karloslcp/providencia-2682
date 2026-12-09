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
  bill: Pick<RecurringBill, "id" | "payeeName" | "publicDescription" | "nextDueOn">;
  /** Days until it's due: positive ahead of time, 0 today, negative when late. */
  days: number;
}

export function remindersFor(bills: readonly RecurringBill[], today: IsoDate): Reminder[] {
  const out: Reminder[] = [];
  for (const bill of bills) {
    if (!bill.active) continue;
    const days = daysBetween(today, bill.nextDueOn);
    const due = days === 0 || (days > 0 && days === bill.remindDaysBefore) || (days < 0 && -days % OVERDUE_EVERY === 0);
    if (due) out.push({ bill, days });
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
