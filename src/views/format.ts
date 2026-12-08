import type { IsoDate, Period } from "../domain/dates";

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

const month = (p: Period) => Number(p.slice(5, 7)) - 1;
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "2026-11" → "Noviembre 2026" */
export function monthTitle(p: Period): string {
  return `${capital(MESES.at(month(p))!)} ${p.slice(0, 4)}`;
}

/** "2026-11" → "noviembre 2026" */
export function monthLower(p: Period): string {
  return `${MESES.at(month(p))!} ${p.slice(0, 4)}`;
}

/** "2026-11" → "noviembre" */
export function monthName(p: Period): string {
  return MESES.at(month(p))!;
}

/** "2026-11" → "Nov" */
export function monthShort(p: Period): string {
  return capital(MESES_CORTOS.at(month(p))!);
}

/** "2026-11-27" → "27 nov" */
export function dayShort(d: IsoDate): string {
  return `${Number(d.slice(8, 10))} ${MESES_CORTOS.at(month(d))!}`;
}

/** "2026-11-27" → "27 nov 2026" */
export function dayShortYear(d: IsoDate): string {
  return `${dayShort(d)} ${d.slice(0, 4)}`;
}

/** "2026-11-28" → "28 de noviembre de 2026" */
export function dayLong(d: IsoDate): string {
  return `${Number(d.slice(8, 10))} de ${MESES.at(month(d))!} de ${d.slice(0, 4)}`;
}

/** Consecutive periods as "junio 2025 a marzo 2026"; a single one as "junio 2025". */
export function periodRange(periods: readonly Period[]): string {
  if (periods.length === 0) return "";
  const first = periods[0]!;
  const last = periods.at(-1)!;
  if (first === last) return monthLower(first);
  // Same year: "octubre a noviembre 2026"; otherwise "junio 2025 a marzo 2026".
  return first.slice(0, 4) === last.slice(0, 4)
    ? `${MESES.at(month(first))!} a ${monthLower(last)}`
    : `${monthLower(first)} a ${monthLower(last)}`;
}

export const MONTH_NAMES = MESES;
