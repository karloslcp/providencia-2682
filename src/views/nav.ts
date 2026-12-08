import type { Tab } from "./components";

/**
 * Where a recording form goes back to, and where it returns after saving:
 * the page it was opened from (?volver=…), so a payment started on Deptos
 * comes back to Deptos, and an expense started on a Directorio contact goes
 * back to that contact. Only these pages are accepted, so the parameter
 * can't send anyone to another site; anything else means the admin home.
 */
export interface ReturnTo {
  href: string;
  label: string;
  tab: Tab;
}

export function returnTo(
  volver: string | undefined,
  apartments: { number: number; label: string }[] = [],
  payees: { id: number; name: string }[] = [],
): ReturnTo {
  const v = (volver ?? "").trim();
  if (v === "/app/deptos") return { href: v, label: "Departamentos", tab: "deptos" };
  if (v === "/app/gastos") return { href: v, label: "Gastos", tab: "gastos" };
  const depto = /^\/app\/deptos\/([0-9]{1,3})$/.exec(v);
  if (depto) {
    const apt = apartments.find((a) => a.number === Number(depto[1]));
    if (apt) return { href: v, label: apt.label, tab: "deptos" };
  }
  const payee = /^\/app\/directorio\/([0-9]{1,9})$/.exec(v);
  if (payee) {
    const p = payees.find((x) => x.id === Number(payee[1]));
    if (p) return { href: v, label: p.name, tab: "directorio" };
  }
  return { href: "/app/inicio", label: "Administración", tab: "inicio" };
}

/** Adds a confirmation message to a return address. */
export const withOk = (href: string, message: string) => `${href}${href.includes("?") ? "&" : "?"}ok=${encodeURIComponent(message)}`;

/**
 * An apartment's page: which tab is lit and where its back link goes. From
 * Resumen's list (?desde=resumen) it goes back to Resumen; an admin otherwise
 * came from Deptos; everyone else only has Resumen's list.
 */
export function deptoNav(opts: { loggedIn: boolean; admin: boolean; own: boolean; fromResumen: boolean }): {
  back: { href: string; label: string };
  tab: Tab;
} {
  const base = opts.loggedIn ? "/app" : "";
  const resumen = { href: `${base}/`, label: "Resumen" };
  if (opts.fromResumen || !opts.admin) return { back: resumen, tab: !opts.fromResumen && opts.own ? "midepto" : "resumen" };
  return { back: { href: "/app/deptos", label: "Departamentos" }, tab: "deptos" };
}
