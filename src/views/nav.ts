import type { Tab } from "./components";

/**
 * Where a recording form goes back to, and where it returns after saving:
 * the page it was opened from (?volver=…), so a payment started on Deptos
 * comes back to Deptos. Only these pages are accepted, so the parameter
 * can't send anyone to another site; anything else means the admin home.
 */
export interface ReturnTo {
  href: string;
  label: string;
  tab: Tab;
}

export function returnTo(volver: string | undefined, apartments: { number: number; label: string }[] = []): ReturnTo {
  const v = (volver ?? "").trim();
  if (v === "/app/deptos") return { href: v, label: "Departamentos", tab: "deptos" };
  if (v === "/app/gastos") return { href: v, label: "Gastos", tab: "gastos" };
  const depto = /^\/app\/deptos\/([0-9]{1,3})$/.exec(v);
  if (depto) {
    const apt = apartments.find((a) => a.number === Number(depto[1]));
    if (apt) return { href: v, label: apt.label, tab: "deptos" };
  }
  return { href: "/app/inicio", label: "Administración", tab: "inicio" };
}

/** Adds a confirmation message to a return address. */
export const withOk = (href: string, message: string) => `${href}${href.includes("?") ? "&" : "?"}ok=${encodeURIComponent(message)}`;
