import { startOfDayIn, type IsoDate } from "./dates";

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
  /** When it was granted (to the second); older rows may not have it. */
  grantedAt?: string | null;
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
/** Who can turn notifications on: whoever administers (the bills), and anyone who lives in an apartment (their fee). */
export function canGetAvisos(v: { role: Role; apartmentId: number | null }): boolean {
  return canRecord(v.role, false) || v.apartmentId !== null;
}

export function canRecord(role: Role | null, handoverAwaitingConfirmation: boolean): boolean {
  return role !== null && atLeast(role, "administracion") && !handoverAwaitingConfirmation;
}

/**
 * When this person's current recording rights began, as an ISO instant: the
 * start of the term they hold, or of the substitution covering today. Null if
 * they can't record. Superadmins aren't limited, so this isn't used for them.
 */
export function rightsSince(
  email: string,
  openTerm: { userEmail: string; startedAt: string } | null,
  substitutes: readonly Substitute[],
  today: IsoDate,
  timeZone: string,
): string | null {
  if (openTerm && same(openTerm.userEmail, email)) return openTerm.startedAt;
  // From the later of the day it starts and the moment it was granted: a
  // substitution granted at 3 pm to start today covers records from 3 pm on.
  const covering = substitutes
    .filter((s) => same(s.userEmail, email) && s.revokedAt === null && s.startsOn <= today && (s.endsOn === null || today <= s.endsOn))
    .map((s) => {
      const dayStart = startOfDayIn(timeZone, s.startsOn);
      return s.grantedAt && s.grantedAt > dayStart ? s.grantedAt : dayStart;
    })
    .sort();
  return covering.length ? covering[0]! : null;
}

/**
 * Who may void a payment or expense, or add receipts to one: a Superadmin, or
 * the person who recorded it, if they recorded it during the term or
 * substitution they're in now. When that ends, what they recorded is locked
 * for everyone but a Superadmin, them included, even if they come back later.
 */
export function canChangeRecord(
  viewer: { email: string; role: Role | null; handoverPending: boolean; rightsSince: string | null },
  record: { recordedBy: string; createdAt: string },
): boolean {
  if (!canRecord(viewer.role, viewer.handoverPending)) return false;
  if (viewer.role === "superadmin") return true;
  return same(record.recordedBy.trim(), viewer.email.trim()) && viewer.rightsSince !== null && record.createdAt >= viewer.rightsSince;
}

export const LOCKED_RECORD = "Solo quien lo registró, durante su mismo turno, o un Superadmin puede anularlo o agregarle comprobantes.";
