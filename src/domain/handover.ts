import { addMonths, daysBetween, lastDay, type IsoDate } from "./dates";
import type { Cents } from "./money";
import type { Role } from "./roles";

/**
 * The passing of the torch between building admins:
 *
 *   draft ──send──▶ sent ──confirm──▶ completed
 *     ▲               │
 *     └────reject─────┘        draft / sent ──cancel──▶ cancelled
 *
 * The outgoing admin prepares the handover (funds in cash and by transfer,
 * plus anything else handed over) and confirms delivery ("send"). The
 * incoming admin then confirms receipt; at that moment the outgoing term
 * ends and the incoming one starts. If the incoming admin disagrees, they
 * reject it with a reason and it goes back to draft.
 */
export type HandoverStatus = "draft" | "sent" | "completed" | "cancelled";

export interface Handover {
  status: HandoverStatus;
  fromUserEmail: string;
  toUserEmail: string;
  /** The app's available funds when the handover was sent. */
  expectedFundsCents: Cents;
  /** What was handed over. Where the admin keeps it (cash, bank) is up to them. */
  amountCents: Cents;
  differenceNote: string | null;
}

export type HandoverAction =
  | { kind: "send"; by: string }
  | { kind: "confirm"; by: string }
  | { kind: "reject"; by: string; reason: string }
  | { kind: "cancel"; by: string; reason: string };

export class HandoverError extends Error {}

/** Handed over minus expected: negative means less money than the records say. */
export function differenceCents(h: Pick<Handover, "expectedFundsCents" | "amountCents">): Cents {
  return h.amountCents - h.expectedFundsCents;
}

const MIN_NOTE = 5;
const hasText = (s: string | null | undefined) => (s ?? "").trim().length >= MIN_NOTE;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * The status a handover moves to, or a HandoverError explaining why the
 * action isn't allowed. A Superadmin may act for the outgoing admin (who
 * may have moved out) but never confirms receipt for the incoming one:
 * that acknowledgement has to be theirs.
 */
export function nextStatus(h: Handover, action: HandoverAction, actorRole: Role): HandoverStatus {
  const isOutgoing = same(action.by, h.fromUserEmail);
  const isIncoming = same(action.by, h.toUserEmail);
  const superadmin = actorRole === "superadmin";

  switch (action.kind) {
    case "send":
      if (h.status !== "draft") throw new HandoverError("Solo se puede enviar un traspaso en borrador.");
      if (!isOutgoing && !superadmin) throw new HandoverError("Solo la administración saliente puede enviar el traspaso.");
      if (!Number.isInteger(h.amountCents) || h.amountCents < 0) {
        throw new HandoverError("El monto debe ser cero o más.");
      }
      if (differenceCents(h) !== 0 && !hasText(h.differenceNote)) {
        throw new HandoverError("Lo entregado no coincide con los fondos: explica la diferencia.");
      }
      return "sent";

    case "confirm":
      if (h.status !== "sent") throw new HandoverError("El traspaso todavía no se ha enviado.");
      if (!isIncoming) throw new HandoverError("Solo quien recibe la administración puede confirmar el traspaso.");
      return "completed";

    case "reject":
      if (h.status !== "sent") throw new HandoverError("Solo se puede regresar un traspaso enviado.");
      if (!isIncoming) throw new HandoverError("Solo quien recibe la administración puede regresar el traspaso.");
      if (!hasText(action.reason)) throw new HandoverError("Explica por qué no estás de acuerdo.");
      return "draft";

    case "cancel":
      if (h.status !== "draft" && h.status !== "sent") throw new HandoverError("Este traspaso ya terminó.");
      if (!isOutgoing && !superadmin) throw new HandoverError("Solo la administración saliente puede cancelar el traspaso.");
      if (!hasText(action.reason)) throw new HandoverError("Indica el motivo de la cancelación.");
      return "cancelled";
  }
}

export interface TermEndNotice {
  /** The general end date: the last day of the configured month. */
  endsOn: IsoDate;
  /** Negative once that date has passed without a handover. */
  daysLeft: number;
}

/**
 * When the current term is expected to end, from the general month set by
 * a Superadmin (e.g. November). It's the first end of that month at least
 * six months after the term started, so a handover made late, in December,
 * still points at next November rather than at the one just gone.
 * Returns the notice once fewer than `warnDays` remain (and keeps returning
 * it, with negative days, after the date passes); null before that or if no
 * month is set.
 */
export function termEndNotice(
  termEndMonth: number | null,
  termStartedOn: IsoDate,
  today: IsoDate,
  warnDays = 30,
): TermEndNotice | null {
  if (termEndMonth === null) return null;
  const earliest = addMonths(termStartedOn, 6, 1).slice(0, 7);
  let year = Number(earliest.slice(0, 4));
  const month = String(termEndMonth).padStart(2, "0");
  if (`${year}-${month}` < earliest) year++;
  const endsOn = lastDay(`${year}-${month}`);
  const daysLeft = daysBetween(today, endsOn);
  return daysLeft <= warnDays ? { endsOn, daysLeft } : null;
}

