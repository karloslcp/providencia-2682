import type { Child, FC } from "hono/jsx";
import type { ApartmentStatus } from "../domain/ledger";
import { formatCents } from "../domain/money";
import type { Period } from "../domain/dates";
import { monthLower, monthTitle, dayShortYear } from "./format";
import type { Viewer } from "../db/session";

export type Tab = "resumen" | "deptos" | "gastos" | "personal" | "usuarios" | "inicio" | "traspaso";

const ROLE_NAMES = { publico: "Público", vecino: "Vecino", administracion: "Administración", superadmin: "Superadmin" } as const;

const icon = {
  check: <path d="M3 8.5l3.2 3L13 4.5" />,
  plus: <path d="M8 3v10M3 8h10" />,
  clock: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 5v3.2l2 1.4" />
    </>
  ),
  alert: (
    <>
      <path d="M8 1.8L15 14H1z" />
      <path d="M8 6.2v3.6M8 11.8v.1" />
    </>
  ),
  lock: (
    <>
      <rect x="3" y="7" width="10" height="7.5" rx="1.5" />
      <path d="M5.5 7V5a2.5 2.5 0 015 0v2" />
    </>
  ),
  camera: (
    <>
      <path d="M1.5 5.5a1 1 0 011-1h2l1.2-2h4.6l1.2 2h2a1 1 0 011 1v7a1 1 0 01-1 1h-11a1 1 0 01-1-1z" />
      <circle cx="8" cy="8.8" r="2.6" />
    </>
  ),
  file: (
    <>
      <path d="M4 1.5h5l3.5 3.5v9.5H4z" />
      <path d="M9 1.5V5h3.5" />
    </>
  ),
  chevron: <path d="M6 3.5L10.5 8 6 12.5" />,
};

export const Icon: FC<{ name: keyof typeof icon; size?: number }> = ({ name, size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    {icon[name]}
  </svg>
);

export const Layout: FC<{
  title: string;
  tab: Tab | null;
  buildingName: string;
  term: { apartmentLabel: string; startedAt: string } | null;
  header?: Child;
  children?: Child;
  /** The logged-in user, under /app. */
  viewer?: Viewer;
}> = ({ title, tab, buildingName, term, header, children, viewer }) => {
  const base = viewer ? "/app" : "";
  const tabs: [Tab, string, string][] = [
    ["resumen", `${base}/`, "Resumen"],
    ["deptos", `${base}/deptos`, "Deptos"],
    ["gastos", `${base}/gastos`, "Gastos"],
  ];
  return (
    <html lang="es">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex, nofollow" />
        <title>{`${title} · ${buildingName}`}</title>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible+Next:wght@400;600;700&display=swap" />
        <link rel="stylesheet" href="/styles.css" />
      </head>
      <body>
        <a class="skip" href="#contenido">Ir al contenido</a>
        {viewer && (
          <div class="session">
            <div class="wrap">
              <span>
                <Icon name="lock" size={14} /> {viewer.name} · <b>{ROLE_NAMES[viewer.role]}</b>
              </span>
              <span class="session-links">
                {(viewer.role === "administracion" || viewer.role === "superadmin") && (
                  <a href="/app/inicio" aria-current={tab === "inicio" ? "page" : undefined}>
                    Administrar
                  </a>
                )}
                {(viewer.holdsTerm || viewer.role === "superadmin" || viewer.handoverToConfirm) && (
                  <a href="/app/traspaso" aria-current={tab === "traspaso" ? "page" : undefined} class={viewer.handoverToConfirm ? "attention" : undefined}>
                    Traspaso
                  </a>
                )}
                <a href="/app/personal" aria-current={tab === "personal" ? "page" : undefined}>
                  Personal
                </a>
                {viewer.role === "superadmin" && (
                  <a href="/app/usuarios" aria-current={tab === "usuarios" ? "page" : undefined}>
                    Usuarios
                  </a>
                )}
                <a href="/cdn-cgi/access/logout">Salir</a>
              </span>
            </div>
          </div>
        )}
        {header ?? (
          <header class="top">
            <div class="wrap">
              <h1>
                <a href={`${base}/`}>{buildingName}</a>
              </h1>
              <p class="sub">Cuotas de mantenimiento y gastos</p>
              {term && (
                <p class="pill-admin">
                  Administra: {term.apartmentLabel} · desde {dayShortYear(term.startedAt.slice(0, 10))}
                </p>
              )}
              <nav class="tabs" aria-label="Secciones">
                {tabs.map(([key, href, label]) => (
                  <a href={href} aria-current={tab === key ? "page" : undefined}>
                    {label}
                  </a>
                ))}
              </nav>
            </div>
          </header>
        )}
        <div class="wrap" id="contenido">
          {children}
        </div>
      </body>
    </html>
  );
};

export const MonthSwitcher: FC<{ base: string; period: Period; prev: Period | null; next: Period | null; eyebrow?: string; extra?: Child }> = ({
  base,
  period,
  prev,
  next,
  eyebrow,
  extra,
}) => {
  const href = (p: Period) => `${base}${base.includes("?") ? "&" : "?"}mes=${p}`;
  return (
    <div class="month">
      {prev ? (
        <a class="round" href={href(prev)} aria-label={`Mes anterior: ${monthLower(prev)}`}>
          ‹
        </a>
      ) : (
        <span class="round" aria-disabled="true" />
      )}
      <div class="label">
        {eyebrow && <div class="eyebrow">{eyebrow}</div>}
        <div class="name">{monthTitle(period)}</div>
        {extra}
      </div>
      {next ? (
        <a class="round" href={href(next)} aria-label={`Mes siguiente: ${monthLower(next)}`}>
          ›
        </a>
      ) : (
        <span class="round" aria-disabled="true" />
      )}
    </div>
  );
};

/** The status as a word plus an icon; colour only reinforces it. */
export const StatusPill: FC<{ status: ApartmentStatus; large?: boolean }> = ({ status, large }) => {
  const lg = large ? " lg" : "";
  switch (status.kind) {
    case "al-corriente":
      return (
        <span class={`status ok${lg}`}>
          <Icon name="check" />
          Al corriente
        </span>
      );
    case "saldo-a-favor":
      return (
        <span class={`status ok${lg}`}>
          <Icon name="plus" />
          Saldo a favor
        </span>
      );
    case "mes-en-curso":
      return (
        <span class={`status info${lg}`}>
          <Icon name="clock" />
          {status.partial ? "Pago parcial" : "Mes en curso"}
        </span>
      );
    case "con-adeudos":
      return (
        <span class={`status warn${lg}`}>
          <Icon name="alert" />
          Con adeudos
        </span>
      );
  }
};

/** One line under the pill saying what's owed or in favour. */
export function statusDetail(status: ApartmentStatus): string | null {
  switch (status.kind) {
    case "al-corriente":
      return null;
    case "saldo-a-favor":
      return `${formatCents(status.creditCents)} a favor`;
    case "mes-en-curso":
      return status.partial ? `faltan ${formatCents(status.owedCents)}` : null;
    case "con-adeudos":
      return `debe ${formatCents(status.owedCents)} · ${status.months} ${status.months === 1 ? "mes" : "meses"}`;
  }
}
