-- Building-admin terms change hands through a handover, not on a date.
--
--   * A term starts when the incoming admin confirms the handover, and the
--     outgoing term ends at that same moment. No term has a planned end date;
--     settings.term_end_month is a general, informative month ("noviembre")
--     that warns the current admin as it approaches.
--   * Edit rights come from holding the open term, or from a substitute
--     grant that the current admin or a Superadmin creates by hand.
--   * Every attachment is private: only logged-in users see files.
--   * Skipping a recurring bill needs a reason, shown to everyone.
--
-- Tables touched here hold no data yet (the Sheet import comes later), so
-- they are rebuilt instead of altered.

-- ---------------------------------------------------------- settings
CREATE TABLE settings_new (
  id                    INTEGER PRIMARY KEY CHECK (id = 1),
  name                  TEXT    NOT NULL,
  opening_balance_cents INTEGER NOT NULL DEFAULT 0,
  opening_date          TEXT    NOT NULL,
  -- Month (1-12) when terms usually end. Informative only: warns the admin.
  term_end_month        INTEGER CHECK (term_end_month IS NULL OR term_end_month BETWEEN 1 AND 12),
  timezone              TEXT    NOT NULL DEFAULT 'America/Mexico_City'
);
INSERT INTO settings_new (id, name, opening_balance_cents, opening_date, timezone)
  SELECT id, name, opening_balance_cents, opening_date, timezone FROM settings;
DROP TABLE settings;
ALTER TABLE settings_new RENAME TO settings;

-- ------------------------------------------------------- attachments
-- Logged-in users only, so no visibility column.
DROP TABLE attachments;
CREATE TABLE attachments (
  id            INTEGER PRIMARY KEY,
  expense_id    INTEGER REFERENCES expenses(id),
  activity_id   INTEGER REFERENCES activities(id),
  handover_id   INTEGER REFERENCES handovers(id),       -- e.g. a photo of the signed handover
  r2_key        TEXT    NOT NULL UNIQUE,
  mime          TEXT    NOT NULL,
  size_bytes    INTEGER NOT NULL CHECK (size_bytes > 0),
  original_name TEXT,
  uploaded_by   TEXT    NOT NULL,
  created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK ((expense_id IS NOT NULL) + (activity_id IS NOT NULL) + (handover_id IS NOT NULL) = 1)
);

-- --------------------------------------------- terms and handovers
DROP TABLE role_grants;
DROP TABLE admin_terms;

-- Who is in charge of the building. Exactly one term is open at a time.
CREATE TABLE admin_terms (
  id                     INTEGER PRIMARY KEY,
  apartment_id           INTEGER NOT NULL REFERENCES apartments(id),
  user_email             TEXT    NOT NULL REFERENCES users(email),
  started_at             TEXT    NOT NULL,                 -- ISO timestamp
  ended_at               TEXT,
  -- What the admin received at the start: from the handover, or set by a
  -- Superadmin for the first term. Lets the app estimate cash vs. bank.
  received_cash_cents     INTEGER NOT NULL DEFAULT 0 CHECK (received_cash_cents >= 0),
  received_transfer_cents INTEGER NOT NULL DEFAULT 0 CHECK (received_transfer_cents >= 0),
  handover_id            INTEGER REFERENCES handovers(id),  -- NULL only for the first term
  CHECK (ended_at IS NULL OR ended_at >= started_at)
);
CREATE UNIQUE INDEX admin_terms_one_open ON admin_terms ((1)) WHERE ended_at IS NULL;

-- The passing of the torch. The outgoing admin prepares it and confirms the
-- delivery; the incoming admin confirms receipt, and at that moment the old
-- term ends and the new one starts. While one is pending, recording pauses,
-- so the funds can't change under it.
CREATE TABLE handovers (
  id                   INTEGER PRIMARY KEY,
  from_term_id         INTEGER NOT NULL REFERENCES admin_terms(id),
  to_user_email        TEXT    NOT NULL REFERENCES users(email),
  to_apartment_id      INTEGER NOT NULL REFERENCES apartments(id),
  expected_funds_cents INTEGER NOT NULL,                     -- the app's available funds when sent
  cash_cents           INTEGER NOT NULL DEFAULT 0 CHECK (cash_cents >= 0),
  transfer_cents       INTEGER NOT NULL DEFAULT 0 CHECK (transfer_cents >= 0),
  difference_note      TEXT,                                 -- required if cash + transfer differs
  items_note           TEXT,                                 -- keys, receipts, pending bills...
  status               TEXT    NOT NULL DEFAULT 'draft'
                       CHECK (status IN ('draft', 'sent', 'completed', 'cancelled')),
  created_by           TEXT    NOT NULL,
  created_at           TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  sent_at              TEXT,                                 -- outgoing admin confirmed delivery
  completed_at         TEXT,                                 -- incoming admin confirmed receipt
  completed_by         TEXT,                                 -- normally the incoming admin
  cancelled_at         TEXT,
  cancel_reason        TEXT,
  CHECK (status = 'draft' OR cash_cents + transfer_cents = expected_funds_cents OR difference_note IS NOT NULL),
  CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL)),
  CHECK (status NOT IN ('sent', 'completed') OR sent_at IS NOT NULL),
  CHECK ((status = 'completed') = (completed_at IS NOT NULL))
);
CREATE UNIQUE INDEX handovers_one_pending ON handovers ((1)) WHERE status IN ('draft', 'sent');

-- Edit rights for someone covering the admin, e.g. during vacations. Created
-- by hand by the current admin or a Superadmin; ends on ends_on (if set) or
-- when revoked.
CREATE TABLE substitutes (
  id         INTEGER PRIMARY KEY,
  user_email TEXT    NOT NULL REFERENCES users(email),
  granted_by TEXT    NOT NULL,
  starts_on  TEXT    NOT NULL,
  ends_on    TEXT,                                           -- inclusive; NULL = until revoked
  reason     TEXT    NOT NULL,
  revoked_at TEXT,
  revoked_by TEXT,
  CHECK (ends_on IS NULL OR ends_on >= starts_on)
);
CREATE INDEX substitutes_by_user ON substitutes (user_email);

-- ---------------------------------------------------- recurring bills
-- "No aplica": an occurrence that wasn't paid, and why. Public.
CREATE TABLE recurring_skips (
  id                   INTEGER PRIMARY KEY,
  recurring_expense_id INTEGER NOT NULL REFERENCES recurring_expenses(id),
  due_on               TEXT    NOT NULL,
  reason               TEXT    NOT NULL CHECK (length(trim(reason)) >= 5),
  recorded_by          TEXT    NOT NULL,
  created_at           TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (recurring_expense_id, due_on)
);

-- ------------------------------------------------------------ expenses
-- Paid in cash or from the admin's account: lets the app estimate how much
-- of the funds is cash at hand when preparing a handover.
ALTER TABLE expenses ADD COLUMN method TEXT CHECK (method IS NULL OR method IN ('cash', 'transfer'));

