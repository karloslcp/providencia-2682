# Business rules

The rules live in `src/domain/` as pure functions (no database, no clock), each with unit tests in `test/`. This page explains them in plain words, with the file to read for the details.

See also: [architecture](architecture.md) · [data model](data-model.md)

## Fees

`src/domain/fees.ts`

Each apartment owes a fee every month, due on **the last day of the month**. The fee for an apartment in a month is:

1. its special fee (`fee_overrides`) in force that month, if it has one (0 = exempt); otherwise
2. the building's standard fee (`building_fees`) in force that month.

"In force" means the latest row whose `effective_from` is at or before that month, so a change never rewrites earlier months.

The admin can change fees in three ways ("Cuotas" screen), always from the current month or a later one:

| Change | Standard fee | Special fees |
| --- | --- | --- |
| Cuota general | Changes | Kept |
| Cuota para todos | Changes | End (everyone pays the new standard fee) |
| Un departamento | Unchanged | That apartment gets its own (0 exempts it) |

Before saving, a review screen shows every apartment's fee before and after. A change for the **current** month also replaces this month's charges already created at the old amount: they're voided with the reason "Cambio de cuota" and created again. Payments re-apply on the next read, so balances fix themselves.

### Monthly charges

`src/domain/charges.ts`, `src/db/charges.ts`

The daily cron creates the current month's missing charges, one per active apartment with a fee above 0. It's idempotent (a unique index allows one live monthly charge per apartment and month), so running it every day is harmless and a missed day catches up.

## Applying payments

`src/domain/ledger.ts`

Payments aren't linked to months when recorded. On every read, an apartment's payments, in date order, are applied to its charges **oldest month first**:

```mermaid
flowchart LR
  p1["Pago 12 oct<br/>$1,500"] --> c1["Oct: $1,000<br/>pagado"]
  p1 --> c2["Nov: $500 de $1,000"]
  p2["Pago 3 nov<br/>$1,000"] --> c2b["Nov: completo"]
  p2 --> credit["$500 a favor<br/>(cubre diciembre)"]
```

A partial payment covers part of a month; the next payment finishes it before moving on; anything left over is credit for the next charges. Because it's computed, voiding or correcting an old payment can never leave a stale link behind.

### Apartment status

On any day, from the charges up to that month and the payments up to that day:

| Status | When |
| --- | --- |
| **Con adeudos** | Something from an earlier month is unpaid. Shows how much and since when |
| **Mes en curso** | Only the current month is unpaid (it's not late yet: due on the last day). Marked "pago parcial" if partly paid |
| **Saldo a favor** | Everything paid, plus credit |
| **Al corriente** | Everything paid, no credit |

### Fee notifications

For neighbours who turned on notifications, about their own apartment only (`src/domain/notify.ts`, `src/views/notices.ts`):

- **Reminders** at 9:00 on the 15th, 20th, 25th and the last day of the month, while the apartment still owes. In 31-day months the 30th is skipped, so there are never two in a row. An apartment whose credit covers the month counts as paid. Title "Tu cuota", body "Vence el 31 dic: faltan $1,200 de diciembre. Depto 2." With older debt: "Cuota atrasada", "Depto 2 debe $3,600 (3 meses), desde octubre."
- **When a payment is recorded**, right away: "Pago registrado", "$1,200 del 5 dic. Depto 2 queda al corriente." (or with credit, or what's still owed).
- **When a fee payment is voided**: "Pago anulado", with the amount and where it stands now, so a confirmation that no longer counts isn't left standing.

**How they read.** Phones show a web notification in two lines, and Chrome adds the site's address next to the title, which a site can't remove. Collapsed, only the first word or two of the title and the first line of the body are readable. So the title is short: for a bill, which kind of reminder and to whom ("Pago atrasado a SIAPA"; expanded, the title gets two lines), or the kind of notice ("Tu cuota", "Pago registrado"); and the body starts with the facts: when, what, how much. There's no large picture, only the small building icon, so the text gets the full width. The texts are all in `src/views/notices.ts`.

When each kind goes out, side by side with the admin's bill reminders ([recurring bills](#recurring-bills)):

```mermaid
flowchart LR
  subgraph bills["A bill due on the 10th, shown 5 days before (admins)"]
    direction LR
    b1["5th<br/>vence el 10"] --> b2["10th<br/>vence hoy"] --> b3["13th, 16th, 19th…<br/>every 3 days late"]
  end
  subgraph fees["An apartment that still owes the month (its neighbours)"]
    direction LR
    f1["15th"] --> f2["20th"] --> f3["25th"] --> f4["last day<br/>30th skipped in 31-day months"]
  end
  subgraph payments["A fee payment (its neighbours)"]
    direction LR
    p1["recorded or voided"] --> p2["right away"]
  end
```

All at 9:00 except the payment notices. A bill stops once it's paid or skipped; an apartment, once it's paid up.

## The monthly report

`src/domain/report.ts`

Cash basis, line for line as the Google Sheet's "Resumen":

```
Fondos a inicio de mes = saldo inicial + pagos antes del mes − gastos antes del mes
Fondos disponibles     = inicio + cuotas pagadas en el mes − gastos del mes
```

For the current month everything is counted up to today; for past months, up to the month's last day. "Cuotas del mes aún no pagadas" and "Cuotas anteriores aún no pagadas" come from applying payments as above. Voided rows never count.

In public, both funds lines are masked; the month's income and expenses stay public.

The same figures can be shared as a printable document at `/app/reporte` ([the report to share](architecture.md#the-report-to-share)). There, a closed month says "Falta la cuota del mes" for an apartment that didn't pay that month: it isn't late yet (the fee is due on the last day), but it wasn't paid in the month.

### Cambios del mes

`changesFor()` in `src/views/model.ts`

The summary lists, newest first, what changed that month without anyone writing it: voided payments and expenses (with the reason, and which earlier month's figures changed), fee changes, and handovers (in public, without the amount).

## Recurring bills

`src/domain/recurring.ts`, `src/db/recurring.ts`

Bills that repeat (weekly pay, water every two months, electricity) have a next due date and a reminder window:

- **Next due date:** weekly ones add 7 days × `every`; monthly ones add months and keep the first due date's day, clamped to short months (the 31st becomes the 30th or the 28th, then back to the 31st).
- **"Por pagar":** a bill appears `remind_days_before` days before its due date, on the admin home and, for whoever can record, at the top of Gastos (on the current month only). Overdue ones come first. Each card has a "Registrar pago" button that opens its form; paying or skipping returns to the list it was on.
- **Amount:** fixed, or asked each time, or (for the cleaning person) the weekly pay in force on the due date × `every`.
- **Paying it** records an expense linked to that occurrence and moves the bill to its next date, in one transaction. The form carries the due date it was shown for, so a double tap or an old page can't pay the next one by mistake.
- **From "Registrar gasto":** when the payee and category chosen are those of a bill in "Por pagar", the form says so ("Es el pago pendiente …", ticked) and fills in the expected amount and the bill's description. Saved that way, it's recorded as that bill's payment, the same as from its card. If the bill was paid meanwhile or no longer matches, it's saved as an ordinary expense. With two bills for the same payee and category, the one due first is offered.
- **"Omitir este pago"** records a public reason instead, and also moves the bill on.
- **Notifications:** whoever can record and turned on "Avisos" gets one at 9:00 (Guadalajara time) on the days that matter for each bill, not every day it's pending: the day it first appears in "Por pagar", the day it's due, and every 3 days while it's overdue (3, 6, 9… days late). One bill: the title says which kind and to whom ("Próximo pago a Martín Hernández", "Hoy toca pagar a CFE", "Pago atrasado a SIAPA"), then "Vence mañana: Pago semanal · $1,200. Toca para registrarlo." (or "Vence hoy", "Vence el 10 dic", "Atrasado 3 días"). Several on the same day: "2 pagos por hacer", one line each with payee and description, overdue first. Each bill's "aviso" (days before) shows in the list of Pagos recurrentes and is set in its form. A bill paid or skipped stops on its own, since its due date moves on. See [notifications](architecture.md#notifications).
- **Voiding** the latest payment of a bill puts that occurrence back on the list.
- **"Repetir este gasto"**, on an expense, opens the form for a new recurring bill prefilled from it: payee, category, description and a fixed amount, with the first due date a month after it was paid (moved forward past today). It doesn't change the original expense.

## The handover (traspaso)

`src/domain/handover.ts`, `src/db/handover.ts`

Admin rights pass from one neighbour to the next only through a handover both confirm. There's no date that switches them automatically (`settings.term_end_month` only shows a reminder).

```mermaid
stateDiagram-v2
  [*] --> draft: outgoing admin prepares it
  draft --> sent: Ya entregué
  sent --> draft: incoming admin sends it back
  sent --> completed: incoming admin confirms
  draft --> cancelled: outgoing admin cancels
  sent --> cancelled: outgoing admin cancels
  completed --> [*]
  cancelled --> [*]

  note right of sent
    Recording pauses for everyone
    until it's confirmed or sent back.
  end note
  note right of completed
    One transaction: the old term ends,
    the new one starts with the amount
    received, and substitutions end.
  end note
```

- **Preparing it** (draft): who receives, the amount handed over (prefilled with the funds in the records), and anything else handed over. It can be saved and edited.
- **"Ya entregué"** sends it; the expected funds are taken at that moment. The amount must match them, or come with a note explaining the difference (enforced by a CHECK).
- **Sending it back** needs a reason, which the outgoing admin sees on the draft. Cancelling needs one too.
- Only the outgoing admin (or a Superadmin) can cancel; the incoming admin sends it back instead.
- A Superadmin can act for the outgoing admin (if they moved out, say), but never confirms for the incoming one.

## Substitutes

`src/domain/roles.ts`

The admin on duty (or a Superadmin) can let a neighbour record for a few days. A substitution covers whole days (`starts_on` to `ends_on`, inclusive) from the moment it's granted, and ends at its end date, when it's removed, or at the next handover. A substitute can't name other substitutes.

## Who can change a record

`canChangeRecord()` and `rightsSince()` in `src/domain/roles.ts`

Records are never edited, only voided (with a public reason) or given more receipts. Either one is allowed only to:

```mermaid
flowchart TD
  start["Void a payment or expense,<br/>or add receipts to it"] --> rec{"Can they record now?<br/>(admin or substitute,<br/>no handover pending)"}
  rec -- no --> deny["No"]
  rec -- yes --> sa{"Superadmin?"}
  sa -- yes --> ok["Yes"]
  sa -- no --> author{"Did they record it?"}
  author -- no --> deny
  author -- yes --> since{"Recorded during the term<br/>or substitution they're in now?"}
  since -- yes --> ok
  since -- no --> deny
```

So after a handover the previous admin's records are effectively locked: they lost the role, the new admin didn't record them, and coming back later as a substitute doesn't reopen them. "In now" is measured from the start of the open term, or from the later of midnight (Guadalajara) on the substitution's first day and the moment it was granted. The server enforces this; the screens hide the controls and say who can.

## Directorio

`src/db/directory.ts`, `src/views/directory.tsx`

Everyone the building has paid, with their contact details and the jobs they've done. Contacts marked "Mostrar en Frecuentes" are listed first; everyone else is folded under "Otros", which opens by itself while searching. The admin on duty, a substitute or a Superadmin can edit contacts, even while a handover pauses recording. Logged out, `/directorio` only invites to log in.

## Labour benefits

`src/domain/benefits.ts`

The Personal page shows the legal minimums under the Ley Federal del Trabajo, from the weekly pay and the start date:

- Daily pay = weekly ÷ 7, **rounded to centavos first** (as the Sheet does, so results match it).
- Vacation days by completed years: 12 after the first year, +2 a year up to 20 at five years, then +2 every five years (6–10: 22, 11–15: 24, 16–20: 26, 21–25: 28, …).
- Aguinaldo: 15 days. Prima vacacional: 25% of the vacation pay.

These are minimums; confirm with an accountant.

## Backups

`src/domain/backup.ts`, `src/db/backup.ts`

Nightly, the cron writes the whole database as SQL to a separate private bucket. See [backups.md](backups.md).
