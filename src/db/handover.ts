import type { HandoverDraftInput, SubstituteInput } from "../domain/forms";
import { FormError } from "../domain/forms";
import { estimateCustody, HandoverError, nextStatus, type Custody, type HandoverAction, type HandoverStatus, type Movement } from "../domain/handover";
import type { Role } from "../domain/roles";
import { audit } from "./admin";
import type { Viewer } from "./session";

type R = Record<string, unknown>;
const rows = (r: D1Result | undefined) => (r?.results ?? []) as R[];
const str = (v: unknown) => (v === null || v === undefined ? null : String(v));

export interface HandoverRow {
  id: number;
  status: HandoverStatus;
  fromTermId: number;
  fromEmail: string;
  fromName: string;
  fromApartmentLabel: string;
  toEmail: string;
  toName: string;
  toApartmentId: number;
  toApartmentLabel: string;
  expectedFundsCents: number;
  cashCents: number;
  transferCents: number;
  differenceNote: string | null;
  itemsNote: string | null;
  createdBy: string;
  createdAt: string;
  sentAt: string | null;
  completedAt: string | null;
  completedBy: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
}

const SELECT = `
  SELECT h.*, t.user_email AS from_email, fu.name AS from_name, fa.label AS from_label,
         tu.name AS to_name, ta.label AS to_label
    FROM handovers h
    JOIN admin_terms t ON t.id = h.from_term_id
    JOIN users fu ON fu.email = t.user_email
    JOIN apartments fa ON fa.id = t.apartment_id
    JOIN users tu ON tu.email = h.to_user_email
    JOIN apartments ta ON ta.id = h.to_apartment_id`;

const toRow = (r: R): HandoverRow => ({
  id: Number(r.id),
  status: r.status as HandoverStatus,
  fromTermId: Number(r.from_term_id),
  fromEmail: String(r.from_email),
  fromName: String(r.from_name),
  fromApartmentLabel: String(r.from_label),
  toEmail: String(r.to_user_email),
  toName: String(r.to_name),
  toApartmentId: Number(r.to_apartment_id),
  toApartmentLabel: String(r.to_label),
  expectedFundsCents: Number(r.expected_funds_cents),
  cashCents: Number(r.cash_cents),
  transferCents: Number(r.transfer_cents),
  differenceNote: str(r.difference_note),
  itemsNote: str(r.items_note),
  createdBy: String(r.created_by),
  createdAt: String(r.created_at),
  sentAt: str(r.sent_at),
  completedAt: str(r.completed_at),
  completedBy: str(r.completed_by),
  cancelledAt: str(r.cancelled_at),
  cancelReason: str(r.cancel_reason),
});

export interface OpenTermRow {
  id: number;
  apartmentLabel: string;
  userEmail: string;
  userName: string;
  startedAt: string;
  receivedCashCents: number;
  receivedTransferCents: number;
}

export interface HandoverState {
  openTerm: OpenTermRow | null;
  pending: HandoverRow | null;
  /** Why the incoming admin last sent the pending handover back, if they did. */
  lastRejection: { by: string; reason: string; at: string } | null;
  past: HandoverRow[];
  /** Active users with an apartment who could receive the administration. */
  candidates: { email: string; name: string; apartmentLabel: string }[];
  custody: Custody | null;
}

export async function loadHandoverState(db: D1Database): Promise<HandoverState> {
  const [term, pending, past, candidates] = await db.batch([
    db.prepare(
      `SELECT t.*, a.label, u.name FROM admin_terms t JOIN apartments a ON a.id = t.apartment_id JOIN users u ON u.email = t.user_email
        WHERE t.ended_at IS NULL LIMIT 1`,
    ),
    db.prepare(`${SELECT} WHERE h.status IN ('draft', 'sent') LIMIT 1`),
    db.prepare(`${SELECT} WHERE h.status = 'completed' ORDER BY h.completed_at DESC LIMIT 20`),
    db.prepare(
      `SELECT u.email, u.name, a.label FROM users u JOIN apartments a ON a.id = u.apartment_id
        WHERE u.active = 1 AND a.active = 1 ORDER BY a.number, u.name`,
    ),
  ]);
  const t = rows(term)[0];
  const openTerm: OpenTermRow | null = t
    ? {
        id: Number(t.id),
        apartmentLabel: String(t.label),
        userEmail: String(t.user_email),
        userName: String(t.name),
        startedAt: String(t.started_at),
        receivedCashCents: Number(t.received_cash_cents),
        receivedTransferCents: Number(t.received_transfer_cents),
      }
    : null;
  const p = rows(pending)[0];
  const pendingRow = p ? toRow(p) : null;

  let lastRejection: HandoverState["lastRejection"] = null;
  let custody: Custody | null = null;
  const [rejection, movements] = await Promise.all([
    pendingRow
      ? db
          .prepare(
            `SELECT user_email, after_json, at FROM audit_log
              WHERE entity = 'handovers' AND entity_id = ? AND action = 'reject' ORDER BY id DESC LIMIT 1`,
          )
          .bind(String(pendingRow.id))
          .first<R>()
      : null,
    openTerm
      ? db.batch([
          db.prepare("SELECT paid_on AS d, amount_cents, method FROM payments WHERE voided_at IS NULL AND paid_on >= ?").bind(openTerm.startedAt.slice(0, 10)),
          db.prepare("SELECT spent_on AS d, amount_cents, method FROM expenses WHERE voided_at IS NULL AND spent_on >= ?").bind(openTerm.startedAt.slice(0, 10)),
        ])
      : null,
  ]);
  if (rejection) {
    const after = JSON.parse(String(rejection.after_json ?? "{}")) as { reason?: string };
    lastRejection = { by: String(rejection.user_email), reason: after.reason ?? "", at: String(rejection.at) };
  }
  if (openTerm && movements) {
    const mv = (r: R): Movement => ({
      createdAt: String(r.d),
      amountCents: Number(r.amount_cents),
      method: r.method === "cash" || r.method === "transfer" ? r.method : null,
    });
    custody = estimateCustody(
      { startedAt: openTerm.startedAt.slice(0, 10), receivedCashCents: openTerm.receivedCashCents, receivedTransferCents: openTerm.receivedTransferCents },
      rows(movements[0]).map(mv),
      rows(movements[1]).map(mv),
    );
  }

  return {
    openTerm,
    pending: pendingRow,
    lastRejection,
    past: rows(past).map(toRow),
    candidates: rows(candidates)
      .filter((c) => !openTerm || String(c.email) !== openTerm.userEmail)
      .map((c) => ({ email: String(c.email), name: String(c.name), apartmentLabel: String(c.label) })),
    custody,
  };
}

const isConstraint = (e: unknown) => /constraint failed/i.test(String((e as Error)?.message ?? e));

/** Who may prepare, send or cancel: the admin holding the term, or a Superadmin acting for them. */
export const actsForOutgoing = (v: Viewer) => v.holdsTerm || v.role === "superadmin";

/** Creates the draft, or updates the pending draft. */
export async function saveHandoverDraft(db: D1Database, by: Viewer, state: HandoverState, input: HandoverDraftInput, expectedFundsCents: number) {
  if (!state.openTerm) throw new FormError("No hay un turno abierto. Un Superadmin debe registrar el primero en Usuarios.");
  if (!actsForOutgoing(by)) throw new FormError("Solo la administración saliente puede preparar la entrega.");
  const to = await db
    .prepare("SELECT apartment_id FROM users WHERE email = ? AND active = 1 AND apartment_id IS NOT NULL")
    .bind(input.toEmail)
    .first<{ apartment_id: number }>();
  if (!to) throw new FormError("Esa persona no tiene departamento asignado.");
  const h = state.pending;
  if (h && h.status !== "draft") throw new FormError("La entrega ya se envió: espera la confirmación o cancélala.");
  const values = [input.toEmail, Number(to.apartment_id), expectedFundsCents, input.cashCents, input.transferCents, input.differenceNote, input.itemsNote];
  try {
    if (!h) {
      const row = await db
        .prepare(
          `INSERT INTO handovers (to_user_email, to_apartment_id, expected_funds_cents, cash_cents, transfer_cents, difference_note, items_note, from_term_id, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
        )
        .bind(...values, state.openTerm.id, by.email)
        .first<{ id: number }>();
      await audit(db, by.email, "create", "handovers", String(row!.id), null, input).run();
      return Number(row!.id);
    }
    await db.batch([
      db
        .prepare(
          `UPDATE handovers SET to_user_email = ?, to_apartment_id = ?, expected_funds_cents = ?, cash_cents = ?, transfer_cents = ?,
                  difference_note = ?, items_note = ? WHERE id = ? AND status = 'draft'`,
        )
        .bind(...values, h.id),
      audit(db, by.email, "update", "handovers", String(h.id), h, input),
    ]);
    return h.id;
  } catch (e) {
    if (isConstraint(e)) throw new FormError("Ya hay otra entrega en curso.");
    throw e;
  }
}

function check(h: HandoverRow, action: HandoverAction, role: Role, expectedFundsCents = h.expectedFundsCents) {
  try {
    return nextStatus(
      {
        status: h.status,
        fromUserEmail: h.fromEmail,
        toUserEmail: h.toEmail,
        expectedFundsCents,
        cashCents: h.cashCents,
        transferCents: h.transferCents,
        differenceNote: h.differenceNote,
      },
      action,
      role,
    );
  } catch (e) {
    if (e instanceof HandoverError) throw new FormError(e.message);
    throw e;
  }
}

/**
 * The outgoing admin confirms they handed the money over. The expected
 * funds are taken again at this moment, and recording pauses from here.
 */
export async function sendHandover(db: D1Database, by: Viewer, h: HandoverRow, expectedFundsCents: number) {
  check(h, { kind: "send", by: by.email }, by.role, expectedFundsCents);
  const at = new Date().toISOString();
  await db.batch([
    db
      .prepare("UPDATE handovers SET status = 'sent', sent_at = ?, expected_funds_cents = ? WHERE id = ? AND status = 'draft'")
      .bind(at, expectedFundsCents, h.id),
    audit(db, by.email, "send", "handovers", String(h.id), { status: h.status }, { status: "sent", expectedFundsCents, cashCents: h.cashCents, transferCents: h.transferCents }),
  ]);
}

/**
 * The incoming admin confirms receipt: in one transaction the old term
 * ends, the new one starts with what was received, and substitutes granted
 * during the old term stop (the new admin can grant their own).
 */
export async function confirmHandover(db: D1Database, by: Viewer, h: HandoverRow) {
  check(h, { kind: "confirm", by: by.email }, by.role);
  const at = new Date().toISOString();
  await db.batch([
    db.prepare("UPDATE handovers SET status = 'completed', completed_at = ?, completed_by = ? WHERE id = ? AND status = 'sent'").bind(at, by.email, h.id),
    db.prepare("UPDATE admin_terms SET ended_at = ? WHERE id = ? AND ended_at IS NULL").bind(at, h.fromTermId),
    db
      .prepare(
        `INSERT INTO admin_terms (apartment_id, user_email, started_at, received_cash_cents, received_transfer_cents, handover_id)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(h.toApartmentId, h.toEmail, at, h.cashCents, h.transferCents, h.id),
    db.prepare("UPDATE substitutes SET revoked_at = ?, revoked_by = 'entrega' WHERE revoked_at IS NULL").bind(at),
    audit(db, by.email, "confirm", "handovers", String(h.id), { status: "sent" }, { status: "completed", newAdmin: h.toEmail }),
  ]);
}

/** The incoming admin disagrees: back to draft, with the reason for the outgoing admin to see. */
export async function rejectHandover(db: D1Database, by: Viewer, h: HandoverRow, reason: string) {
  check(h, { kind: "reject", by: by.email, reason }, by.role);
  await db.batch([
    db.prepare("UPDATE handovers SET status = 'draft', sent_at = NULL WHERE id = ? AND status = 'sent'").bind(h.id),
    audit(db, by.email, "reject", "handovers", String(h.id), { status: "sent" }, { status: "draft", reason }),
  ]);
}

export async function cancelHandover(db: D1Database, by: Viewer, h: HandoverRow, reason: string) {
  check(h, { kind: "cancel", by: by.email, reason }, by.role);
  const at = new Date().toISOString();
  await db.batch([
    db
      .prepare("UPDATE handovers SET status = 'cancelled', cancelled_at = ?, cancel_reason = ? WHERE id = ? AND status IN ('draft', 'sent')")
      .bind(at, reason, h.id),
    audit(db, by.email, "cancel", "handovers", String(h.id), { status: h.status }, { status: "cancelled", reason }),
  ]);
}

// --------------------------------------------------------- substitutes

export interface SubstituteRow {
  id: number;
  userEmail: string;
  userName: string;
  grantedBy: string;
  startsOn: string;
  endsOn: string | null;
  reason: string;
}

/** Substitutes not revoked and not finished yet (current and upcoming). */
export async function loadSubstitutes(db: D1Database, today: string): Promise<SubstituteRow[]> {
  const { results } = await db
    .prepare(
      `SELECT s.*, u.name FROM substitutes s JOIN users u ON u.email = s.user_email
        WHERE s.revoked_at IS NULL AND (s.ends_on IS NULL OR s.ends_on >= ?) ORDER BY s.starts_on`,
    )
    .bind(today)
    .all<R>();
  return results.map((s) => ({
    id: Number(s.id),
    userEmail: String(s.user_email),
    userName: String(s.name),
    grantedBy: String(s.granted_by),
    startsOn: String(s.starts_on),
    endsOn: str(s.ends_on),
    reason: String(s.reason),
  }));
}

export async function grantSubstitute(db: D1Database, by: Viewer, s: SubstituteInput) {
  const row = await db
    .prepare("INSERT INTO substitutes (user_email, granted_by, starts_on, ends_on, reason) VALUES (?, ?, ?, ?, ?) RETURNING id")
    .bind(s.userEmail, by.email, s.startsOn, s.endsOn, s.reason)
    .first<{ id: number }>();
  await audit(db, by.email, "create", "substitutes", String(row!.id), null, s).run();
}

export async function revokeSubstitute(db: D1Database, by: Viewer, id: number) {
  const at = new Date().toISOString();
  const res = await db.batch([
    db.prepare("UPDATE substitutes SET revoked_at = ?, revoked_by = ? WHERE id = ? AND revoked_at IS NULL").bind(at, by.email, id),
    audit(db, by.email, "revoke", "substitutes", String(id), null, { revokedAt: at }),
  ]);
  if ((res[0]?.meta.changes ?? 0) === 0) throw new FormError("Esa suplencia ya no está activa.");
}
