import { describe, expect, it } from "vitest";
import type { PrivateExtras } from "../src/db/private";
import type { Viewer } from "../src/db/session";
import { formatCents } from "../src/domain/money";
import type { PublicData } from "../src/db/public";
import { dayShort, monthTitle, periodRange } from "../src/views/format";
import { apartmentRows, deptoModel, gastosModel, pickPeriod, resumenModel } from "../src/views/model";
import { deptoNav, returnTo, withOk } from "../src/views/nav";
import { DeptoPage, DeptosPage, GastosPage, MiDeptoLockedPage, ResumenPage } from "../src/views/pages";
import { PayeePage } from "../src/views/directory";
import { GastoPage } from "../src/views/record";
import type { DueBill } from "../src/views/recurring";

const TODAY = "2026-11-29";

/** Two apartments, two months, a few expenses: small enough to reason about. */
function fixture(): PublicData {
  return {
    buildingName: "Providencia 2682",
    openingBalanceCents: 0,
    apartments: [
      { id: 1, number: 1, label: "Depto 1" },
      { id: 2, number: 2, label: "Depto 2" },
    ],
    buildingFees: [{ amountCents: 100_000, effectiveFrom: "2026-10" }],
    overrides: [{ apartmentId: 1, amountCents: 79_000, effectiveFrom: "2026-10" }],
    charges: [
      { id: 1, apartmentId: 1, period: "2026-10", kind: "monthly", amountCents: 79_000 },
      { id: 2, apartmentId: 1, period: "2026-11", kind: "monthly", amountCents: 79_000 },
      { id: 3, apartmentId: 2, period: "2026-10", kind: "monthly", amountCents: 100_000 },
      { id: 4, apartmentId: 2, period: "2026-11", kind: "monthly", amountCents: 100_000 },
    ],
    payments: [
      { id: 10, apartmentId: 2, paidOn: "2026-10-05", amountCents: 100_000 },
      { id: 11, apartmentId: 2, paidOn: "2026-11-03", amountCents: 75_000 },
      { id: 12, apartmentId: 1, paidOn: "2026-10-20", amountCents: 79_000 },
    ],
    expenses: [
      { id: 20, spentOn: "2026-10-10", categoryId: 3, category: "Agua", amountCents: 50_000, title: "SIAPA – Agua", hasReceipt: true },
      { id: 21, spentOn: "2026-11-05", categoryId: 1, category: "Limpieza", amountCents: 120_000, title: "Personal de limpieza – Pago semanal", hasReceipt: false },
    ],
    categories: [
      { id: 1, name: "Limpieza" },
      { id: 3, name: "Agua" },
    ],
    skips: [{ dueOn: "2026-11-15", title: "CFE – Electricidad", reason: "El recibo no ha llegado" }],
    voidedPayments: [],
    voidedExpenses: [],
    changes: [],
    term: { apartmentLabel: "Depto 2", startedAt: "2026-01-10T18:00:00Z" },
  };
}

const html = async (el: unknown) => String(await (el as { toString(): string | Promise<string> }).toString());

describe("formatting", () => {
  it("writes months and dates in Spanish", () => {
    expect(monthTitle("2026-11")).toBe("Noviembre 2026");
    expect(dayShort("2026-11-05")).toBe("5 nov");
    expect(periodRange(["2026-10", "2026-11"])).toBe("octubre a noviembre 2026");
    expect(periodRange(["2025-06", "2025-07", "2026-03"])).toBe("junio 2025 a marzo 2026");
  });
});

describe("pickPeriod", () => {
  it("clamps to the months that exist and ignores garbage", () => {
    const d = fixture();
    expect(pickPeriod(undefined, d, TODAY)).toBe("2026-11");
    expect(pickPeriod("2026-10", d, TODAY)).toBe("2026-10");
    expect(pickPeriod("2020-01", d, TODAY)).toBe("2026-10");
    expect(pickPeriod("2099-01", d, TODAY)).toBe("2026-11");
    expect(pickPeriod("'; DROP TABLE", d, TODAY)).toBe("2026-11");
  });
});

const VIEWER: Viewer = {
  email: "vecina@example.com",
  name: "Vecina",
  apartmentId: 1,
  role: "vecino",
  holdsTerm: false,
  handoverPending: false,
  handoverToConfirm: false,
  rightsSince: null,
};
const PRIV: PrivateExtras = { tenantNames: new Map(), expenses: new Map(), attachments: new Map(), payments: new Map() };

describe("resumen", () => {
  it("computes the month and each apartment's status", async () => {
    const m = resumenModel(fixture(), "2026-11", TODAY);
    expect(m.report.fondosInicioCents).toBe(179_000 - 50_000);
    expect(m.report.fondosDisponiblesCents).toBe(129_000 + 75_000 - 120_000);
    expect(m.apartments.map((a) => a.status.kind)).toEqual(["mes-en-curso", "mes-en-curso"]);
    expect(m.nav).toMatchObject({ prev: "2026-10", next: null, isCurrent: true });

    const page = await html(<ResumenPage data={fixture()} today={TODAY} host="providencia2682.fyi" m={m} />);
    expect(page).not.toContain("$840.00"); // available funds: masked in public
    const loggedIn = await html(
      <ResumenPage data={fixture()} today={TODAY} host="providencia2682.fyi" m={m} viewer={VIEWER} priv={PRIV} />,
    );
    expect(loggedIn).toContain("$840.00");
    expect(page).toContain("Pago parcial");
    expect(page).toContain("faltan $250.00");
    expect(page).not.toMatch(/undefined|NaN/);
  });

  it("past months show statuses as of their last day", () => {
    const m = resumenModel(fixture(), "2026-10", TODAY);
    expect(m.nav.asOf).toBe("2026-10-31");
    expect(m.apartments.map((a) => a.status.kind)).toEqual(["al-corriente", "al-corriente"]);
  });
});

describe("depto", () => {
  it("shows each month's state and what each payment covered", async () => {
    const m = deptoModel(fixture(), 2, TODAY)!;
    expect(m.feeCents).toBe(100_000);
    expect(m.months.find((x) => x.period === "2026-10")?.state).toBe("paid");
    expect(m.months.find((x) => x.period === "2026-11")).toMatchObject({ state: "partial", remainingCents: 25_000 });
    expect(m.payments.map((p) => p.covers)).toEqual(["Cubrió parte de noviembre 2026", "Cubrió octubre 2026"]);

    const page = await html(<DeptoPage path="/app/deptos/1" back={null} tab="deptos" data={fixture()} today={TODAY} host="" m={m} />);
    expect(page).toContain("Parcial $250");
    expect(page).not.toMatch(/undefined|NaN/);
  });

  it("an exception's fee is shown as the apartment's fee", () => {
    expect(deptoModel(fixture(), 1, TODAY)?.feeCents).toBe(79_000);
  });

  it("unknown apartments are null (404)", () => {
    expect(deptoModel(fixture(), 99, TODAY)).toBeNull();
  });
});

describe("gastos", () => {
  it("lists the month's expenses, skipped bills and their reasons", async () => {
    const m = gastosModel(fixture(), "2026-11", TODAY, null);
    expect(m.expenses.map((e) => e.id)).toEqual([21]);
    expect(m.skips).toHaveLength(1);
    const page = await html(<GastosPage data={fixture()} today={TODAY} host="" m={m} />);
    expect(page).toContain("El recibo no ha llegado");
    expect(page).not.toMatch(/undefined|NaN/);
  });

  it("ignores a category that has nothing that month", () => {
    expect(gastosModel(fixture(), "2026-11", TODAY, 3).categoryId).toBeNull();
    expect(gastosModel(fixture(), "2026-10", TODAY, 3).expenses).toHaveLength(1);
  });
});

describe("corrections stay visible", () => {
  function withCorrections(): PublicData {
    const d = fixture();
    d.voidedPayments = [{ id: 13, apartmentId: 1, paidOn: "2026-10-21", amountCents: 79_000, voidedOn: "2026-11-02", voidedAt: "2026-11-02T17:00:00.000Z", voidReason: "Se registró dos veces" }];
    d.voidedExpenses = [
      { id: 22, spentOn: "2026-11-06", categoryId: 3, category: "Agua", amountCents: 9_900, title: "SIAPA – Agua", hasReceipt: false, voidedOn: "2026-11-07", voidedAt: "2026-11-07T17:00:00.000Z", voidReason: "Monto equivocado" },
    ];
    d.changes = [
      { kind: "fee", on: "2026-11-20", at: "2026-11-20T17:00:00.000Z", change: { kind: "standard-keep-exceptions", amountCents: 110_000, from: "2027-01" }, replacedCharges: 0 },
      { kind: "handover", on: "2026-11-25", at: "2026-11-25T17:00:00.000Z", fromLabel: "Depto 2", toLabel: "Depto 1", totalCents: 500_000, differenceCents: -10_000 },
    ];
    return d;
  }

  it("lists voided expenses struck through, without counting them", async () => {
    const m = gastosModel(withCorrections(), "2026-11", TODAY, null);
    expect(m.totalCents).toBe(120_000);
    expect(m.expenses.map((e) => [e.id, e.voidReason])).toEqual([
      [22, "Monto equivocado"],
      [21, undefined],
    ]);
    const page = await html(<GastosPage data={withCorrections()} today={TODAY} host="" m={m} />);
    expect(page).toContain("Anulado: Monto equivocado");
  });

  it("keeps a voided payment in the apartment's history, without applying it", () => {
    const m = deptoModel(withCorrections(), 1, TODAY)!;
    expect(m.payments.find((p) => p.id === 13)).toMatchObject({ voidReason: "Se registró dos veces", covers: "" });
    expect(m.status).toEqual(deptoModel(fixture(), 1, TODAY)!.status);
  });

  it("explains each change in the month it was made, newest first", () => {
    const m = resumenModel(withCorrections(), "2026-11", TODAY);
    expect(m.changes.map((c) => c.text)).toEqual([
      "Depto 2 traspasó la administración a Depto 1.",
      "La cuota general cambia a $1,100.00 desde enero 2027.",
      "Se anuló el gasto “SIAPA – Agua” por $99.00 del 6 de noviembre de 2026.",
      "Se anuló un pago de Depto 1 por $790.00 del 21 de octubre de 2026. Esto cambió las cifras de octubre 2026.",
    ]);
    expect(m.changes[0]!.textWithFunds).toBe("Depto 2 traspasó la administración a Depto 1 con $5,000.00.");
    expect(m.changes[0]!.detail).toBe("Faltaron $100.00 respecto a los registros.");
    expect(resumenModel(withCorrections(), "2026-10", TODAY).changes).toEqual([]);
  });
});

describe("funds on the public summary", () => {
  it("never sends the available funds to a logged-out visitor", async () => {
    const d = fixture();
    const m = resumenModel(d, "2026-11", TODAY);
    const publicPage = await html(<ResumenPage data={d} today={TODAY} host="" m={m} />);
    expect(publicPage).not.toContain(formatCents(m.report.fondosDisponiblesCents));
    expect(publicPage).not.toContain(formatCents(m.report.fondosInicioCents));
    expect(publicPage).toContain("Los fondos se ven al iniciar sesión");
    // What came in and went out this month stays public.
    expect(publicPage).toContain(formatCents(m.report.gastosCents));
  });
});

describe("recording from the tabs", () => {
  const ADMIN: Viewer = { ...VIEWER, email: "admin@example.com", role: "administracion", holdsTerm: true };

  it("shows the buttons only to whoever can record", async () => {
    const rows = apartmentRows(fixture(), "2026-11", TODAY);
    const admin = await html(<DeptosPage period="2026-11" report={resumenModel(fixture(), "2026-11", TODAY).report} data={fixture()} today={TODAY} host="" rows={rows} viewer={ADMIN} priv={PRIV} canRecord />);
    expect(admin).toContain('href="/app/pagos/nuevo?volver=/app/deptos"');
    const neighbour = await html(<DeptosPage period="2026-11" report={resumenModel(fixture(), "2026-11", TODAY).report} data={fixture()} today={TODAY} host="" rows={rows} viewer={VIEWER} priv={PRIV} canRecord={false} />);
    expect(neighbour).not.toContain("/app/pagos/nuevo");
    const publicPage = await html(<DeptosPage period="2026-11" report={resumenModel(fixture(), "2026-11", TODAY).report} data={fixture()} today={TODAY} host="" rows={rows} />);
    expect(publicPage).not.toContain("/app/pagos/nuevo");

    const g = gastosModel(fixture(), "2026-11", TODAY, null);
    expect(await html(<GastosPage data={fixture()} today={TODAY} host="" m={g} viewer={ADMIN} priv={PRIV} canRecord />)).toContain(
      'href="/app/gastos/nuevo?volver=/app/gastos"',
    );
    expect(await html(<GastosPage data={fixture()} today={TODAY} host="" m={g} viewer={VIEWER} priv={PRIV} />)).not.toContain("/app/gastos/nuevo");
  });

  it("an apartment's page opens the form with that apartment chosen", async () => {
    const m = deptoModel(fixture(), 2, TODAY)!;
    const page = await html(<DeptoPage path="/app/deptos/1" back={null} tab="deptos" data={fixture()} today={TODAY} host="" m={m} viewer={ADMIN} priv={PRIV} canRecord ok="Pago registrado." />);
    expect(page).toContain("/app/pagos/nuevo?depto=2&amp;volver=/app/deptos/2");
    expect(page).toContain("Registrar pago de Depto 2");
    expect(page).toContain("Pago registrado.");
  });

  it("goes back only to the pages it knows", () => {
    const apts = fixture().apartments;
    expect(returnTo("/app/deptos", apts)).toEqual({ href: "/app/deptos", label: "Departamentos", tab: "deptos" });
    expect(returnTo("/app/deptos/2", apts)).toEqual({ href: "/app/deptos/2", label: "Depto 2", tab: "deptos" });
    expect(returnTo("/app/gastos", apts).tab).toBe("gastos");
    for (const bad of [undefined, "", "/app/deptos/99", "https://evil.example", "//evil.example", "/app/deptos?x=1", "/app/usuarios"]) {
      expect(returnTo(bad, apts).href).toBe("/app/inicio");
    }
    expect(withOk("/app/deptos", "Pago de Depto 2 registrado.")).toBe("/app/deptos?ok=Pago%20de%20Depto%202%20registrado.");
  });

  it("a Directorio contact opens the expense form with that payee chosen, and back", async () => {
    const profile = {
      payee: { id: 7, name: "Plomería Pérez", publicLabel: "Plomero", phone: null, whatsapp: false, email: null, services: null, featured: true },
      categories: [],
      jobs: [],
      totalCents: 0,
      firstJobOn: null,
      employeeId: null,
      recurring: [],
    };
    const admin = await html(<PayeePage data={fixture()} viewer={ADMIN} profile={profile} canEdit canRecord />);
    expect(admin).toContain("/app/gastos/nuevo?beneficiario=7&amp;volver=/app/directorio/7");
    expect(admin).toContain("Registrar pago a Plomería Pérez");
    const neighbour = await html(<PayeePage data={fixture()} viewer={VIEWER} profile={profile} canEdit={false} canRecord={false} />);
    expect(neighbour).not.toContain("/app/gastos/nuevo");

    const payees = [{ id: 7, name: "Plomería Pérez" }];
    expect(returnTo("/app/directorio/7", [], payees)).toEqual({ href: "/app/directorio/7", label: "Plomería Pérez", tab: "directorio" });
    expect(returnTo("/app/directorio/8", [], payees).href).toBe("/app/inicio");
  });

  const AGUA: DueBill = {
    bill: {
      id: 4, title: "SIAPA", publicDescription: "SIAPA – Agua", payeeId: 9, payeeName: "SIAPA", publicLabel: "SIAPA", categoryId: 3,
      employeeId: null, amountCents: null, nextDueOn: "2026-12-02", remindDaysBefore: 3, active: true, every: 2, unit: "month", startsOn: "2026-02-02",
    },
    state: { kind: "overdue", daysLate: 3 },
    expectedCents: null,
  };

  it("Gastos shows Por pagar to whoever can pay, returning there", async () => {
    const g = gastosModel(fixture(), "2026-11", TODAY, null);
    const page = await html(<GastosPage data={fixture()} today={TODAY} host="" m={g} viewer={ADMIN} priv={PRIV} canRecord due={[AGUA]} />);
    expect(page).toContain('id="por-pagar"');
    expect(page).toContain('action="/app/recurrentes/4/pagar"');
    expect(page).toContain('name="volver" value="/app/gastos"');
    expect(page).toContain("Registrar pago");
    expect(await html(<GastosPage data={fixture()} today={TODAY} host="" m={g} viewer={ADMIN} priv={PRIV} canRecord due={[]} />)).not.toContain(
      'id="por-pagar"',
    );
  });

  it("the expense form carries the pending bills, off until the payee and category match", async () => {
    const options = { apartments: [], categories: [{ id: 3, name: "Agua" }], payees: [], earliest: "2025-11-01" } as never;
    const page = await html(
      <GastoPage data={fixture()} viewer={ADMIN} options={options} todayIso={TODAY} values={{}} back={returnTo("/app/gastos")} due={[AGUA]} />,
    );
    expect(page).toMatch(/class="due-match" data-payee="9" data-cat="3"[^>]*hidden/);
    expect(page).toMatch(/name="recurrente" value="4:2026-12-02" checked="" disabled=""/);
  });
});

describe("notifications for neighbours", () => {
  it("asks on Resumen, and offers the box only on their own apartment", async () => {
    const r = resumenModel(fixture(), "2026-11", TODAY);
    const resumen = await html(<ResumenPage data={fixture()} today={TODAY} host="" m={r} viewer={VIEWER} priv={PRIV} />);
    expect(resumen).toMatch(/id="avisos-invitacion"[^>]*data-resumen="1"/);
    expect(resumen).toContain("¿Te avisamos de tu cuota?");

    const own = await html(<DeptoPage path="/app/deptos/1" back={null} tab="deptos" data={fixture()} today={TODAY} host="" m={deptoModel(fixture(), 1, TODAY)!} viewer={VIEWER} priv={PRIV} />);
    expect(own).toContain('id="avisos"');
    const other = await html(<DeptoPage path="/app/deptos/1" back={null} tab="deptos" data={fixture()} today={TODAY} host="" m={deptoModel(fixture(), 2, TODAY)!} viewer={VIEWER} priv={PRIV} />);
    expect(other).not.toContain('id="avisos"');
    expect(other).not.toMatch(/data-resumen=/);

    const noApartment = await html(<ResumenPage data={fixture()} today={TODAY} host="" m={r} viewer={{ ...VIEWER, apartmentId: null }} priv={PRIV} />);
    expect(noApartment).not.toContain("avisos-invitacion");
  });
});

describe("Mi depto and Deptos", () => {
  const ADMIN: Viewer = { ...VIEWER, email: "admin@example.com", role: "administracion", holdsTerm: true };
  const tabs = (page: string) => [...page.matchAll(/<nav class="tabs"[\s\S]*?<\/nav>/g)].map((m) => m[0])[0] ?? "";

  it("neighbours and the public get Mi depto; admins get Deptos", async () => {
    const r = resumenModel(fixture(), "2026-11", TODAY);
    const publicPage = tabs(await html(<ResumenPage data={fixture()} today={TODAY} host="" m={r} />));
    expect(publicPage).toContain('href="/mi-depto"');
    expect(publicPage).not.toContain("deptos");
    const neighbour = tabs(await html(<ResumenPage data={fixture()} today={TODAY} host="" m={r} viewer={VIEWER} priv={PRIV} />));
    expect(neighbour).toContain('href="/app/mi-depto"');
    const admin = tabs(await html(<ResumenPage data={fixture()} today={TODAY} host="" m={r} viewer={ADMIN} priv={PRIV} />));
    expect(admin).toContain('href="/app/deptos"');
    expect(admin).not.toContain("mi-depto");
  });

  it("Resumen's list sends back to Resumen; Mi depto has no back link", async () => {
    const r = resumenModel(fixture(), "2026-11", TODAY);
    expect(await html(<ResumenPage data={fixture()} today={TODAY} host="" m={r} viewer={ADMIN} priv={PRIV} />)).toContain("/app/deptos/1?desde=resumen");
    expect(deptoNav({ loggedIn: true, admin: true, own: false, fromResumen: true })).toEqual({ back: { href: "/app/", label: "Resumen" }, tab: "resumen" });
    expect(deptoNav({ loggedIn: true, admin: true, own: true, fromResumen: false })).toEqual({
      back: { href: "/app/deptos", label: "Departamentos" },
      tab: "deptos",
    });
    expect(deptoNav({ loggedIn: true, admin: false, own: true, fromResumen: false }).tab).toBe("midepto");
    expect(deptoNav({ loggedIn: false, admin: false, own: false, fromResumen: true }).back.href).toBe("/");

    const mine = await html(
      <DeptoPage data={fixture()} today={TODAY} host="" m={deptoModel(fixture(), 1, TODAY)!} path="/app/mi-depto" back={null} tab="midepto" viewer={VIEWER} priv={PRIV} />,
    );
    expect(mine).not.toContain('class="back"');
    expect(mine).toMatch(/href="\/app\/mi-depto\?anio=\d{4}"|aria-disabled/);
  });

  it("Deptos carries the month's collection, and the public Mi depto invites to log in", async () => {
    const rows = apartmentRows(fixture(), "2026-11", TODAY);
    const page = await html(
      <DeptosPage period="2026-11" report={resumenModel(fixture(), "2026-11", TODAY).report} data={fixture()} today={TODAY} host="" rows={rows} viewer={ADMIN} priv={PRIV} canRecord />,
    );
    expect(page).toContain("Cobranza de noviembre");
    const locked = await html(<MiDeptoLockedPage data={fixture()} />);
    expect(locked).toContain('href="/app/mi-depto"');
  });
});

describe("long lists show the first few", () => {
  it("shows 5, then 5 more at a time in the same list, and back to 5", async () => {
    const job = (i: number) => ({
      id: i, spentOn: `2026-${String(12 - i).padStart(2, "0")}-01`, description: `Trabajo ${i}`, amountCents: 1000, category: "Mantenimiento",
      voided: false, hasReceipt: false,
    });
    const profile = {
      payee: { id: 7, name: "Plomería Pérez", publicLabel: "Plomero", phone: null, whatsapp: false, email: null, services: null, featured: true },
      categories: [], jobs: [1, 2, 3, 4, 5, 6, 7].map(job), totalCents: 7000, firstJobOn: "2026-05-01", employeeId: null, recurring: [],
    };
    const first = await html(<PayeePage data={fixture()} viewer={VIEWER} profile={profile as never} canEdit={false} />);
    expect(first.match(/Trabajo \d/g)).toEqual(["Trabajo 1", "Trabajo 2", "Trabajo 3", "Trabajo 4", "Trabajo 5"]);
    expect(first).toMatch(/<a class="btn secondary" href="\/app\/directorio\/7\?ver=10#trabajos-lista" data-more="true">Ver 2 más/);
    expect(first).toMatch(/data-less="true" hidden=""/);

    // "Ver 2 más" (?ver=10): the same list, grown; no more to show, and "Ver menos" back to 5.
    const all = await html(<PayeePage data={fixture()} viewer={VIEWER} profile={profile as never} canEdit={false} ver={10} />);
    expect(all.match(/Trabajo \d/g)).toHaveLength(7);
    expect(all.match(/<ul class="list" id="trabajos-lista">/g)).toHaveLength(1);
    expect(all).toMatch(/data-more="true" hidden=""/);
    expect(all).toMatch(/href="\/app\/directorio\/7\?ver=5#trabajos-lista" data-less="true">/);
  });

  it("reads ?ver= as a multiple of 5, at least 5", async () => {
    const { pageSize } = await import("../src/views/components");
    expect([undefined, "", "abc", "3", "5", "12", "15", "-10", "99999"].map(pageSize)).toEqual([5, 5, 5, 5, 5, 10, 15, 5, 2000]);
  });
});
