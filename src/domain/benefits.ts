import { completedYears, type IsoDate } from "./dates";
import type { Cents } from "./money";

/**
 * Paid vacation days by completed years of service, Ley Federal del Trabajo
 * art. 76 as reformed in force since 2023-01-01: 12 days after the first
 * year, +2 a year up to 20 days at five years, then +2 every five years
 * (6–10: 22, 11–15: 24, 16–20: 26, 21–25: 28, ...).
 * These are legal minimums; confirm with an accountant.
 */
export function vacationDays(years: number): number {
  if (years < 1) return 0;
  if (years <= 5) return 12 + 2 * (years - 1);
  return 22 + 2 * Math.floor((years - 6) / 5);
}

export const AGUINALDO_DAYS = 15; // LFT art. 87 minimum
export const PRIMA_VACACIONAL_RATE = 0.25; // LFT art. 80 minimum

export interface Benefits {
  years: number;
  dailyCents: Cents;
  aguinaldoCents: Cents;
  vacationDays: number;
  vacationPayCents: Cents;
  primaVacacionalCents: Cents;
}

/** Rounds the daily salary to centavos first, as the Sheet does, so the results match it. */
export function benefits(weeklyCents: Cents, startDate: IsoDate, on: IsoDate): Benefits {
  const years = completedYears(startDate, on);
  const dailyCents = Math.round(weeklyCents / 7);
  const days = vacationDays(years);
  const vacationPayCents = days * dailyCents;
  return {
    years,
    dailyCents,
    aguinaldoCents: AGUINALDO_DAYS * dailyCents,
    vacationDays: days,
    vacationPayCents,
    primaVacacionalCents: Math.round(vacationPayCents * PRIMA_VACACIONAL_RATE),
  };
}
