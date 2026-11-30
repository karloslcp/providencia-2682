/** Phone numbers as people type them in Mexico: 33 1234 5678, (33) 1234-5678, +52 33 1234 5678. */

/** Digits only, keeping a leading +. Throws on anything that isn't a plausible phone number. */
export function normalizePhone(raw: string): string {
  const trimmed = raw.trim();
  const plus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  if (!/^[\d\s()+.\-]+$/.test(trimmed) || digits.length < 8 || digits.length > 15) {
    throw new Error("Escribe el teléfono con números, por ejemplo 33 1234 5678.");
  }
  return plus ? `+${digits}` : digits;
}

/** For display: 33 1234 5678 for 10-digit Mexican numbers, the digits as stored otherwise. */
export function formatPhone(phone: string): string {
  const local = phone.startsWith("+52") && phone.length === 13 ? phone.slice(3) : phone;
  return /^\d{10}$/.test(local) ? `${local.slice(0, 2)} ${local.slice(2, 6)} ${local.slice(6)}` : phone;
}

/** A tel: link that works from any phone. */
export const telLink = (phone: string) => `tel:${phone.length === 10 && !phone.startsWith("+") ? `+52${phone}` : phone}`;

/** wa.me wants the full international number without +; a 10-digit number is Mexican. */
export function whatsappLink(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return `https://wa.me/${digits.length === 10 ? `52${digits}` : digits}`;
}
