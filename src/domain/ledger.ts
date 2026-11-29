import { periodOf, type IsoDate, type Period } from "./dates";
import type { Cents } from "./money";

export interface Charge {
  id: number;
  apartmentId: number;
  period: Period;
  kind: "monthly" | "extraordinary";
  amountCents: Cents;
}

export interface Payment {
  id: number;
  apartmentId: number;
  paidOn: IsoDate;
  amountCents: Cents;
}

export interface ChargeBalance {
  charge: Charge;
  paidCents: Cents;
  remainingCents: Cents;
}

export interface Allocation {
  paymentId: number;
  chargeId: number;
  cents: Cents;
}

export interface Ledger {
  charges: ChargeBalance[];
  allocations: Allocation[];
  /** Paid in advance: covers the next charges as they are created. */
  creditCents: Cents;
}

const byChargeOrder = (a: Charge, b: Charge) =>
  a.period.localeCompare(b.period) || (a.kind === b.kind ? 0 : a.kind === "monthly" ? -1 : 1) || a.id - b.id;

const byPaymentOrder = (a: Payment, b: Payment) => a.paidOn.localeCompare(b.paidOn) || a.id - b.id;

/**
 * Applies one apartment's payments, in date order, to its charges, oldest
 * first. A partial payment covers part of a charge; the next payment
 * finishes it before moving on. Whatever is left over is credit.
 *
 * Computed on every read instead of stored, so editing or voiding an old
 * payment can never leave a stale link behind. Callers pass non-voided rows.
 */
export function allocate(charges: readonly Charge[], payments: readonly Payment[]): Ledger {
  const balances: ChargeBalance[] = [...charges]
    .sort(byChargeOrder)
    .map((charge) => ({ charge, paidCents: 0, remainingCents: charge.amountCents }));
  const allocations: Allocation[] = [];
  let i = 0;
  let creditCents = 0;

  for (const payment of [...payments].sort(byPaymentOrder)) {
    let left = payment.amountCents;
    while (left > 0 && i < balances.length) {
      const b = balances[i]!;
      const cents = Math.min(left, b.remainingCents);
      b.paidCents += cents;
      b.remainingCents -= cents;
      left -= cents;
      allocations.push({ paymentId: payment.id, chargeId: b.charge.id, cents });
      if (b.remainingCents === 0) i++;
    }
    creditCents += left;
  }
  return { charges: balances, allocations, creditCents };
}

export type ApartmentStatus =
  | { kind: "al-corriente" }
  | { kind: "saldo-a-favor"; creditCents: Cents }
  /** Only the current month is unpaid (fully or partly); due on its last day. */
  | { kind: "mes-en-curso"; owedCents: Cents; partial: boolean }
  /** Something from an earlier month is unpaid. */
  | { kind: "con-adeudos"; owedCents: Cents; months: number; oldestPeriod: Period };

/**
 * An apartment's status on a given day. Charges for later periods and
 * payments after that day are ignored, so the same function answers
 * "how did things stand on March 31?".
 */
export function apartmentStatus(charges: readonly Charge[], payments: readonly Payment[], on: IsoDate): ApartmentStatus {
  const current = periodOf(on);
  const ledger = allocate(
    charges.filter((c) => c.period <= current),
    payments.filter((p) => p.paidOn <= on),
  );
  const unpaid = ledger.charges.filter((b) => b.remainingCents > 0);
  const owedCents = unpaid.reduce((s, b) => s + b.remainingCents, 0);
  const overdue = unpaid.filter((b) => b.charge.period < current);

  if (overdue.length > 0) {
    return {
      kind: "con-adeudos",
      owedCents,
      months: new Set(unpaid.map((b) => b.charge.period)).size,
      oldestPeriod: overdue[0]!.charge.period,
    };
  }
  if (unpaid.length > 0) {
    return { kind: "mes-en-curso", owedCents, partial: unpaid.some((b) => b.paidCents > 0) };
  }
  return ledger.creditCents > 0 ? { kind: "saldo-a-favor", creditCents: ledger.creditCents } : { kind: "al-corriente" };
}
