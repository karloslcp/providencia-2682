import { assertIsoDate, type IsoDate } from "./dates";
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
  method: "cash" | "transfer";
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
    method: method(form.metodo),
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
