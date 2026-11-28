import { describe, expect, it } from "vitest";
import { monthlyReport } from "../src/domain/report";
import type { Charge, Payment } from "../src/domain/ledger";

/**
 * A synthetic history shaped to give the Sheet's November 2026 "Resumen":
 *   Fondos a inicio de mes          $19,254.70
 *   Cuotas pagadas en el mes         $7,000.00
 *   Gastos del mes                  $15,365.90
 *   Fondos disponibles              $10,888.80
 *   Cuotas del mes aún no pagadas    $4,790.00  (Deptos 1, 3, 4, 7, 10)
 *   Cuotas anteriores aún no pagadas     $0.00
 * The real import is checked against the Sheet month by month.
 */
describe("monthlyReport", () => {
  const fee = (apt: number) => (apt === 1 ? 79_000 : 100_000);
  let id = 1;
  const charges: Charge[] = [];
  for (const period of ["2026-10", "2026-11"]) {
    for (let apt = 1; apt <= 10; apt++) {
      charges.push({ id: id++, apartmentId: apt, period, kind: "monthly", amountCents: fee(apt) });
    }
  }
  const payments: Payment[] = [];
  const pay = (apartmentId: number, paidOn: string, amountCents: number) => payments.push({ id: id++, apartmentId, paidOn, amountCents });

  // October: everyone but Depto 7 pays October. Depto 8 also pays November and December ahead.
  for (let apt = 1; apt <= 10; apt++) if (apt !== 7) pay(apt, "2026-10-05", apt === 8 ? 300_000 : fee(apt));
  // November, matching the Sheet's "Pagos del Mes".
  pay(2, "2026-11-03", 100_000);
  pay(5, "2026-11-04", 200_000); // November and December
  pay(6, "2026-11-04", 200_000);
  pay(7, "2026-11-12", 100_000); // late October
  pay(9, "2026-11-06", 100_000);

  const octoberIncome = 79_000 + 7 * 100_000 + 300_000; // 1,079,000
  const expenses = [
    // Before November: whatever brings the opening funds to $19,254.70.
    { id: id++, spentOn: "2026-10-15", categoryId: 1, amountCents: octoberIncome - 1_925_470 },
    // November: Limpieza $12,942.90 and Agua $2,423.00.
    { id: id++, spentOn: "2026-11-19", categoryId: 1, amountCents: 1_294_290 },
    { id: id++, spentOn: "2026-11-10", categoryId: 3, amountCents: 242_300 },
  ];

  const report = monthlyReport({ openingBalanceCents: 0, charges, payments, expenses }, "2026-11", "2026-11-28");

  it("reproduces every line of the Sheet's November report", () => {
    expect(report.fondosInicioCents).toBe(1_925_470);
    expect(report.cuotasPagadasCents).toBe(700_000);
    expect(report.gastosCents).toBe(1_536_590);
    expect(report.fondosDisponiblesCents).toBe(1_088_880);
    expect(report.cuotasMesNoPagadasCents).toBe(479_000);
    expect(report.cuotasAnterioresNoPagadasCents).toBe(0);
  });

  it("breaks the month's expenses down by category", () => {
    expect(report.gastosPorCategoria.get(1)).toBe(1_294_290);
    expect(report.gastosPorCategoria.get(3)).toBe(242_300);
  });

  it("for a past month, counts through its last day", () => {
    expect(monthlyReport({ openingBalanceCents: 0, charges, payments, expenses }, "2026-10", "2026-11-28").asOf).toBe("2026-10-31");
  });
});
