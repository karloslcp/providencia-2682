import { effectiveRole, type Role } from "../domain/roles";
import type { IsoDate } from "../domain/dates";

export interface Viewer {
  email: string;
  name: string;
  apartmentId: number | null;
  role: Role;
  /** True while the open term belongs to this person. */
  holdsTerm: boolean;
  /** A handover is waiting for the incoming admin: recording is paused. */
  handoverPending: boolean;
  /** A handover sent to this person, waiting for them to confirm receipt. */
  handoverToConfirm: boolean;
}

/** Who this email is in the app today, or null if they have no active account. */
export async function loadViewer(db: D1Database, email: string, today: IsoDate): Promise<Viewer | null> {
  const [user, term, subs, handover] = await db.batch([
    db.prepare("SELECT email, name, apartment_id, base_role, active FROM users WHERE email = ? COLLATE NOCASE").bind(email),
    db.prepare("SELECT user_email FROM admin_terms WHERE ended_at IS NULL LIMIT 1"),
    db.prepare("SELECT user_email, starts_on, ends_on, revoked_at FROM substitutes WHERE user_email = ? COLLATE NOCASE").bind(email),
    db.prepare("SELECT to_user_email FROM handovers WHERE status = 'sent' LIMIT 1"),
  ]);
  type R = Record<string, unknown>;
  const u = (user?.results?.[0] ?? null) as R | null;
  if (!u) return null;
  const openTerm = (term?.results?.[0] ?? null) as R | null;
  const role = effectiveRole(
    { email: String(u.email), baseRole: u.base_role === "superadmin" ? "superadmin" : "vecino", active: Number(u.active) === 1 },
    openTerm ? { userEmail: String(openTerm.user_email) } : null,
    ((subs?.results ?? []) as R[]).map((s) => ({
      userEmail: String(s.user_email),
      startsOn: String(s.starts_on),
      endsOn: s.ends_on === null ? null : String(s.ends_on),
      revokedAt: s.revoked_at === null ? null : String(s.revoked_at),
    })),
    today,
  );
  if (!role) return null;
  return {
    email: String(u.email),
    name: String(u.name),
    apartmentId: u.apartment_id === null ? null : Number(u.apartment_id),
    role,
    holdsTerm: !!openTerm && String(openTerm.user_email).toLowerCase() === String(u.email).toLowerCase(),
    handoverPending: (handover?.results?.length ?? 0) > 0,
    handoverToConfirm:
      String(((handover?.results?.[0] ?? {}) as R).to_user_email ?? "").toLowerCase() === String(u.email).toLowerCase(),
  };
}
