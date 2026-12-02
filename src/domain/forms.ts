import { normalizePhone } from "./contact";
import { addMonthsToPeriod, assertIsoDate, assertPeriod, type IsoDate, type Period } from "./dates";
import type { FeeChange } from "./fees";
import { parseCents, type Cents } from "./money";

/** A problem with what someone typed, in words they can act on. */
export class FormError extends Error {}

const text = (v: string | undefined, max: number) => (v ?? "").trim().replace(/\s+/g, " ").slice(0, max);

function amount(v: string | undefined, what: string): Cents {
  let cents: Cents;
  try {
    cents = parseCents(v ?? "");
  } catch {
    throw new FormError(`Escribe ${what} como número, por ejemplo 1000 o 1,000.50.`);
  }
  if (cents <= 0) throw new FormError(`${what.charAt(0).toUpperCase()}${what.slice(1)} debe ser mayor que cero.`);
  if (cents > 100_000_000) throw new FormError(`${what.charAt(0).toUpperCase()}${what.slice(1)} parece demasiado grande.`);
  return cents;
}

function date(v: string | undefined, today: IsoDate, earliest: IsoDate): IsoDate {
  let d: IsoDate;
  try {
    d = assertIsoDate((v ?? "").trim());
  } catch {
    throw new FormError("Elige una fecha.");
  }
  if (d > today) throw new FormError("La fecha no puede ser futura.");
  if (d < earliest) throw new FormError("La fecha es anterior al inicio de los registros.");
  return d;
}

function method(v: string | undefined): "cash" | "transfer" {
  if (v === "cash" || v === "transfer") return v;
  throw new FormError("Indica si fue en efectivo o por transferencia.");
}

export interface PaymentInput {
  apartmentId: number;
  paidOn: IsoDate;
  amountCents: Cents;
  method: "cash" | "transfer";
  reference: string | null;
  note: string | null;
}

export function validatePayment(form: Record<string, string>, ctx: { apartmentIds: number[]; today: IsoDate; earliest: IsoDate }): PaymentInput {
  const apartmentId = Number(form.depto);
  if (!ctx.apartmentIds.includes(apartmentId)) throw new FormError("Elige el departamento.");
  return {
    apartmentId,
    paidOn: date(form.fecha, ctx.today, ctx.earliest),
    amountCents: amount(form.monto, "el monto"),
    method: method(form.metodo),
    // No longer asked for; older payments may still have one.
    reference: text(form.referencia, 80) || null,
    note: text(form.nota, 280) || null,
  };
}

export interface ExpenseInput {
  spentOn: IsoDate;
  categoryId: number;
  /** An existing payee, or a new one to create. */
  payee: { id: number } | { name: string; publicLabel: string };
  amountCents: Cents;
  publicDescription: string;
  internalNote: string | null;
}

export function validateExpense(
  form: Record<string, string>,
  ctx: { categoryIds: number[]; payeeIds: number[]; today: IsoDate; earliest: IsoDate },
): ExpenseInput {
  const categoryId = Number(form.categoria);
  if (!ctx.categoryIds.includes(categoryId)) throw new FormError("Elige la categoría.");

  let payee: ExpenseInput["payee"];
  if (form.beneficiario === "nuevo") {
    const name = text(form.nuevo_nombre, 80);
    if (name.length < 2) throw new FormError("Escribe a quién se le pagó.");
    // A person's public label hides their name; a business can show its own.
    const publicLabel = text(form.nuevo_etiqueta, 60) || name;
    payee = { name, publicLabel };
  } else {
    const id = Number(form.beneficiario);
    if (!ctx.payeeIds.includes(id)) throw new FormError("Elige a quién se le pagó.");
    payee = { id };
  }

  const publicDescription = text(form.descripcion, 120);
  if (publicDescription.length < 3) throw new FormError("Escribe una descripción breve; todos la verán.");

  return {
    spentOn: date(form.fecha, ctx.today, ctx.earliest),
    categoryId,
    payee,
    amountCents: amount(form.monto, "el monto"),
    publicDescription,
    internalNote: text(form.nota, 280) || null,
  };
}

export function voidReason(v: string | undefined): string {
  const reason = text(v, 280);
  if (reason.length < 5) throw new FormError("Escribe por qué se anula; queda en el historial.");
  return reason;
}

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const FILE_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
  "application/pdf": "pdf",
};

/** Receipts: photos or PDFs, up to 10 MB each, at most 5 at a time. */
export function checkFiles(files: { size: number; type: string }[]): void {
  if (files.length > 5) throw new FormError("Sube como máximo 5 archivos a la vez.");
  for (const f of files) {
    if (!(f.type in FILE_TYPES)) throw new FormError("Solo se aceptan fotos (JPG, PNG, WEBP, HEIC) o PDF.");
    if (f.size > MAX_FILE_BYTES) throw new FormError("Cada archivo puede pesar hasta 10 MB.");
  }
}

// ------------------------------------------------------ recurring bills

/** Paying one occurrence of a recurring bill. */
export interface OccurrenceInput {
  dueOn: IsoDate;
  spentOn: IsoDate;
  amountCents: Cents;
}

/**
 * The form carries the due date it was shown for, so a stale page (someone
 * else already paid it, or a double tap) can't pay the next one by mistake.
 * With an expected amount, an empty field means "the usual".
 */
export function validateOccurrence(
  form: Record<string, string>,
  ctx: { nextDueOn: IsoDate; expected: Cents | null; today: IsoDate; earliest: IsoDate },
): OccurrenceInput {
  if (form.vence !== ctx.nextDueOn) throw new FormError("Ese pago ya se había registrado. Revisa la lista de nuevo.");
  const empty = !(form.monto ?? "").trim();
  if (empty && ctx.expected === null) throw new FormError("Escribe cuánto se pagó.");
  const amountCents = empty && ctx.expected !== null ? ctx.expected : amount(form.monto, "el monto");
  return {
    dueOn: ctx.nextDueOn,
    spentOn: date(form.fecha || ctx.today, ctx.today, ctx.earliest),
    amountCents,
  };
}

export interface RecurringInput {
  title: string;
  categoryId: number;
  payeeId: number;
  publicDescription: string;
  amountCents: Cents | null;
  every: number;
  unit: "week" | "month";
  nextDueOn: IsoDate;
  remindDaysBefore: number;
  active: boolean;
}

export function validateRecurring(
  form: Record<string, string>,
  ctx: { categoryIds: number[]; payeeIds: number[]; today: IsoDate },
): RecurringInput {
  const title = text(form.titulo, 80);
  if (title.length < 3) throw new FormError("Escribe un nombre para el pago, por ejemplo “Recibo de agua”.");
  const categoryId = Number(form.categoria);
  if (!ctx.categoryIds.includes(categoryId)) throw new FormError("Elige la categoría.");
  const payeeId = Number(form.beneficiario);
  if (!ctx.payeeIds.includes(payeeId)) throw new FormError("Elige a quién se le paga.");
  const publicDescription = text(form.descripcion, 120);
  if (publicDescription.length < 3) throw new FormError("Escribe la descripción pública; todos la verán.");

  const every = Number(form.cada);
  if (!Number.isInteger(every) || every < 1 || every > 12) throw new FormError("La frecuencia debe ser de 1 a 12.");
  const unit = form.unidad;
  if (unit !== "week" && unit !== "month") throw new FormError("Elige semanas o meses.");

  let nextDueOn: IsoDate;
  try {
    nextDueOn = assertIsoDate((form.proximo ?? "").trim());
  } catch {
    throw new FormError("Elige la fecha del próximo pago.");
  }
  if (nextDueOn > addYear(ctx.today)) throw new FormError("El próximo pago debe ser dentro del próximo año.");

  const remind = Number(form.aviso);
  if (!Number.isInteger(remind) || remind < 0 || remind > 30) throw new FormError("El aviso debe ser de 0 a 30 días antes.");

  return {
    title,
    categoryId,
    payeeId,
    publicDescription,
    amountCents: form.monto_tipo === "fijo" ? amount(form.monto, "el monto") : null,
    every,
    unit,
    nextDueOn,
    remindDaysBefore: remind,
    active: form.activo !== "0",
  };
}

const addYear = (d: IsoDate) => `${Number(d.slice(0, 4)) + 1}${d.slice(4)}`;

// ---------------------------------------------------------------- fees

/** The three ways to change fees, from what the fees form sent. */
export function validateFeeChange(
  form: Record<string, string>,
  ctx: { apartmentIds: number[]; currentPeriod: Period },
): FeeChange {
  const from = (form.desde ?? "").trim();
  try {
    assertPeriod(from);
  } catch {
    throw new FormError("Elige desde qué mes aplica.");
  }
  if (from < ctx.currentPeriod) throw new FormError("Un cambio de cuota no puede aplicar a meses pasados.");
  if (from > addMonthsToPeriod(ctx.currentPeriod, 12)) throw new FormError("Elige un mes dentro del próximo año.");

  let amountCents: Cents;
  try {
    amountCents = parseCents(form.monto ?? "");
  } catch {
    throw new FormError("Escribe la cuota como número, por ejemplo 1000.");
  }
  if (amountCents < 0 || amountCents > 10_000_000) throw new FormError("Revisa el monto de la cuota.");

  switch (form.tipo) {
    case "general":
      if (amountCents === 0) throw new FormError("La cuota general debe ser mayor que cero.");
      return { kind: "standard-keep-exceptions", amountCents, from };
    case "todos":
      if (amountCents === 0) throw new FormError("La cuota general debe ser mayor que cero.");
      return { kind: "standard-all", amountCents, from };
    case "depto": {
      const apartmentId = Number(form.depto);
      if (!ctx.apartmentIds.includes(apartmentId)) throw new FormError("Elige el departamento.");
      return { kind: "apartment", apartmentId, amountCents, from };
    }
    default:
      throw new FormError("Elige qué tipo de cambio es.");
  }
}

// ------------------------------------------------------------ handover

export interface HandoverDraftInput {
  toEmail: string;
  amountCents: Cents;
  differenceNote: string | null;
  itemsNote: string | null;
}

/** Zero is fine here: an admin may hand over everything in cash, or nothing at all. */
function amountOrZero(v: string | undefined, what: string): Cents {
  if (!(v ?? "").trim()) return 0;
  let cents: Cents;
  try {
    cents = parseCents(v ?? "");
  } catch {
    throw new FormError(`Escribe ${what} como número, por ejemplo 1000 o 1,000.50.`);
  }
  if (cents > 100_000_000) throw new FormError(`${what.charAt(0).toUpperCase()}${what.slice(1)} parece demasiado grande.`);
  return cents;
}

export function validateHandoverDraft(form: Record<string, string>, ctx: { candidates: string[] }): HandoverDraftInput {
  const toEmail = (form.recibe ?? "").trim().toLowerCase();
  if (!ctx.candidates.includes(toEmail)) throw new FormError("Elige quién recibe la administración.");
  return {
    toEmail,
    amountCents: amountOrZero(form.monto, "el monto entregado"),
    differenceNote: text(form.diferencia, 500) || null,
    itemsNote: text(form.otros, 1000) || null,
  };
}

/** A reason for rejecting or cancelling, or for a substitute. */
export function reasonText(v: string | undefined, what: string): string {
  const r = text(v, 280);
  if (r.length < 5) throw new FormError(`Escribe ${what} (al menos 5 letras).`);
  return r;
}

// --------------------------------------------------------- substitutes

export interface SubstituteInput {
  userEmail: string;
  startsOn: IsoDate;
  endsOn: IsoDate | null;
  reason: string;
}

export function validateSubstitute(form: Record<string, string>, ctx: { candidates: string[]; today: IsoDate }): SubstituteInput {
  const userEmail = (form.usuario ?? "").trim().toLowerCase();
  if (!ctx.candidates.includes(userEmail)) throw new FormError("Elige quién va a suplir.");
  let startsOn: IsoDate;
  try {
    startsOn = assertIsoDate((form.desde ?? "").trim() || ctx.today);
  } catch {
    throw new FormError("Elige desde cuándo.");
  }
  if (startsOn < ctx.today) throw new FormError("La suplencia no puede empezar en el pasado.");
  let endsOn: IsoDate | null = null;
  if ((form.hasta ?? "").trim()) {
    try {
      endsOn = assertIsoDate(form.hasta!.trim());
    } catch {
      throw new FormError("Revisa la fecha de fin.");
    }
    if (endsOn < startsOn) throw new FormError("La fecha de fin debe ser después del inicio.");
  }
  return { userEmail, startsOn, endsOn, reason: reasonText(form.motivo, "el motivo") };
}

// ------------------------------------------------------------ directory

export interface PayeeInput {
  name: string;
  publicLabel: string;
  phone: string | null;
  whatsapp: boolean;
  email: string | null;
  services: string | null;
  /** Listed under "Frecuentes" in the Directorio. */
  featured: boolean;
}

export function validatePayee(form: Record<string, string>): PayeeInput {
  const name = text(form.nombre, 80);
  if (name.length < 2) throw new FormError("Escribe el nombre.");
  const publicLabel = text(form.etiqueta, 60) || name;
  let phone: string | null = null;
  if ((form.telefono ?? "").trim()) {
    try {
      phone = normalizePhone(form.telefono!);
    } catch (e) {
      throw new FormError((e as Error).message);
    }
  }
  const email = (form.correo ?? "").trim().toLowerCase() || null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new FormError("Revisa el correo.");
  // Keep the admin's line breaks: one service per line reads well as a list.
  const services =
    (form.servicios ?? "")
      .split(/\r?\n/)
      .map((l) => l.trim().replace(/\s+/g, " "))
      .filter(Boolean)
      .join("\n")
      .slice(0, 500) || null;
  return { name, publicLabel, phone, whatsapp: !!phone && form.whatsapp === "1", email, services, featured: form.frecuente === "1" };
}
