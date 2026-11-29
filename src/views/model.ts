import { addMonthsToPeriod, lastDay, periodOf, type IsoDate, type Period } from "../domain/dates";
import { feeFor } from "../domain/fees";
import { allocate, apartmentStatus, type ApartmentStatus } from "../domain/ledger";
import type { Cents } from "../domain/money";
import { monthlyReport, type MonthlyReport } from "../domain/report";
import type { PublicData, PublicExpense } from "../db/public";
import { monthLower, periodRange } from "./format";

/** The first month with anything in it, and the current one: the range the pages can show. */
export function periodBounds(data: PublicData, today: IsoDate): { first: Period; current: Period } {
  const current = periodOf(today);
  const candidates = [
    ...data.charges.map((c) => c.period),
    ...data.payments.map((p) => periodOf(p.paidOn)),
    ...data.expenses.map((e) => periodOf(e.spentOn)),
  ];
  const first = candidates.length ? candidates.reduce((a, b) => (a < b ? a : b)) : current;
  return { first: first < current ? first : current, current };
}

/** A requested month, clamped to what exists; anything malformed means the current month. */
export function pickPeriod(requested: string | undefined, data: PublicData, today: IsoDate): Period {
  const { first, current } = periodBounds(data, today);
  if (!requested || !/^\d{4}-(0[1-9]|1[0-2])$/.test(requested)) return current;
  if (requested < first) return first;
  if (requested > current) return current;
  return requested;
}

export interface Nav {
  period: Period;
  prev: Period | null;
  next: Period | null;
  isCurrent: boolean;
  /** Statuses and unpaid amounts are as of this day: today, or the month's last day. */
  asOf: IsoDate;
}

export function nav(period: Period, data: PublicData, today: IsoDate): Nav {
  const { first, current } = periodBounds(data, today);
  const isCurrent = period === current;
  return {
    period,
    prev: period > first ? addMonthsToPeriod(period, -1) : null,
    next: period < current ? addMonthsToPeriod(period, 1) : null,
    isCurrent,
    asOf: isCurrent ? today : lastDay(period),
  };
}

export interface ApartmentRow {
  id: number;
  number: number;
  label: string;
  status: ApartmentStatus;
  paidInMonthCents: Cents;
}

export function apartmentRows(data: PublicData, period: Period, asOf: IsoDate): ApartmentRow[] {
  return data.apartments.map((a) => ({
    id: a.id,
    number: a.number,
    label: a.label,
    status: apartmentStatus(
      data.charges.filter((c) => c.apartmentId === a.id),
      data.payments.filter((p) => p.apartmentId === a.id),
      asOf,
    ),
    paidInMonthCents: data.payments
      .filter((p) => p.apartmentId === a.id && periodOf(p.paidOn) === period && p.paidOn <= asOf)
      .reduce((s, p) => s + p.amountCents, 0),
  }));
}

export interface CategoryTotal {
  name: string;
  cents: Cents;
  /** Share of the largest category, 0–100, for the bar. */
  barPct: number;
}

export interface ResumenModel {
  nav: Nav;
  report: MonthlyReport;
  apartments: ApartmentRow[];
  upToDate: number;
  owing: number;
  categories: CategoryTotal[];
  emptyCategories: string[];
}

export function resumenModel(data: PublicData, period: Period, today: IsoDate): ResumenModel {
  const n = nav(period, data, today);
  const report = monthlyReport(
    { openingBalanceCents: data.openingBalanceCents, charges: data.charges, payments: data.payments, expenses: data.expenses },
    period,
    today,
  );
  const apartments = apartmentRows(data, period, n.asOf);
  const totals = data.categories.map((c) => ({ name: c.name, cents: report.gastosPorCategoria.get(c.id) ?? 0 }));
  const max = Math.max(1, ...totals.map((t) => t.cents));
  return {
    nav: n,
    report,
    apartments,
    upToDate: apartments.filter((a) => a.status.kind === "al-corriente" || a.status.kind === "saldo-a-favor").length,
    owing: apartments.filter((a) => a.status.kind === "mes-en-curso" || a.status.kind === "con-adeudos").length,
    categories: totals
      .filter((t) => t.cents > 0)
      .sort((a, b) => b.cents - a.cents)
      .map((t) => ({ ...t, barPct: Math.max(2, Math.round((t.cents / max) * 100)) })),
    emptyCategories: totals.filter((t) => t.cents === 0).map((t) => t.name),
  };
}

export type MonthState = "paid" | "partial" | "pending" | "owed" | "none";

export interface DeptoModel {
  apartmentId: number;
  number: number;
  label: string;
  feeCents: Cents | null;
  status: ApartmentStatus;
  year: number;
  prevYear: number | null;
  nextYear: number | null;
  months: { period: Period; state: MonthState; paidCents: Cents; remainingCents: Cents }[];
  payments: { id: number; paidOn: IsoDate; amountCents: Cents; covers: string }[];
}

function joinPeriods(periods: Period[]): string {
  const consecutive = periods.every((p, i) => i === 0 || addMonthsToPeriod(periods[i - 1]!, 1) === p);
  return consecutive ? periodRange(periods) : periods.map(monthLower).join(", ");
}

export function deptoModel(data: PublicData, number: number, today: IsoDate, year?: number): DeptoModel | null {
  const apartment = data.apartments.find((a) => a.number === number);
  if (!apartment) return null;
  const current = periodOf(today);
  const charges = data.charges.filter((c) => c.apartmentId === apartment.id && c.period <= current);
  const payments = data.payments.filter((p) => p.apartmentId === apartment.id && p.paidOn <= today);
  const ledger = allocate(charges, payments);

  const years = [...new Set(charges.map((c) => Number(c.period.slice(0, 4))))].sort();
  const thisYear = Number(current.slice(0, 4));
  const shown = year && years.includes(year) ? year : thisYear;

  const months = Array.from({ length: 12 }, (_, i) => {
    const period = `${shown}-${String(i + 1).padStart(2, "0")}`;
    const balances = ledger.charges.filter((b) => b.charge.period === period);
    const paidCents = balances.reduce((s, b) => s + b.paidCents, 0);
    const remainingCents = balances.reduce((s, b) => s + b.remainingCents, 0);
    let state: MonthState = "none";
    if (balances.length) {
      if (remainingCents === 0) state = "paid";
      else if (period === current) state = paidCents > 0 ? "partial" : "pending";
      else state = paidCents > 0 ? "partial" : "owed";
    }
    return { period, state, paidCents, remainingCents };
  });

  const chargeById = new Map(ledger.charges.map((b) => [b.charge.id, b.charge]));
  const paymentRows = [...payments]
    .sort((a, b) => b.paidOn.localeCompare(a.paidOn) || b.id - a.id)
    .map((p) => {
      const parts = ledger.allocations.filter((a) => a.paymentId === p.id);
      const full = parts.filter((a) => a.cents === chargeById.get(a.chargeId)?.amountCents).map((a) => chargeById.get(a.chargeId)!.period);
      const partial = parts.filter((a) => a.cents !== chargeById.get(a.chargeId)?.amountCents).map((a) => chargeById.get(a.chargeId)!.period);
      const credit = p.amountCents - parts.reduce((s, a) => s + a.cents, 0);
      const pieces = [
        full.length ? `Cubrió ${joinPeriods(full)}` : "",
        partial.length ? `${full.length ? "y parte de" : "Cubrió parte de"} ${joinPeriods(partial)}` : "",
        credit > 0 ? `${full.length || partial.length ? "; " : ""}queda a favor para los siguientes meses` : "",
      ];
      return { id: p.id, paidOn: p.paidOn, amountCents: p.amountCents, covers: pieces.filter(Boolean).join(" ").replace(" ;", ";") };
    });

  return {
    apartmentId: apartment.id,
    number: apartment.number,
    label: apartment.label,
    feeCents: feeFor(apartment.id, current, data.buildingFees, data.overrides),
    status: apartmentStatus(charges, payments, today),
    year: shown,
    prevYear: years.includes(shown - 1) ? shown - 1 : null,
    nextYear: years.includes(shown + 1) ? shown + 1 : null,
    months,
    payments: paymentRows,
  };
}

export interface GastosModel {
  nav: Nav;
  totalCents: Cents;
  expenses: PublicExpense[];
  categories: { id: number; name: string; active: boolean }[];
  categoryId: number | null;
  skips: PublicData["skips"];
}

export function gastosModel(data: PublicData, period: Period, today: IsoDate, categoryId: number | null): GastosModel {
  const n = nav(period, data, today);
  const inMonth = data.expenses.filter((e) => periodOf(e.spentOn) === period && e.spentOn <= n.asOf);
  const present = new Set(inMonth.map((e) => e.categoryId));
  const validCategory = categoryId !== null && present.has(categoryId) ? categoryId : null;
  return {
    nav: n,
    totalCents: inMonth.reduce((s, e) => s + e.amountCents, 0),
    expenses: validCategory === null ? inMonth : inMonth.filter((e) => e.categoryId === validCategory),
    categories: data.categories.filter((c) => present.has(c.id)).map((c) => ({ ...c, active: c.id === validCategory })),
    categoryId: validCategory,
    skips: data.skips.filter((s) => periodOf(s.dueOn) === period),
  };
}

export interface PaymentPreview {
  lines: { label: string; cents: Cents }[];
  creditCents: Cents;
  statusAfter: ApartmentStatus;
}

/**
 * What a payment about to be recorded would cover: applied, like every
 * payment, to the oldest unpaid charge first.
 */
export function previewPayment(data: PublicData, apartmentId: number, amountCents: Cents, paidOn: IsoDate, today: IsoDate): PaymentPreview {
  const current = periodOf(today);
  const charges = data.charges.filter((c) => c.apartmentId === apartmentId && c.period <= current);
  const payments = [...data.payments.filter((p) => p.apartmentId === apartmentId && p.paidOn <= today), { id: -1, apartmentId, paidOn, amountCents }];
  const ledger = allocate(charges, payments);
  const byId = new Map(charges.map((c) => [c.id, c]));
  const mine = ledger.allocations.filter((a) => a.paymentId === -1);
  const used = mine.reduce((s, a) => s + a.cents, 0);
  return {
    lines: mine.map((a) => {
      const c = byId.get(a.chargeId)!;
      const whole = a.cents === c.amountCents;
      return { label: `${whole ? "" : "Parte de "}${monthLower(c.period)}`, cents: a.cents };
    }),
    creditCents: amountCents - used,
    statusAfter: apartmentStatus(charges, payments, today),
  };
}
