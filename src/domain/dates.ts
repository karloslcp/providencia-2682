/** A calendar date, 'YYYY-MM-DD'. */
export type IsoDate = string;
/** A billing period, 'YYYY-MM'. */
export type Period = string;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const PERIOD = /^\d{4}-\d{2}$/;

export function assertIsoDate(d: string): IsoDate {
  if (!ISO_DATE.test(d) || Number.isNaN(Date.parse(`${d}T00:00:00Z`))) {
    throw new Error(`Not an ISO date: ${d}`);
  }
  return d;
}

export function assertPeriod(p: string): Period {
  if (!PERIOD.test(p)) throw new Error(`Not a period: ${p}`);
  const month = Number(p.slice(5, 7));
  if (month < 1 || month > 12) throw new Error(`Not a period: ${p}`);
  return p;
}

/** Today's date in the given IANA time zone, e.g. America/Mexico_City. */
export function todayIn(timeZone: string, now: Date = new Date()): IsoDate {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function periodOf(date: IsoDate): Period {
  return date.slice(0, 7);
}

export function addMonthsToPeriod(p: Period, n: number): Period {
  const y = Number(p.slice(0, 4));
  const m = Number(p.slice(5, 7)) - 1 + n;
  const year = y + Math.floor(m / 12);
  const month = ((m % 12) + 12) % 12;
  return `${String(year).padStart(4, "0")}-${String(month + 1).padStart(2, "0")}`;
}

export function daysInMonth(p: Period): number {
  const y = Number(p.slice(0, 4));
  const m = Number(p.slice(5, 7));
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function firstDay(p: Period): IsoDate {
  return `${p}-01`;
}

/** A charge for period p is due on this day. */
export function lastDay(p: Period): IsoDate {
  return `${p}-${String(daysInMonth(p)).padStart(2, "0")}`;
}

/** Periods from `from` to `to`, both included. */
export function periodsBetween(from: Period, to: Period): Period[] {
  const out: Period[] = [];
  for (let p = from; p <= to; p = addMonthsToPeriod(p, 1)) out.push(p);
  return out;
}

function toUtc(d: IsoDate): Date {
  return new Date(`${d}T00:00:00Z`);
}

function fromUtc(d: Date): IsoDate {
  return d.toISOString().slice(0, 10);
}

export function addDays(d: IsoDate, n: number): IsoDate {
  const t = toUtc(d);
  t.setUTCDate(t.getUTCDate() + n);
  return fromUtc(t);
}

/** Whole days from a to b (negative if b is earlier). */
export function daysBetween(a: IsoDate, b: IsoDate): number {
  return Math.round((toUtc(b).getTime() - toUtc(a).getTime()) / 86_400_000);
}

/**
 * Adds n months, keeping `anchorDay` as the day of the month when possible
 * and clamping to the month's last day otherwise. Passing the original day
 * avoids drift: Jan 31 → Feb 28 → Mar 31, not Mar 28.
 */
export function addMonths(d: IsoDate, n: number, anchorDay: number = Number(d.slice(8, 10))): IsoDate {
  const p = addMonthsToPeriod(periodOf(d), n);
  const day = Math.min(anchorDay, daysInMonth(p));
  return `${p}-${String(day).padStart(2, "0")}`;
}

/** Completed years between two dates, as on a birthday. */
export function completedYears(from: IsoDate, on: IsoDate): number {
  const years = Number(on.slice(0, 4)) - Number(from.slice(0, 4));
  return on.slice(5) >= from.slice(5) ? years : years - 1;
}

/** The instant a local calendar day begins in a time zone, as an ISO timestamp in UTC. */
export function startOfDayIn(timeZone: string, day: IsoDate): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const midnightUtc = Date.UTC(y, m - 1, d);
  const offsetAt = (t: number) => {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-US", {
        timeZone,
        hourCycle: "h23",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
        .formatToParts(new Date(t))
        .map((p) => [p.type, p.value]),
    );
    return Date.UTC(+parts.year!, +parts.month! - 1, +parts.day!, +parts.hour!, +parts.minute!, +parts.second!) - t;
  };
  let t = midnightUtc - offsetAt(midnightUtc);
  t = midnightUtc - offsetAt(t); // again, in case the offset changes that day
  return new Date(t).toISOString();
}
