# Data model

One D1 (SQLite) database. The schema is the sum of the files in [`migrations/`](../migrations), applied in order; this page describes the result.

See also: [architecture](architecture.md) · [business rules](business-rules.md)

## Overview

```mermaid
erDiagram
  apartments ||--o{ users : "lives in"
  apartments ||--o{ charges : "owes"
  apartments ||--o{ payments : "pays"
  apartments ||--o{ fee_overrides : "special fee"

  expense_categories ||--o{ expenses : "has"
  payees ||--o{ expenses : "paid to"
  payees ||--o| employees : "may be"
  employees ||--o{ employee_salaries : "weekly pay history"
  recurring_expenses ||--o{ expenses : "occurrence paid"
  recurring_expenses ||--o{ recurring_skips : "occurrence skipped"
  payees ||--o{ recurring_expenses : "has"
  expense_categories ||--o{ recurring_expenses : "has"
  expenses ||--o{ attachments : "receipts"

  users ||--o{ admin_terms : "administers"
  admin_terms ||--o| handovers : "ends with"
  handovers ||--o| admin_terms : "starts"
  users ||--o{ substitutes : "covers for the admin"

  users ||--o{ push_subscriptions : "phones (by email)"
  recurring_expenses ||--o{ push_sent : "reminded on"
  apartments ||--o{ fee_reminders_sent : "reminded on"

  apartments {
    int id PK
    int number UK
    text label "public: Depto 3"
    text tenant_name "private"
  }
  users {
    text email PK
    text name
    int apartment_id FK
    text base_role "vecino or superadmin"
    int active "0: deactivated"
  }
  charges {
    int id PK
    int apartment_id FK
    text period "YYYY-MM"
    text kind "monthly or extraordinary"
    int amount_cents
    text voided_at
  }
  payments {
    int id PK
    int apartment_id FK
    text paid_on
    int amount_cents
    text method "cash or transfer"
    text recorded_by
    text created_at
    text voided_at
  }
  expenses {
    int id PK
    text spent_on
    int category_id FK
    int payee_id FK
    int recurring_expense_id FK
    text due_on
    int amount_cents
    text public_description
    text internal_note "private"
    text recorded_by
    text created_at
    text voided_at
  }
  payees {
    int id PK
    text name "private"
    text public_label "public"
    text phone "private"
    int whatsapp "0 or 1"
    text email "private"
    text services "private"
    int featured "Frecuentes"
  }
  recurring_expenses {
    int id PK
    text title "private"
    int category_id FK
    int payee_id FK
    int amount_cents "null: varies"
    int every
    text unit "week or month"
    text starts_on "anchor"
    text next_due_on
    int remind_days_before
    int active
  }
  admin_terms {
    int id PK
    text user_email FK
    int apartment_id FK
    text started_at
    text ended_at "null: open"
    int handover_id FK
  }
  handovers {
    int id PK
    int from_term_id FK
    text to_user_email FK
    int expected_funds_cents
    int cash_cents "the amount handed over"
    text status "draft or sent or completed or cancelled"
  }
  substitutes {
    int id PK
    text user_email FK
    text starts_on
    text ends_on
    text granted_at
    text revoked_at
  }
  push_subscriptions {
    int id PK
    text email "whose phone"
    text endpoint UK "push service address"
    text p256dh "phone's key"
    text auth "phone's secret"
    text last_sent_at
    text last_error
  }
  push_sent {
    text sent_on PK
    int recurring_id PK
    text due_on PK
  }
  fee_reminders_sent {
    text sent_on PK
    int apartment_id PK
  }
```

Supporting tables not drawn: `settings` (one row), `building_fees`, `expense_categories`, `audit_log`, and the unused `activities` and `assessments` (below).

## Tables

### The building

| Table | What | Notes |
| --- | --- | --- |
| `settings` | One row (`id = 1`): name, opening balance and date ($0 on 2025-06-01), the month terms usually end, time zone | `term_end_month` only drives a reminder; terms really end at the handover |
| `apartments` | The 10 apartments | `label` is the only identifier shown in public. `tenant_name` is private |
| `users` | Who can log in, by email | `base_role` is `vecino` or `superadmin`; the admin role isn't stored, it comes from the open term ([roles](architecture.md#roles)) |

### Fees and payments

| Table | What | Notes |
| --- | --- | --- |
| `building_fees` | The standard monthly fee, from a month on | One row per change; the fee for a month is the latest row at or before it |
| `fee_overrides` | An apartment's special fee from a month on | `amount_cents` NULL means "back to the standard fee"; 0 means exempt |
| `charges` | What each apartment owes, one per month | Created by the daily cron. A partial unique index allows one live monthly charge per apartment and month. `extraordinary` is reserved for one-off assessments |
| `payments` | Money received from an apartment | `method` (cash or transfer) is kept for statistics. `reference` is no longer asked for; older rows may have it |

There is no link table between payments and charges: which payment covered which month is computed on every read ([how payments are applied](business-rules.md#applying-payments)).

### Expenses

| Table | What | Notes |
| --- | --- | --- |
| `expense_categories` | Limpieza, Agua, Electricidad, … | |
| `payees` | Everyone the building pays: people and businesses, and the Directorio's contact details | `name`, `phone`, `email`, `services` are private; `public_label` is what the public sees. `featured` (0/1) puts them under "Frecuentes" in the Directorio; the rest are folded under "Otros" |
| `expenses` | Money spent | `public_description` is public, `internal_note` private. A recurring bill's occurrence sets `recurring_expense_id` and `due_on` (both or neither). `method` is a leftover: no longer recorded |
| `attachments` | Receipts in R2 (`r2_key`) | Belongs to exactly one of an expense, a handover or an activity (CHECK). All private |
| `recurring_expenses` | Bills that repeat: weekly pay, water, electricity | `amount_cents` NULL means "ask each time" (or comes from the weekly pay if `employee_id` is set). `starts_on` anchors the day of the month |
| `recurring_skips` | An occurrence that wasn't paid ("Omitir este pago") | Public reason, at least 5 characters. Unique per bill and due date |
| `employees`, `employee_salaries` | The cleaning person's start date and weekly pay over time | Used for the weekly amount and the labour benefits on the Personal page |

### Administration

| Table | What | Notes |
| --- | --- | --- |
| `admin_terms` | Who administers, from when to when | At most one open term (`ended_at IS NULL`, unique partial index). Each term after the first starts with a handover |
| `handovers` | The traspaso between admins | One pending (draft or sent) at a time. The amount handed over is stored in `cash_cents` with `transfer_cents = 0`: the cash/bank split was dropped. A CHECK requires a `difference_note` when it doesn't match `expected_funds_cents` |
| `substitutes` | A neighbour covering for the admin for some days | By whole days (`starts_on`, `ends_on` inclusive) and from `granted_at`, until `revoked_at`. All end at the next handover |
| `audit_log` | Every change: who, when, what, before and after as JSON | Written by `src/db/*` in the same batch as the change |
| `push_subscriptions` | Phones where someone turned on notifications | `endpoint` (unique) is the push service's address for that phone; `p256dh` and `auth` are its keys. The email says whose it is; what they get is decided when sending, from their role and apartment that day. Deleted when the push service says the phone is gone |
| `push_sent` | Which bill reminders went out on which day | Primary key (`sent_on`, `recurring_id`, `due_on`), so a second run of the morning job can't repeat one |
| `fee_reminders_sent` | Which apartments got a fee reminder on which day | Primary key (`sent_on`, `apartment_id`), for the same reason |

### Unused

- `activities` was the Bitácora, an activity diary removed in favour of the automatic "Cambios del mes". The table and `attachments.activity_id` remain, empty of new rows.
- `assessments` (and `charges.assessment_id`) were for extraordinary fees split between apartments. Not built yet.

## Invariants

The database enforces these with CHECK constraints and unique indexes, so a bug in the app can't break them:

- Amounts are positive integers (centavos); fees can be 0 (exempt).
- A voided row always has a reason, and a row with a reason is voided: `(voided_at IS NULL) = (void_reason IS NULL)`.
- One live monthly charge per apartment and month.
- One open admin term; one pending handover.
- A recurring bill can't record two payments, or two skips, for the same due date. (A payment plus a skip is prevented by the app: both only act on the bill's current `next_due_on`.)
- An attachment belongs to exactly one owner.

## Public and private columns

| Public (anyone) | Logged-in only |
| --- | --- |
| `apartments.label`, charges and payments by apartment (dates, amounts, statuses) | `apartments.tenant_name`, `payments.method`, `reference`, `note` |
| `expenses`: date, category, amount, `public_description`, whether it has a receipt | `expenses.internal_note`, who recorded it, the receipts themselves |
| `payees.public_label` | `payees.name`, `phone`, `email`, `services`, `featured` |
| Monthly income and expenses | Available funds, and the amount in each handover |
| | `push_subscriptions`, `push_sent`, `fee_reminders_sent`: never shown on any page |
| Void reasons, skip reasons, fee changes, that a handover happened | `users`, `audit_log`, `recurring_expenses.title`, Personal |

## Migrations

| File | What |
| --- | --- |
| `0001_init.sql` | The schema and the seed: settings, 10 apartments, 6 categories |
| `0002_handover_and_private_files.sql` | Admin terms by handover instead of by date, substitutes, recurring skips; receipts always private |
| `0003_pago_semanal.sql` | "Salario semanal" becomes "Pago semanal" in existing rows |
| `0004_directory.sql` | Payee contact details for the Directorio |
| `0005_substitute_granted_at.sql` | When each substitution was granted, for the record lock |
| `0006_directory_featured.sql` | `payees.featured` for the Directorio's "Frecuentes", set at first for payees with an active recurring bill, 3 or more expenses, or a phone number |
| `0007_push.sql` | `push_subscriptions` and `push_sent`, for notifications |
| `0008_fee_reminders.sql` | `fee_reminders_sent`, for the neighbours' fee reminders |

Apply them with `npx wrangler d1 migrations apply providencia --remote` after a backup ([deploy.md](deploy.md#updating-the-live-site)).
