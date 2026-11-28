import { firstDay, lastDay, periodOf, type IsoDate, type Period } from "./dates";
import { allocate, type Charge, type Payment } from "./ledger";
import { sum, type Cents } from "./money";

export interface Expense {
  id: number;
  spentOn: IsoDate;
  categoryId: number;
  amountCents: Cents;
}

export interface MonthlyReport {
  period: Period;
  /** Payments and expenses are counted up to this day: the month's end, or today for the current month. */
  asOf: IsoDate;
  fondosInicioCents: Cents;
  cuotasPagadasCents: Cents;
  gastosCents: Cents;
  gastosPorCategoria: Map<number, Cents>;
  fondosDisponiblesCents: Cents;
  cuotasMesNoPagadasCents: Cents;
  cuotasAnterioresNoPagadasCents: Cents;
}

export interface ReportInput {
  openingBalanceCents: Cents;
  charges: readonly Charge[];
  payments: readonly Payment[];
  expenses: readonly Expense[];
}

/**
 * The monthly report, cash basis, line for line as the Sheet's "Resumen":
 *   Fondos a inicio de mes  = opening balance + payments before the month − expenses before the month
 *   Fondos disponibles      = inicio + payments in the month − expenses in the month
 * Unpaid amounts come from applying payments to charges (ledger.ts) as of `asOf`.
 * Callers pass non-voided rows only.
 */
export function monthlyReport(input: ReportInput, period: Period, today: IsoDate): MonthlyReport {
  const start = firstDay(period);
  const end = lastDay(period);
  const asOf = today < end ? today : end;

  const before = (d: IsoDate) => d < start;
  const within = (d: IsoDate) => d >= start && d <= asOf;

  const fondosInicioCents =
    input.openingBalanceCents +
    sum(input.payments.filter((p) => before(p.paidOn)).map((p) => p.amountCents)) -
    sum(input.expenses.filter((e) => before(e.spentOn)).map((e) => e.amountCents));

  const cuotasPagadasCents = sum(input.payments.filter((p) => within(p.paidOn)).map((p) => p.amountCents));
  const monthExpenses = input.expenses.filter((e) => within(e.spentOn));
  const gastosCents = sum(monthExpenses.map((e) => e.amountCents));
  const gastosPorCategoria = new Map<number, Cents>();
  for (const e of monthExpenses) {
    gastosPorCategoria.set(e.categoryId, (gastosPorCategoria.get(e.categoryId) ?? 0) + e.amountCents);
  }

  let cuotasMesNoPagadasCents = 0;
  let cuotasAnterioresNoPagadasCents = 0;
  const apartmentIds = new Set(input.charges.map((c) => c.apartmentId));
  for (const id of apartmentIds) {
    const ledger = allocate(
      input.charges.filter((c) => c.apartmentId === id && c.period <= period),
      input.payments.filter((p) => p.apartmentId === id && p.paidOn <= asOf),
    );
    for (const b of ledger.charges) {
      if (b.charge.period === period) cuotasMesNoPagadasCents += b.remainingCents;
      else cuotasAnterioresNoPagadasCents += b.remainingCents;
    }
  }

  return {
    period,
    asOf,
    fondosInicioCents,
    cuotasPagadasCents,
    gastosCents,
    gastosPorCategoria,
    fondosDisponiblesCents: fondosInicioCents + cuotasPagadasCents - gastosCents,
    cuotasMesNoPagadasCents,
    cuotasAnterioresNoPagadasCents,
  };
}

/** The period whose report to show by default: the current one. */
export function currentPeriod(today: IsoDate): Period {
  return periodOf(today);
}
