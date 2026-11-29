import { addDays, addMonths, daysBetween, type IsoDate } from "./dates";
import type { Cents } from "./money";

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

/**
 * "No aplica": skipping an occurrence needs a reason that every tenant will
 * see on the public expense list. Returns the trimmed reason or throws.
 */
export function skipReason(input: string): string {
  const reason = input.trim().replace(/\s+/g, " ");
  if (reason.length < 5) throw new Error("Escribe por qué no se pagó: todos los vecinos lo verán.");
  if (reason.length > 280) throw new Error("El motivo es demasiado largo (máximo 280 caracteres).");
  return reason;
}

export function reminderState(nextDueOn: IsoDate, remindDaysBefore: number, today: IsoDate): ReminderState {
  const daysLeft = daysBetween(today, nextDueOn);
  if (daysLeft < 0) return { kind: "overdue", daysLate: -daysLeft };
  if (daysLeft === 0) return { kind: "due-today" };
  if (daysLeft <= remindDaysBefore) return { kind: "upcoming", daysLeft };
  return { kind: "later" };
}

export interface RecurringBill extends Recurrence {
  id: number;
  /** Logged-in only: may contain a person's name ("Nombre · salario semanal"). */
  title: string;
  publicDescription: string;
  payeeId: number;
  payeeName: string;
  publicLabel: string;
  categoryId: number;
  employeeId: number | null;
  /** Fixed amount; null when it varies (water, electricity) or comes from a salary. */
  amountCents: Cents | null;
  nextDueOn: IsoDate;
  remindDaysBefore: number;
  active: boolean;
  /** How the last occurrence was paid, to preselect it next time. */
  lastMethod: "cash" | "transfer" | null;
}

/** The weekly salary in effect on a date, or null before the first one. */
export function salaryOn(salaries: readonly { weeklyCents: Cents; effectiveFrom: IsoDate }[], date: IsoDate): Cents | null {
  let best: { weeklyCents: Cents; effectiveFrom: IsoDate } | undefined;
  for (const s of salaries) if (s.effectiveFrom <= date && (!best || s.effectiveFrom > best.effectiveFrom)) best = s;
  return best?.weeklyCents ?? null;
}

/**
 * What an occurrence should cost, when the app can know it: the fixed amount,
 * or for an employee paid by the week, the salary in effect on the due date
 * times the number of weeks. Null means "ask for the amount".
 */
export function expectedAmount(
  bill: Pick<RecurringBill, "amountCents" | "employeeId" | "every" | "unit">,
  weeklySalary: Cents | null,
): Cents | null {
  if (bill.amountCents !== null) return bill.amountCents;
  if (bill.employeeId !== null && bill.unit === "week" && weeklySalary !== null) return weeklySalary * bill.every;
  return null;
}

export interface BillToShow<B> {
  bill: B;
  state: Exclude<ReminderState, { kind: "later" }>;
}

/** Active bills that need attention, the most urgent first: overdue (oldest first), due today, then upcoming. */
export function billsToShow<B extends Pick<RecurringBill, "nextDueOn" | "remindDaysBefore" | "active">>(
  bills: readonly B[],
  today: IsoDate,
): BillToShow<B>[] {
  const out: BillToShow<B>[] = [];
  for (const bill of bills) {
    if (!bill.active) continue;
    const state = reminderState(bill.nextDueOn, bill.remindDaysBefore, today);
    if (state.kind !== "later") out.push({ bill, state });
  }
  return out.sort((a, b) => (a.bill.nextDueOn < b.bill.nextDueOn ? -1 : a.bill.nextDueOn > b.bill.nextDueOn ? 1 : 0));
}

export function frequencyLabel(every: number, unit: RecurrenceUnit): string {
  const names = { day: ["día", "días"], week: ["semana", "semanas"], month: ["mes", "meses"] } as const;
  return every === 1 ? `Cada ${names[unit][0]}` : `Cada ${every} ${names[unit][1]}`;
}
