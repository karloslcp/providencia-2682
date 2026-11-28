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

export interface RoleGrant {
  userEmail: string;
  role: "administracion";
  startsOn: IsoDate;
  /** Inclusive. */
  endsOn: IsoDate;
  revokedAt: string | null;
}

/**
 * The role a logged-in user has today. Edit rights come only from a grant
 * covering today (a building-admin term or a substitute), so they lapse on
 * their own. Unknown or inactive users get no access, even if Cloudflare
 * Access let them through.
 */
export function effectiveRole(user: UserRow | undefined, grants: readonly RoleGrant[], today: IsoDate): Role | null {
  if (!user || !user.active) return null;
  if (user.baseRole === "superadmin") return "superadmin";
  const email = user.email.toLowerCase();
  const editing = grants.some(
    (g) => g.userEmail.toLowerCase() === email && g.revokedAt === null && g.startsOn <= today && today <= g.endsOn,
  );
  return editing ? "administracion" : "vecino";
}
