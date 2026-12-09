import type { IsoDate } from "../domain/dates";
import { lastDay, periodOf } from "../domain/dates";
import type { ApartmentStatus } from "../domain/ledger";
import { formatCents, type Cents } from "../domain/money";
import { BILLS_URL, type Notice, type Reminder } from "../domain/notify";
import { dayShort, monthName } from "./format";

/**
 * The words of every notification. Phones show web notifications in two
 * lines, and Chrome adds the site's address next to the title, which it
 * won't let a site remove. So:
 * - the title is short and says what kind of notice it is ("Por pagar",
 *   "Tu cuota", "Pago registrado"), since collapsed only its first word or
 *   two show;
 * - the body starts with the facts (when, what, how much), since that's the
 *   line that's readable collapsed; anything extra goes at the end.
 * A bill's title says what kind of reminder it is and to whom ("Próximo
 * pago a CFE", "Hoy vence pago a CFE", "Pago atrasado a CFE"; expanded,
 * phones give the title two lines), the body when, what for and how much.
 * They only go to admins, so the payee's name is fine.
 */

const aptUrl = (number: number) => `/app/deptos/${number}`;
const money = (cents: Cents | null) => (cents === null ? "" : ` · ${formatCents(cents)}`);

/** "Hoy", "Mañana", "El 10 dic", "Hace 3 días": when a bill is or was due. */
function billWhen(days: number, dueOn: IsoDate): string {
  if (days === 0) return "Vence hoy";
  if (days === 1) return "Vence mañana";
  if (days > 1) return `Vence el ${dayShort(dueOn)}`;
  return `Atrasado ${-days} ${days === -1 ? "día" : "días"}`;
}

function billTitle(days: number, payee: string): string {
  if (days > 0) return `Próximo pago a ${payee}`;
  if (days === 0) return `Hoy vence pago a ${payee}`;
  return `Pago atrasado a ${payee}`;
}

/** The admins' one notification of the day: one bill, or a short list. expected: the amount, when it's known. */
export function billsNotice(reminders: readonly Reminder[], expected: (billId: number) => Cents | null): Notice | null {
  if (reminders.length === 0) return null;
  if (reminders.length === 1) {
    const r = reminders[0]!;
    return {
      title: billTitle(r.days, r.bill.payeeName),
      body: `${billWhen(r.days, r.bill.nextDueOn)}: ${r.bill.publicDescription}${money(expected(r.bill.id))}. Toca para registrarlo.`,
      url: BILLS_URL,
      tag: "por-pagar",
    };
  }
  return {
    title: `${reminders.length} pagos por hacer`,
    body: reminders
      .map((r) => `${billWhen(r.days, r.bill.nextDueOn)}: ${r.bill.payeeName} · ${r.bill.publicDescription}${money(expected(r.bill.id))}`)
      .join("\n"),
    url: BILLS_URL,
    tag: "por-pagar",
  };
}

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
  const base = { url: aptUrl(apt.number), tag: "cuota" };
  if (s.kind === "mes-en-curso") {
    const when = today === due ? "Vence hoy" : `Vence el ${dayShort(due)}`;
    return {
      ...base,
      title: "Tu cuota",
      body: `${when}: faltan ${formatCents(s.owedCents)} de ${monthName(periodOf(today))}. ${apt.label}.`,
    };
  }
  if (s.kind === "con-adeudos") {
    return {
      ...base,
      title: "Cuota atrasada",
      body: `${apt.label} debe ${formatCents(s.owedCents)} (${s.months} ${s.months === 1 ? "mes" : "meses"}), desde ${monthName(s.oldestPeriod)}.`,
    };
  }
  return null;
}

/** Right after a fee payment is recorded, to everyone in that apartment. */
export function paymentRecorded(apt: { number: number; label: string }, amount: Cents, paidOn: IsoDate, s: ApartmentStatus, today: IsoDate): Notice {
  return {
    title: "Pago registrado",
    body: `${formatCents(amount)} del ${dayShort(paidOn)}. ${standing(apt.label, s, today)}`,
    url: aptUrl(apt.number),
    tag: `pago-${apt.number}-${paidOn}-${amount}`,
  };
}

/** When a fee payment is voided: their confirmation no longer counts. */
export function paymentVoided(apt: { number: number; label: string }, amount: Cents, paidOn: IsoDate, s: ApartmentStatus, today: IsoDate): Notice {
  return {
    title: "Pago anulado",
    body: `${formatCents(amount)} del ${dayShort(paidOn)}. ${standing(apt.label, s, today).replace(" queda ", " está ")} Dudas: con la administración.`,
    url: aptUrl(apt.number),
    tag: `anulado-${apt.number}-${paidOn}-${amount}`,
  };
}

/** "Enviar aviso de prueba". */
export const testNotice = (url: string): Notice => ({
  title: "Avisos activados",
  body: "Así se verán tus avisos en este celular.",
  url,
  tag: "prueba",
});
