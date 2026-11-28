import { addDays, addMonths, daysBetween, type IsoDate } from "./dates";

export type RecurrenceUnit = "day" | "week" | "month";

export interface Recurrence {
  every: number;
  unit: RecurrenceUnit;
  /** The first due date; fixes the day of the month for monthly bills. */
  startsOn: IsoDate;
}

/** The due date after `due`. Monthly bills keep the start date's day of the month. */
export function nextDue(due: IsoDate, r: Recurrence): IsoDate {
  switch (r.unit) {
    case "day":
      return addDays(due, r.every);
    case "week":
      return addDays(due, 7 * r.every);
    case "month":
      return addMonths(due, r.every, Number(r.startsOn.slice(8, 10)));
  }
}

export type ReminderState =
  /** Not shown yet. */
  | { kind: "later" }
  /** Shown under "Por pagar". */
  | { kind: "upcoming"; daysLeft: number }
  | { kind: "due-today" }
  /** Shown first, in orange, until recorded or skipped. */
  | { kind: "overdue"; daysLate: number };

export function reminderState(nextDueOn: IsoDate, remindDaysBefore: number, today: IsoDate): ReminderState {
  const daysLeft = daysBetween(today, nextDueOn);
  if (daysLeft < 0) return { kind: "overdue", daysLate: -daysLeft };
  if (daysLeft === 0) return { kind: "due-today" };
  if (daysLeft <= remindDaysBefore) return { kind: "upcoming", daysLeft };
  return { kind: "later" };
}
