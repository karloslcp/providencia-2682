import type { IsoDate } from "../domain/dates";
import { apartmentStatus, type ApartmentStatus } from "../domain/ledger";
import { isFeeReminderDay, remindersFor, type Notice } from "../domain/notify";
import type { Cents } from "../domain/money";
import { canRecord } from "../domain/roles";
import { sendPush, type PushSubscriptionKeys, type Vapid } from "../push/webpush";
import { billsNotice, feeReminder, testNotice } from "../views/notices";
import { loadPublicData, type PublicData } from "./public";
import { loadRecurring } from "./recurring";
import { loadViewer } from "./session";

/**
 * Notifications ("avisos"), on the phones where people turned them on:
 * - for whoever administers the building, the bills to pay (sendBillReminders);
 * - for each apartment's neighbours, their fee (sendFeeReminders) and their
 *   payments as they're recorded or voided (notifyApartment).
 */


const ENDPOINT = /^https:\/\/[^\s/]+\/\S+$/;
const B64URL = /^[A-Za-z0-9_-]+$/;

/** Checks what the browser sent; returns null if it isn't a subscription. */
export function parseSubscription(body: unknown): PushSubscriptionKeys | null {
  const b = body as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  const endpoint = typeof b?.endpoint === "string" ? b.endpoint : "";
  const p256dh = typeof b?.keys?.p256dh === "string" ? b.keys.p256dh : "";
  const auth = typeof b?.keys?.auth === "string" ? b.keys.auth : "";
  if (!ENDPOINT.test(endpoint) || endpoint.length > 1000) return null;
  if (!B64URL.test(p256dh) || p256dh.length !== 87 || !B64URL.test(auth) || auth.length < 16 || auth.length > 32) return null;
  return { endpoint, p256dh, auth };
}

/** Saves this phone for this person. The same phone signing in as someone else becomes theirs. */
export async function saveSubscription(db: D1Database, email: string, sub: PushSubscriptionKeys, userAgent: string | null): Promise<void> {
  await db
    .prepare(
      `INSERT INTO push_subscriptions (email, endpoint, p256dh, auth, user_agent) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (endpoint) DO UPDATE SET email = excluded.email, p256dh = excluded.p256dh, auth = excluded.auth,
         user_agent = excluded.user_agent, last_error = NULL`,
    )
    .bind(email, sub.endpoint, sub.p256dh, sub.auth, userAgent?.slice(0, 300) ?? null)
    .run();
}

export async function deleteSubscription(db: D1Database, email: string, endpoint: string): Promise<void> {
  await db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ? AND email = ? COLLATE NOCASE").bind(endpoint, email).run();
}

interface Row {
  id: number;
  email: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** Sends one notice to some subscriptions; forgets the ones the push service says are gone. */
async function deliver(db: D1Database, rows: Row[], notice: Notice, vapid: Vapid): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;
  const stamps: D1PreparedStatement[] = [];
  for (const r of rows) {
    let res;
    try {
      res = await sendPush(r, notice, vapid);
    } catch (e) {
      res = { ok: false as const, gone: false, status: 0, detail: (e as Error).message };
    }
    if (res.ok) {
      sent++;
      stamps.push(db.prepare("UPDATE push_subscriptions SET last_sent_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), last_error = NULL WHERE id = ?").bind(r.id));
    } else {
      failed++;
      stamps.push(
        res.gone
          ? db.prepare("DELETE FROM push_subscriptions WHERE id = ?").bind(r.id)
          : db.prepare("UPDATE push_subscriptions SET last_error = ? WHERE id = ?").bind(`${res.status} ${res.detail}`.slice(0, 300), r.id),
      );
    }
  }
  if (stamps.length) await db.batch(stamps);
  return { sent, failed };
}

/** The subscriptions of people who can record today (the admin on duty, substitutes, superadmins). */
async function recipients(db: D1Database, today: IsoDate, timeZone: string): Promise<Row[]> {
  const { results } = await db.prepare("SELECT id, email, endpoint, p256dh, auth FROM push_subscriptions").all<Row>();
  const allowed = new Map<string, boolean>();
  for (const email of new Set(results.map((r) => r.email.toLowerCase()))) {
    const v = await loadViewer(db, email, today, timeZone);
    allowed.set(email, !!v && canRecord(v.role, v.handoverPending));
  }
  return results.filter((r) => allowed.get(r.email.toLowerCase()));
}

/**
 * The morning job: today's bill reminders (see domain/notify.ts), as one
 * notice per phone. Each reminder goes out once a day even if the job runs
 * twice: push_sent remembers it.
 */
export async function sendBillReminders(
  db: D1Database,
  vapid: Vapid,
  today: IsoDate,
  timeZone: string,
  expected: (state: Awaited<ReturnType<typeof loadRecurring>>, billId: number) => Cents | null,
) {
  const recurring = await loadRecurring(db);
  const due = remindersFor(recurring.bills, today);
  if (due.length === 0) return { reminders: 0, sent: 0, failed: 0 };
  const claimed = await db.batch(
    due.map((r) => db.prepare("INSERT OR IGNORE INTO push_sent (sent_on, recurring_id, due_on) VALUES (?, ?, ?)").bind(today, r.bill.id, r.bill.nextDueOn)),
  );
  const fresh = due.filter((_, i) => (claimed[i]?.meta.changes ?? 0) > 0);
  const notice = billsNotice(fresh, (id) => expected(recurring, id));
  if (!notice) return { reminders: 0, sent: 0, failed: 0 };
  const result = await deliver(db, await recipients(db, today, timeZone), notice, vapid);
  return { reminders: fresh.length, ...result };
}

/** "Enviar aviso de prueba": to this person's phones only. */
export async function sendTest(db: D1Database, vapid: Vapid, email: string, url: string) {
  const notice = testNotice(url);
  const { results } = await db
    .prepare("SELECT id, email, endpoint, p256dh, auth FROM push_subscriptions WHERE email = ? COLLATE NOCASE")
    .bind(email)
    .all<Row>();
  return deliver(db, results, notice, vapid);
}

/** The subscriptions of everyone with an active account linked to this apartment. */
async function apartmentRecipients(db: D1Database, apartmentId: number): Promise<Row[]> {
  const { results } = await db
    .prepare(
      `SELECT s.id, s.email, s.endpoint, s.p256dh, s.auth FROM push_subscriptions s
       JOIN users u ON u.email = s.email COLLATE NOCASE
       WHERE u.apartment_id = ? AND u.active = 1`,
    )
    .bind(apartmentId)
    .all<Row>();
  return results;
}

const statusOf = (data: PublicData, apartmentId: number, today: IsoDate) =>
  apartmentStatus(
    data.charges.filter((c) => c.apartmentId === apartmentId),
    data.payments.filter((p) => p.apartmentId === apartmentId),
    today,
  );

/**
 * The morning job, on the 15th, 20th, 25th and last day: each apartment that
 * still owes gets its own reminder, only on its own phones. fee_reminders_sent
 * stops a second run from repeating them.
 */
export async function sendFeeReminders(db: D1Database, vapid: Vapid, today: IsoDate, timeZone: string) {
  if (!isFeeReminderDay(today)) return { apartments: 0, sent: 0, failed: 0 };
  const data = await loadPublicData(db, timeZone);
  let apartments = 0;
  let sent = 0;
  let failed = 0;
  for (const apt of data.apartments) {
    const notice = feeReminder(apt, statusOf(data, apt.id, today), today);
    if (!notice) continue;
    const rows = await apartmentRecipients(db, apt.id);
    if (rows.length === 0) continue;
    const claim = await db.prepare("INSERT OR IGNORE INTO fee_reminders_sent (sent_on, apartment_id) VALUES (?, ?)").bind(today, apt.id).run();
    if (!claim.meta.changes) continue;
    apartments++;
    const r = await deliver(db, rows, notice, vapid);
    sent += r.sent;
    failed += r.failed;
  }
  return { apartments, sent, failed };
}

/**
 * Tells an apartment's neighbours about one of their payments, with where the
 * apartment stands now (after a payment is recorded or voided).
 */
export async function notifyApartment(
  db: D1Database,
  vapid: Vapid,
  apartmentId: number,
  today: IsoDate,
  timeZone: string,
  notice: (apt: { number: number; label: string }, status: ApartmentStatus) => Notice,
) {
  const rows = await apartmentRecipients(db, apartmentId);
  if (rows.length === 0) return { sent: 0, failed: 0 };
  const data = await loadPublicData(db, timeZone);
  const apt = data.apartments.find((a) => a.id === apartmentId);
  if (!apt) return { sent: 0, failed: 0 };
  return deliver(db, rows, notice(apt, statusOf(data, apartmentId, today)), vapid);
}
