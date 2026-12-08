import type { IsoDate } from "../domain/dates";
import { lastDay, periodOf } from "../domain/dates";
import type { ApartmentStatus } from "../domain/ledger";
import { formatCents, type Cents } from "../domain/money";
import type { Notice } from "../domain/notify";
import { dayShort, monthName } from "./format";

/** The words of the neighbours' notifications: their fee, and their payments. Each opens their apartment's page. */

const aptUrl = (number: number) => `/app/deptos/${number}`;

/** Where an apartment stands, in one sentence. */
export function standing(label: string, s: ApartmentStatus, today: IsoDate): string {
  switch (s.kind) {
    case "al-corriente":
      return `${label} queda al corriente.`;
    case "saldo-a-favor":
      return `${label} queda al corriente, con ${formatCents(s.creditCents)} a favor.`;
    case "mes-en-curso":
      return `${label}: faltan ${formatCents(s.owedCents)} de la cuota de ${monthName(periodOf(today))}.`;
    case "con-adeudos":
      return `${label} debe ${formatCents(s.owedCents)} (${s.months} ${s.months === 1 ? "mes" : "meses"}).`;
  }
}

/** The 15th, 20th, 25th or last day, for an apartment that still owes. Null if it doesn't. */
export function feeReminder(apt: { number: number; label: string }, s: ApartmentStatus, today: IsoDate): Notice | null {
  const due = lastDay(periodOf(today));
  const when = today === due ? "vence hoy" : `vence el ${dayShort(due)}`;
  const base = { url: aptUrl(apt.number), tag: "cuota" };
  if (s.kind === "mes-en-curso") {
    return s.partial
      ? { ...base, title: `${apt.label}: falta parte de tu cuota de ${monthName(periodOf(today))}`, body: `Faltan ${formatCents(s.owedCents)} · ${when}.` }
      : { ...base, title: `${apt.label}: falta tu cuota de ${monthName(periodOf(today))}`, body: `${formatCents(s.owedCents)} · ${when}.` };
  }
  if (s.kind === "con-adeudos") {
    return {
      ...base,
      title: `${apt.label} debe ${formatCents(s.owedCents)} (${s.months} ${s.months === 1 ? "mes" : "meses"})`,
      body: `Desde ${monthName(s.oldestPeriod)}. Toca para ver el detalle.`,
    };
  }
  return null;
}

/** Right after a fee payment is recorded, to everyone in that apartment. */
export function paymentRecorded(apt: { number: number; label: string }, amount: Cents, paidOn: IsoDate, s: ApartmentStatus, today: IsoDate): Notice {
  return {
    title: `Se registró tu pago de ${formatCents(amount)} (${dayShort(paidOn)})`,
    body: standing(apt.label, s, today),
    url: aptUrl(apt.number),
    tag: `pago-${apt.number}-${paidOn}-${amount}`,
  };
}

/** When a fee payment is voided: their confirmation no longer counts. */
export function paymentVoided(apt: { number: number; label: string }, amount: Cents, paidOn: IsoDate, s: ApartmentStatus, today: IsoDate): Notice {
  return {
    title: `Se anuló un pago de ${formatCents(amount)} (${dayShort(paidOn)})`,
    body: `${standing(apt.label, s, today).replace(" queda ", " está ")} Si tienes dudas, pregunta a la administración.`,
    url: aptUrl(apt.number),
    tag: `anulado-${apt.number}-${paidOn}-${amount}`,
  };
}
