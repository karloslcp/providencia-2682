import type { IsoDate } from "./dates";

export type Role = "publico" | "vecino" | "administracion" | "superadmin";

const RANK: Record<Role, number> = { publico: 0, vecino: 1, administracion: 2, superadmin: 3 };

export function atLeast(role: Role, required: Role): boolean {
  return RANK[role] >= RANK[required];
}

export interface UserRow {
  email: string;
  baseRole: "vecino" | "superadmin";
  active: boolean;
}

/** The open building-admin term: whoever holds it can record. */
export interface OpenTerm {
  userEmail: string;
}

/** Someone covering the admin, granted by hand. */
export interface Substitute {
  userEmail: string;
  startsOn: IsoDate;
  /** Inclusive; null until revoked. */
  endsOn: IsoDate | null;
  revokedAt: string | null;
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * The role a logged-in user has today. Edit rights never come from a date
 * alone: only from holding the open term (which changes hands through a
 * handover) or from a substitute grant someone created by hand.
 * Unknown or inactive users get no access, even if Cloudflare Access let
 * them through.
 */
export function effectiveRole(
  user: UserRow | undefined,
  openTerm: OpenTerm | null,
  substitutes: readonly Substitute[],
  today: IsoDate,
): Role | null {
  if (!user || !user.active) return null;
  if (user.baseRole === "superadmin") return "superadmin";
  if (openTerm && same(openTerm.userEmail, user.email)) return "administracion";
  const covering = substitutes.some(
    (s) =>
      same(s.userEmail, user.email) &&
      s.revokedAt === null &&
      s.startsOn <= today &&
      (s.endsOn === null || today <= s.endsOn),
  );
  return covering ? "administracion" : "vecino";
}

/**
 * Whether this role may record payments and expenses right now. Recording
 * pauses while a handover waits for the incoming admin's confirmation, so
 * the funds being handed over can't change under it.
 */
export function canRecord(role: Role | null, handoverAwaitingConfirmation: boolean): boolean {
  return role !== null && atLeast(role, "administracion") && !handoverAwaitingConfirmation;
}

/**
 * Who may void a payment or expense, or add receipts to one: the person who
 * recorded it (while they can record), or a Superadmin. When an admin's term
 * or a substitution ends, what they recorded stays exactly as it is; the next
 * admin can't change it either.
 */
export function canChangeRecord(viewer: { email: string; role: Role | null; handoverPending: boolean }, recordedBy: string): boolean {
  if (!canRecord(viewer.role, viewer.handoverPending)) return false;
  return viewer.role === "superadmin" || recordedBy.trim().toLowerCase() === viewer.email.trim().toLowerCase();
}

export const LOCKED_RECORD = "Solo quien lo registró o un Superadmin puede anularlo o agregarle comprobantes.";
