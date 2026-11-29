import type { Viewer } from "./session";

/** Every change goes to the audit log, in the same batch as the change itself. */
export function audit(db: D1Database, by: string, action: string, entity: string, entityId: string, before: unknown, after: unknown) {
  return db
    .prepare("INSERT INTO audit_log (user_email, action, entity, entity_id, before_json, after_json) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(by, action, entity, entityId, before === null ? null : JSON.stringify(before), after === null ? null : JSON.stringify(after));
}

export class AdminError extends Error {}

export interface UserRow {
  email: string;
  name: string;
  apartmentId: number | null;
  baseRole: "vecino" | "superadmin";
  active: boolean;
}

export interface AdminState {
  users: UserRow[];
  apartments: { id: number; label: string; tenantName: string | null }[];
  openTerm: { id: number; apartmentLabel: string; userEmail: string; userName: string; startedAt: string } | null;
  termsCount: number;
  termEndMonth: number | null;
  substitutes: { id: number; userEmail: string; startsOn: string; endsOn: string | null; reason: string }[];
}

export async function loadAdminState(db: D1Database): Promise<AdminState> {
  const [users, apartments, term, count, settings, subs] = await db.batch([
    db.prepare("SELECT email, name, apartment_id, base_role, active FROM users ORDER BY active DESC, name"),
    db.prepare("SELECT id, label, tenant_name FROM apartments WHERE active = 1 ORDER BY number"),
    db.prepare(
      `SELECT t.id, a.label, t.user_email, u.name, t.started_at FROM admin_terms t
         JOIN apartments a ON a.id = t.apartment_id JOIN users u ON u.email = t.user_email
        WHERE t.ended_at IS NULL LIMIT 1`,
    ),
    db.prepare("SELECT count(*) AS n FROM admin_terms"),
    db.prepare("SELECT term_end_month FROM settings WHERE id = 1"),
    db.prepare("SELECT id, user_email, starts_on, ends_on, reason FROM substitutes WHERE revoked_at IS NULL ORDER BY starts_on DESC"),
  ]);
  type R = Record<string, unknown>;
  const rows = (r: D1Result | undefined) => (r?.results ?? []) as R[];
  const t = rows(term)[0];
  const month = rows(settings)[0]?.term_end_month;
  return {
    users: rows(users).map((u) => ({
      email: String(u.email),
      name: String(u.name),
      apartmentId: u.apartment_id === null ? null : Number(u.apartment_id),
      baseRole: u.base_role === "superadmin" ? "superadmin" : "vecino",
      active: Number(u.active) === 1,
    })),
    apartments: rows(apartments).map((a) => ({
      id: Number(a.id),
      label: String(a.label),
      tenantName: a.tenant_name === null ? null : String(a.tenant_name),
    })),
    openTerm: t
      ? { id: Number(t.id), apartmentLabel: String(t.label), userEmail: String(t.user_email), userName: String(t.name), startedAt: String(t.started_at) }
      : null,
    termsCount: Number(rows(count)[0]?.n ?? 0),
    termEndMonth: month === null || month === undefined ? null : Number(month),
    substitutes: rows(subs).map((s) => ({
      id: Number(s.id),
      userEmail: String(s.user_email),
      startsOn: String(s.starts_on),
      endsOn: s.ends_on === null ? null : String(s.ends_on),
      reason: String(s.reason),
    })),
  };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function cleanEmail(input: string): string {
  const email = input.trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 254) throw new AdminError("Ese correo no parece válido.");
  return email;
}

function cleanName(input: string): string {
  const name = input.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 80) throw new AdminError("Escribe un nombre de 2 a 80 caracteres.");
  return name;
}

function apartmentIdOrNull(input: string, state: AdminState): number | null {
  if (!input) return null;
  const id = Number(input);
  if (!state.apartments.some((a) => a.id === id)) throw new AdminError("Ese departamento no existe.");
  return id;
}

export async function addUser(db: D1Database, by: Viewer, form: { email: string; name: string; apartmentId: string; role: string }) {
  const state = await loadAdminState(db);
  const user: UserRow = {
    email: cleanEmail(form.email),
    name: cleanName(form.name),
    apartmentId: apartmentIdOrNull(form.apartmentId, state),
    baseRole: form.role === "superadmin" ? "superadmin" : "vecino",
    active: true,
  };
  if (state.users.some((u) => u.email === user.email)) throw new AdminError("Ese correo ya tiene cuenta.");
  await db.batch([
    db
      .prepare("INSERT INTO users (email, name, apartment_id, base_role, active) VALUES (?, ?, ?, ?, 1)")
      .bind(user.email, user.name, user.apartmentId, user.baseRole),
    audit(db, by.email, "create", "users", user.email, null, user),
  ]);
}

export async function updateUser(
  db: D1Database,
  by: Viewer,
  email: string,
  form: { name: string; apartmentId: string; role: string; active: string },
) {
  const state = await loadAdminState(db);
  const before = state.users.find((u) => u.email === email.toLowerCase());
  if (!before) throw new AdminError("Ese usuario no existe.");
  const after: UserRow = {
    email: before.email,
    name: cleanName(form.name),
    apartmentId: apartmentIdOrNull(form.apartmentId, state),
    baseRole: form.role === "superadmin" ? "superadmin" : "vecino",
    active: form.active === "1",
  };
  const superadminsLeft = state.users.filter((u) => u.active && u.baseRole === "superadmin" && u.email !== after.email).length;
  if ((!after.active || after.baseRole !== "superadmin") && before.baseRole === "superadmin" && before.active && superadminsLeft === 0) {
    throw new AdminError("Debe quedar al menos un Superadmin activo.");
  }
  if (!after.active && state.openTerm?.userEmail === after.email) {
    throw new AdminError("No puedes desactivar a quien administra el edificio. Primero haz la entrega.");
  }
  await db.batch([
    db
      .prepare("UPDATE users SET name = ?, apartment_id = ?, base_role = ?, active = ? WHERE email = ?")
      .bind(after.name, after.apartmentId, after.baseRole, after.active ? 1 : 0, after.email),
    audit(db, by.email, "update", "users", after.email, before, after),
  ]);
}

export async function setTenantNames(db: D1Database, by: Viewer, names: Map<number, string>) {
  const state = await loadAdminState(db);
  const changes = state.apartments
    .filter((a) => names.has(a.id))
    .map((a) => ({ a, name: names.get(a.id)!.trim().replace(/\s+/g, " ").slice(0, 120) || null }))
    .filter(({ a, name }) => (a.tenantName ?? null) !== name);
  if (changes.length === 0) return;
  await db.batch(
    changes.flatMap(({ a, name }) => [
      db.prepare("UPDATE apartments SET tenant_name = ? WHERE id = ?").bind(name, a.id),
      audit(db, by.email, "update", "apartments", String(a.id), { tenantName: a.tenantName }, { tenantName: name }),
    ]),
  );
}

export async function setTermEndMonth(db: D1Database, by: Viewer, input: string) {
  const month = input === "" ? null : Number(input);
  if (month !== null && !(Number.isInteger(month) && month >= 1 && month <= 12)) throw new AdminError("Elige un mes.");
  const state = await loadAdminState(db);
  await db.batch([
    db.prepare("UPDATE settings SET term_end_month = ? WHERE id = 1").bind(month),
    audit(db, by.email, "update", "settings", "term_end_month", state.termEndMonth, month),
  ]);
}

/**
 * The very first term: there is no previous admin in the app to hand over,
 * so a Superadmin records who administers today and what they hold.
 * Every later term starts through a handover.
 */
export async function createFirstTerm(
  db: D1Database,
  by: Viewer,
  form: { userEmail: string; cashCents: number; transferCents: number; startedAt: string },
) {
  const state = await loadAdminState(db);
  if (state.termsCount > 0) throw new AdminError("Ya hay turnos registrados: el siguiente empieza con una entrega.");
  const user = state.users.find((u) => u.email === form.userEmail.toLowerCase() && u.active);
  if (!user) throw new AdminError("Elige a un usuario activo.");
  if (user.apartmentId === null) throw new AdminError("Esa persona no tiene departamento asignado.");
  if (![form.cashCents, form.transferCents].every((c) => Number.isInteger(c) && c >= 0)) throw new AdminError("Los montos deben ser cero o más.");
  const term = {
    apartmentId: user.apartmentId,
    userEmail: user.email,
    startedAt: form.startedAt,
    receivedCashCents: form.cashCents,
    receivedTransferCents: form.transferCents,
  };
  await db.batch([
    db
      .prepare(
        "INSERT INTO admin_terms (apartment_id, user_email, started_at, received_cash_cents, received_transfer_cents) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(term.apartmentId, term.userEmail, term.startedAt, term.receivedCashCents, term.receivedTransferCents),
    audit(db, by.email, "create", "admin_terms", "first", null, term),
  ]);
}
