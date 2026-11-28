-- Providencia 2682: initial schema.
--
-- Conventions
--   * Money is stored as integer centavos (*_cents).
--   * Dates are ISO strings: 'YYYY-MM-DD'; billing periods are 'YYYY-MM'.
--   * Nothing is deleted. Payments, expenses and charges are voided with a
--     reason (voided_at, void_reason) and every change goes to audit_log.
--   * Balances, statuses and reports are never stored: src/domain computes
--     them from charges, payments and expenses.

-- One row: the building itself.
CREATE TABLE settings (
  id                    INTEGER PRIMARY KEY CHECK (id = 1),
  name                  TEXT    NOT NULL,
  opening_balance_cents INTEGER NOT NULL DEFAULT 0,
  opening_date          TEXT    NOT NULL,
  -- Days after a term's planned end during which the outgoing admin can still record.
  grace_days            INTEGER NOT NULL DEFAULT 15 CHECK (grace_days >= 0),
  timezone              TEXT    NOT NULL DEFAULT 'America/Mexico_City'
);

CREATE TABLE apartments (
  id          INTEGER PRIMARY KEY,
  number      INTEGER NOT NULL UNIQUE,
  label       TEXT    NOT NULL,          -- "Depto 3"; the only identifier shown publicly
  tenant_name TEXT,                      -- logged-in users only
  active      INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))
);

-- ---------------------------------------------------------------- fees

-- The standard monthly fee, over time.
CREATE TABLE building_fees (
  id             INTEGER PRIMARY KEY,
  amount_cents   INTEGER NOT NULL CHECK (amount_cents >= 0),
  effective_from TEXT    NOT NULL UNIQUE,             -- 'YYYY-MM'
  created_by     TEXT,
  created_at     TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Per-apartment exceptions. amount_cents NULL ends the exception: from that
-- month the apartment pays the standard fee again.
CREATE TABLE fee_overrides (
  id             INTEGER PRIMARY KEY,
  apartment_id   INTEGER NOT NULL REFERENCES apartments(id),
  amount_cents   INTEGER CHECK (amount_cents IS NULL OR amount_cents >= 0),
  effective_from TEXT    NOT NULL,                    -- 'YYYY-MM'
  created_by     TEXT,
  created_at     TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (apartment_id, effective_from)
);

-- ------------------------------------------------------------ money in

-- An extraordinary charge (a repair), split across some or all apartments.
CREATE TABLE assessments (
  id                 INTEGER PRIMARY KEY,
  title              TEXT    NOT NULL,
  public_description TEXT,
  total_cents        INTEGER NOT NULL CHECK (total_cents > 0),
  created_on         TEXT    NOT NULL,
  created_by         TEXT
);

-- What each apartment owes: one monthly charge per period, plus extraordinary ones.
-- A charge for period P is due on P's last day.
CREATE TABLE charges (
  id            INTEGER PRIMARY KEY,
  apartment_id  INTEGER NOT NULL REFERENCES apartments(id),
  period        TEXT    NOT NULL,                     -- 'YYYY-MM'
  kind          TEXT    NOT NULL CHECK (kind IN ('monthly', 'extraordinary')),
  amount_cents  INTEGER NOT NULL CHECK (amount_cents > 0),
  description   TEXT,
  assessment_id INTEGER REFERENCES assessments(id),
  created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  voided_at     TEXT,
  void_reason   TEXT,
  CHECK ((voided_at IS NULL) = (void_reason IS NULL))
);
-- The monthly cron is safe to run twice: at most one live monthly charge per apartment and period.
CREATE UNIQUE INDEX charges_one_monthly
  ON charges (apartment_id, period) WHERE kind = 'monthly' AND voided_at IS NULL;
CREATE INDEX charges_by_apartment ON charges (apartment_id, period);

-- Money a tenant handed in, whole or partial. Applied to the oldest unpaid
-- charge first by src/domain/ledger.ts; no link table is stored.
CREATE TABLE payments (
  id           INTEGER PRIMARY KEY,
  apartment_id INTEGER NOT NULL REFERENCES apartments(id),
  paid_on      TEXT    NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  method       TEXT    NOT NULL CHECK (method IN ('transfer', 'cash')),
  reference    TEXT,                                  -- logged-in users only
  note         TEXT,                                  -- logged-in users only
  recorded_by  TEXT    NOT NULL,
  created_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  voided_at    TEXT,
  void_reason  TEXT,
  CHECK ((voided_at IS NULL) = (void_reason IS NULL))
);
CREATE INDEX payments_by_apartment ON payments (apartment_id, paid_on);
CREATE INDEX payments_by_date ON payments (paid_on);

-- ----------------------------------------------------------- money out

CREATE TABLE expense_categories (
  id   INTEGER PRIMARY KEY,
  name TEXT    NOT NULL UNIQUE,
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE payees (
  id           INTEGER PRIMARY KEY,
  name         TEXT NOT NULL,                         -- logged-in users only
  public_label TEXT NOT NULL                          -- what the public site shows
);

CREATE TABLE employees (
  id         INTEGER PRIMARY KEY,
  name       TEXT    NOT NULL,
  start_date TEXT    NOT NULL,
  payee_id   INTEGER NOT NULL REFERENCES payees(id),
  active     INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))
);

CREATE TABLE employee_salaries (
  id             INTEGER PRIMARY KEY,
  employee_id    INTEGER NOT NULL REFERENCES employees(id),
  weekly_cents   INTEGER NOT NULL CHECK (weekly_cents > 0),
  effective_from TEXT    NOT NULL,                    -- 'YYYY-MM-DD'
  UNIQUE (employee_id, effective_from)
);

-- Bills that come back: weekly salary, monthly water, bimonthly electricity.
CREATE TABLE recurring_expenses (
  id                 INTEGER PRIMARY KEY,
  title              TEXT    NOT NULL,
  category_id        INTEGER NOT NULL REFERENCES expense_categories(id),
  payee_id           INTEGER NOT NULL REFERENCES payees(id),
  employee_id        INTEGER REFERENCES employees(id),    -- amount then comes from the current salary
  concept            TEXT,                                -- 'salario semanal', 'agua'
  public_description TEXT    NOT NULL,
  amount_cents       INTEGER CHECK (amount_cents IS NULL OR amount_cents > 0), -- NULL: varies
  every              INTEGER NOT NULL DEFAULT 1 CHECK (every > 0),
  unit               TEXT    NOT NULL CHECK (unit IN ('day', 'week', 'month')),
  starts_on          TEXT    NOT NULL,                    -- anchor: fixes the day of month
  next_due_on        TEXT    NOT NULL,
  remind_days_before INTEGER NOT NULL DEFAULT 3 CHECK (remind_days_before >= 0),
  active             INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))
);

CREATE TABLE expenses (
  id                   INTEGER PRIMARY KEY,
  spent_on             TEXT    NOT NULL,
  category_id          INTEGER NOT NULL REFERENCES expense_categories(id),
  payee_id             INTEGER NOT NULL REFERENCES payees(id),
  employee_id          INTEGER REFERENCES employees(id),
  recurring_expense_id INTEGER REFERENCES recurring_expenses(id),
  due_on               TEXT,                          -- the occurrence it settles, for recurring ones
  amount_cents         INTEGER NOT NULL CHECK (amount_cents > 0),
  public_description   TEXT    NOT NULL,
  internal_note        TEXT,                          -- logged-in users only
  recorded_by          TEXT    NOT NULL,
  created_at           TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  voided_at            TEXT,
  void_reason          TEXT,
  CHECK ((voided_at IS NULL) = (void_reason IS NULL)),
  CHECK ((recurring_expense_id IS NULL) = (due_on IS NULL))
);
-- One live expense per recurring occurrence, so a double tap can't pay twice.
CREATE UNIQUE INDEX expenses_one_per_occurrence
  ON expenses (recurring_expense_id, due_on)
  WHERE recurring_expense_id IS NOT NULL AND voided_at IS NULL;
CREATE INDEX expenses_by_date ON expenses (spent_on);

CREATE TABLE activities (
  id          INTEGER PRIMARY KEY,
  done_on     TEXT    NOT NULL,
  description TEXT    NOT NULL,
  public      INTEGER NOT NULL DEFAULT 1 CHECK (public IN (0, 1)),
  recorded_by TEXT
);

-- Receipts and photos. The bucket is private; the Worker serves each file
-- only if its visibility allows it for the requester.
CREATE TABLE attachments (
  id            INTEGER PRIMARY KEY,
  expense_id    INTEGER REFERENCES expenses(id),
  activity_id   INTEGER REFERENCES activities(id),
  r2_key        TEXT    NOT NULL UNIQUE,
  mime          TEXT    NOT NULL,
  size_bytes    INTEGER NOT NULL CHECK (size_bytes > 0),
  original_name TEXT,
  visibility    TEXT    NOT NULL DEFAULT 'private' CHECK (visibility IN ('public', 'private')),
  uploaded_by   TEXT    NOT NULL,
  created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK ((expense_id IS NULL) <> (activity_id IS NULL))
);

-- -------------------------------------------------------------- access

-- base_role is permanent; edit rights ('administracion') come only from
-- dated role_grants, created by a term or for a substitute.
CREATE TABLE users (
  email        TEXT    PRIMARY KEY COLLATE NOCASE,
  name         TEXT    NOT NULL,
  apartment_id INTEGER REFERENCES apartments(id),
  base_role    TEXT    NOT NULL DEFAULT 'vecino' CHECK (base_role IN ('vecino', 'superadmin')),
  active       INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))
);

-- Who is in charge of the building, and when. At most one term has no ended_on.
CREATE TABLE admin_terms (
  id             INTEGER PRIMARY KEY,
  apartment_id   INTEGER NOT NULL REFERENCES apartments(id),
  user_email     TEXT    REFERENCES users(email),     -- NULL if the admin has no account
  starts_on      TEXT    NOT NULL,
  planned_end_on TEXT    NOT NULL,
  ended_on       TEXT,
  CHECK (planned_end_on >= starts_on),
  CHECK (ended_on IS NULL OR ended_on >= starts_on)
);
CREATE UNIQUE INDEX admin_terms_one_open ON admin_terms ((1)) WHERE ended_on IS NULL;

CREATE TABLE role_grants (
  id         INTEGER PRIMARY KEY,
  user_email TEXT    NOT NULL REFERENCES users(email),
  role       TEXT    NOT NULL CHECK (role IN ('administracion')),
  starts_on  TEXT    NOT NULL,
  ends_on    TEXT    NOT NULL,                        -- inclusive
  reason     TEXT    NOT NULL CHECK (reason IN ('term', 'substitute')),
  term_id    INTEGER REFERENCES admin_terms(id),
  note       TEXT,
  revoked_at TEXT,
  CHECK (ends_on >= starts_on),
  CHECK ((reason = 'term') = (term_id IS NOT NULL))
);
CREATE INDEX role_grants_by_user ON role_grants (user_email, starts_on, ends_on);

CREATE TABLE audit_log (
  id          INTEGER PRIMARY KEY,
  at          TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  user_email  TEXT    NOT NULL,
  action      TEXT    NOT NULL,                       -- 'create', 'void', 'update', ...
  entity      TEXT    NOT NULL,                       -- table name
  entity_id   TEXT    NOT NULL,
  before_json TEXT,
  after_json  TEXT
);
CREATE INDEX audit_by_entity ON audit_log (entity, entity_id);

-- ---------------------------------------------------------- seed data

INSERT INTO settings (id, name, opening_balance_cents, opening_date)
VALUES (1, 'Providencia 2682', 0, '2025-06-01');

INSERT INTO apartments (id, number, label) VALUES
  (1, 1, 'Depto 1'), (2, 2, 'Depto 2'), (3, 3, 'Depto 3'), (4, 4, 'Depto 4'), (5, 5, 'Depto 5'),
  (6, 6, 'Depto 6'), (7, 7, 'Depto 7'), (8, 8, 'Depto 8'), (9, 9, 'Depto 9'), (10, 10, 'Depto 10');

INSERT INTO expense_categories (name, sort) VALUES
  ('Limpieza', 1), ('Electricidad', 2), ('Agua', 3), ('Jardinería', 4),
  ('Trabajos de Mantenimiento', 5), ('Otros Insumos', 6);
