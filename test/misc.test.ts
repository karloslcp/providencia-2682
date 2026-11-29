import { describe, expect, it } from "vitest";
import { benefits, vacationDays } from "../src/domain/benefits";
import { addMonths, completedYears, lastDay, todayIn } from "../src/domain/dates";
import { formatCents, parseCents } from "../src/domain/money";
import { nextDue, reminderState } from "../src/domain/recurring";
import { effectiveRole, type RoleGrant } from "../src/domain/roles";

describe("dates", () => {
  it("a month's charge is due on its last day", () => {
    expect(lastDay("2026-11")).toBe("2026-11-30");
    expect(lastDay("2028-02")).toBe("2028-02-29");
  });

  it("monthly steps keep the anchor day instead of drifting", () => {
    const feb = addMonths("2027-01-31", 1, 31);
    expect(feb).toBe("2027-02-28");
    expect(addMonths(feb, 1, 31)).toBe("2027-03-31");
  });

  it("completed years count like birthdays", () => {
    expect(completedYears("2003-04-01", "2027-03-31")).toBe(23);
    expect(completedYears("2003-04-01", "2027-04-01")).toBe(24);
  });

  it("today is taken in Guadalajara's time zone", () => {
    // 03:00 UTC on Dec 1 is still Nov 30 in Mexico City (UTC-6).
    expect(todayIn("America/Mexico_City", new Date("2026-12-01T03:00:00Z"))).toBe("2026-11-30");
  });
});

describe("money", () => {
  it("formats and parses pesos without floating-point errors", () => {
    expect(formatCents(1_088_880)).toBe("$10,888.80");
    expect(parseCents("$1,000.5")).toBe(100_050);
    expect(parseCents("790")).toBe(79_000);
    expect(() => parseCents("12.345")).toThrow();
    expect(() => parseCents("abc")).toThrow();
  });
});

describe("benefits (LFT)", () => {
  it("vacation days follow the art. 76 table", () => {
    expect([1, 2, 5, 6, 10, 11, 16, 21, 24, 25, 26].map(vacationDays)).toEqual([12, 14, 20, 22, 22, 24, 26, 28, 28, 28, 30]);
  });

  it("23 years of service: 28 vacation days, daily salary rounded to centavos first", () => {
    // A made-up employee: $1,050 a week since 2003-04-01.
    const b = benefits(105_000, "2003-04-01", "2026-11-19");
    expect(b.years).toBe(23);
    expect(b.dailyCents).toBe(15_000); // $150.00
    expect(b.aguinaldoCents).toBe(225_000); // 15 days
    expect(b.vacationDays).toBe(28);
    expect(b.vacationPayCents).toBe(420_000);
    expect(b.primaVacacionalCents).toBe(105_000); // 25%
  });

  it("rounds the daily salary before multiplying, as the Sheet does", () => {
    // $1,000 a week is $142.857… a day: $142.86 × 15 = $2,142.90, not $2,142.86.
    expect(benefits(100_000, "2020-01-01", "2026-01-01").aguinaldoCents).toBe(214_290);
  });
});

describe("recurring expenses", () => {
  it("weekly, monthly and bimonthly steps", () => {
    expect(nextDue("2026-12-04", { every: 1, unit: "week", startsOn: "2026-01-02" })).toBe("2026-12-11");
    expect(nextDue("2026-12-10", { every: 1, unit: "month", startsOn: "2026-01-10" })).toBe("2027-01-10");
    expect(nextDue("2026-12-15", { every: 2, unit: "month", startsOn: "2026-02-15" })).toBe("2027-02-15");
  });

  it("shows a reminder from remind_days_before, and overdue after the date", () => {
    expect(reminderState("2026-12-04", 3, "2026-11-28")).toEqual({ kind: "later" });
    expect(reminderState("2026-12-04", 7, "2026-11-28")).toEqual({ kind: "upcoming", daysLeft: 6 });
    expect(reminderState("2026-11-28", 3, "2026-11-28")).toEqual({ kind: "due-today" });
    expect(reminderState("2026-11-26", 3, "2026-11-28")).toEqual({ kind: "overdue", daysLate: 2 });
  });
});

describe("effectiveRole", () => {
  const grants: RoleGrant[] = [
    { userEmail: "admin@example.com", role: "administracion", startsOn: "2026-01-01", endsOn: "2027-01-15", revokedAt: null },
    { userEmail: "sub@example.com", role: "administracion", startsOn: "2026-12-10", endsOn: "2026-12-24", revokedAt: null },
    { userEmail: "gone@example.com", role: "administracion", startsOn: "2026-01-01", endsOn: "2026-12-31", revokedAt: "2026-06-01" },
  ];
  const user = (email: string, baseRole: "vecino" | "superadmin" = "vecino", active = true) => ({ email, baseRole, active });

  it("edit rights come only from a grant covering today", () => {
    expect(effectiveRole(user("admin@example.com"), grants, "2026-11-28")).toBe("administracion");
    expect(effectiveRole(user("Admin@Example.com"), grants, "2027-01-15")).toBe("administracion");
    expect(effectiveRole(user("admin@example.com"), grants, "2027-01-16")).toBe("vecino");
  });

  it("a substitute edits only during their dates", () => {
    expect(effectiveRole(user("sub@example.com"), grants, "2026-12-09")).toBe("vecino");
    expect(effectiveRole(user("sub@example.com"), grants, "2026-12-10")).toBe("administracion");
  });

  it("revoked grants, inactive and unknown users", () => {
    expect(effectiveRole(user("gone@example.com"), grants, "2026-11-28")).toBe("vecino");
    expect(effectiveRole(user("admin@example.com", "vecino", false), grants, "2026-11-28")).toBeNull();
    expect(effectiveRole(undefined, grants, "2026-11-28")).toBeNull();
  });

  it("superadmins can always edit", () => {
    expect(effectiveRole(user("karlos@example.com", "superadmin"), [], "2026-11-28")).toBe("superadmin");
  });
});
