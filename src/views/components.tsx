import type { Child, FC } from "hono/jsx";
import type { ApartmentStatus } from "../domain/ledger";
import { formatCents } from "../domain/money";
import type { Period } from "../domain/dates";
import { monthLower, monthTitle, dayShortYear } from "./format";
import type { Viewer } from "../db/session";
import { canGetAvisos, canRecord } from "../domain/roles";
import { avisosCopy } from "./avisos-copy";
import { STYLES_HREF, PWA_SRC } from "./assets";

export type Tab = "resumen" | "deptos" | "midepto" | "gastos" | "personal" | "usuarios" | "inicio" | "traspaso" | "directorio" | "instalar";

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
  share: (
    <>
      <path d="M5.5 6H4.5a1 1 0 00-1 1v6.5a1 1 0 001 1h7a1 1 0 001-1V7a1 1 0 00-1-1h-1" />
      <path d="M8 1.5v8M5.5 4L8 1.5 10.5 4" />
    </>
  ),
  plusSquare: (
    <>
      <rect x="2" y="2" width="12" height="12" rx="3" />
      <path d="M8 5v6M5 8h6" />
    </>
  ),
  bell: (
    <>
      <path d="M4 11.5V7a4 4 0 018 0v4.5l1.2 1.3H2.8z" />
      <path d="M6.5 14.2a1.6 1.6 0 003 0" />
    </>
  ),
  phone: (
    <>
      <rect x="4" y="1.5" width="8" height="13" rx="1.8" />
      <path d="M7 12.2h2" />
    </>
  ),
  eye: (
    <>
      <path d="M1.2 8S3.6 3.5 8 3.5 14.8 8 14.8 8 12.4 12.5 8 12.5 1.2 8 1.2 8z" />
      <circle cx="8" cy="8" r="2.2" />
    </>
  ),
  coins: (
    <>
      <ellipse cx="8" cy="4.5" rx="5" ry="2" />
      <path d="M3 4.5v3.5c0 1.1 2.2 2 5 2s5-.9 5-2V4.5M3 8v3.5c0 1.1 2.2 2 5 2s5-.9 5-2V8" />
    </>
  ),
  repeat: (
    <>
      <path d="M2.5 7V6a2 2 0 012-2h8.5M11 2l2 2-2 2" />
      <path d="M13.5 9v1a2 2 0 01-2 2H3M5 14l-2-2 2-2" />
    </>
  ),
  people: (
    <>
      <circle cx="6" cy="5.5" r="2.3" />
      <path d="M1.8 13.5c.4-2.3 2.1-3.6 4.2-3.6s3.8 1.3 4.2 3.6" />
      <path d="M10.8 3.5a2.2 2.2 0 010 4.2M12.2 9.9c1.2.5 1.9 1.6 2.1 3.1" />
    </>
  ),
  swap: (
    <>
      <path d="M2 5h11M10 2l3 3-3 3" />
      <path d="M14 11H3M6 8l-3 3 3 3" />
    </>
  ),
  person: (
    <>
      <circle cx="8" cy="5" r="2.6" />
      <path d="M3 14c.5-2.8 2.5-4.4 5-4.4s4.5 1.6 5 4.4" />
    </>
  ),
  shield: <path d="M8 1.5l5.5 2v4.2c0 3.2-2.3 5.7-5.5 6.8-3.2-1.1-5.5-3.6-5.5-6.8V3.5z" />,
  qr: (
    <>
      <rect x="2" y="2" width="4.5" height="4.5" />
      <rect x="9.5" y="2" width="4.5" height="4.5" />
      <rect x="2" y="9.5" width="4.5" height="4.5" />
      <path d="M9.5 9.5h1.5v1.5M14 9.5v4.5h-4.5v-1.5M12.5 12.5" />
    </>
  ),
  receipt: (
    <>
      <path d="M3.5 1.5h9v13l-1.8-1.2-1.8 1.2-1.9-1.2-1.8 1.2-1.7-1.2z" />
      <path d="M6 5.5h4M6 8.5h4" />
    </>
  ),
  book: (
    <>
      <path d="M3 2.5h8.5a1.5 1.5 0 011.5 1.5v10H4.5A1.5 1.5 0 013 12.5z" />
      <path d="M3 12.5A1.5 1.5 0 014.5 11H13M6 5.5h4" />
    </>
  ),
  wallet: (
    <>
      <rect x="1.8" y="4" width="12.4" height="9.5" rx="1.5" />
      <path d="M1.8 6.5h12.4M10.5 9.8h1.5" />
    </>
  ),
};

export type IconName = keyof typeof icon;

/**
 * Marks an expense with receipts. In public it's locked ("Con comprobante");
 * logged in, it invites a tap ("Ver comprobante"), since the row opens the expense.
 */
export const ReceiptBadge: FC<{ open: boolean }> = ({ open }) => (
  <span class={open ? "receipt-badge open" : "receipt-badge"}>
    <Icon name={open ? "eye" : "lock"} size={14} />
    {open ? "Ver comprobante" : "Con comprobante"}
  </span>
);

export const Icon: FC<{ name: IconName; size?: number }> = ({ name, size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    {icon[name]}
  </svg>
);

/**
 * Long lists show 5 items; "Ver 5 más" adds the next 5 to the same list, as
 * many times as there are more, and "Ver menos" goes back to the first 5.
 * Both are links to the same page with ?ver=N (how many to show), so they
 * work without JavaScript by reloading; /pwa.js does it in place instead.
 */
export const PAGE = 5;

/** How many items a list shows, from ?ver=N: a multiple of 5, at least 5. */
export function pageSize(ver: string | undefined): number {
  const n = Math.floor(Number(ver) / PAGE) * PAGE;
  return Number.isFinite(n) && n >= PAGE ? Math.min(n, 2000) : PAGE;
}

/**
 * The buttons under a list. list: the id of the <ul>. href: this page's
 * address without ver. shown: how many it shows; remaining: how many more
 * there are (at least; only whether it's 0 and up to 5 matters).
 */
export const Paging: FC<{ list: string; href: string; shown: number; remaining: number }> = ({ list, href, shown, remaining }) => {
  const at = (n: number) => `${href}${href.includes("?") ? "&" : "?"}ver=${n}#${list}`;
  return (
    <div class="paging" data-paging={list} data-step={String(PAGE)}>
      <a class="btn secondary" href={at(shown + PAGE)} data-more hidden={remaining <= 0}>
        Ver {Math.min(PAGE, Math.max(remaining, 1))} más
      </a>
      <a class="link-button" href={at(PAGE)} data-less hidden={shown <= PAGE}>
        Ver menos
      </a>
    </div>
  );
};

/** Admins see the Deptos tab and the admin home; their role, not whether recording is paused right now. */
export const administers = (v: { role: Viewer["role"] }) => canRecord(v.role, false);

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
  // Admins get the list of every apartment (with the month's collection); everyone else, their own apartment.
  // Logged out, "Mi depto" invites to log in.
  const tabs: [Tab, string, string][] = [
    ["resumen", `${base}/`, "Resumen"],
    viewer && administers(viewer) ? ["deptos", "/app/deptos", "Deptos"] : ["midepto", `${base}/mi-depto`, "Mi depto"],
    ["gastos", `${base}/gastos`, "Gastos"],
  ];
  return (
    <html lang="es">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex, nofollow" />
        <title>{`${title} · ${buildingName}`}</title>
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="icon" href="/favicon.png" type="image/png" sizes="32x32" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <meta name="theme-color" content="#0E5A60" />
        <meta name="apple-mobile-web-app-title" content="Provi 2682" />
        <meta name="mobile-web-app-capable" content="yes" />
        <script src={PWA_SRC} defer />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible+Next:wght@400;600;700&display=swap" />
        <link rel="stylesheet" href={STYLES_HREF} />
      </head>
      <body>
        <a class="skip" href="#contenido">Ir al contenido</a>
        {!viewer && (
          // Logged out: show what logging in opens up, so neighbours ask for access.
          <div class="session">
            <div class="wrap">
              <span>¿Eres vecino?</span>
              <span class="session-links">
                <a href="/directorio" aria-current={tab === "directorio" ? "page" : undefined}>
                  <Icon name="lock" size={13} /> Directorio
                </a>
                <a href="/app/">Entrar</a>
              </span>
            </div>
          </div>
        )}
        {viewer && (
          <div class="session">
            <div class="wrap">
              <span>
                <Icon name="lock" size={14} /> {viewer.name} · <b>{ROLE_NAMES[viewer.role]}</b>
              </span>
              <span class="session-links">
                {viewer.handoverToConfirm && (
                  <a href="/app/traspaso" aria-current={tab === "traspaso" ? "page" : undefined} class="attention">
                    Confirmar traspaso
                  </a>
                )}
                {viewer.role === "administracion" || viewer.role === "superadmin" ? (
                  <a href="/app/inicio" aria-current={tab === "inicio" ? "page" : undefined}>
                    Administrar
                  </a>
                ) : (
                  <>
                    <a href="/app/directorio" aria-current={tab === "directorio" ? "page" : undefined}>
                      Directorio
                    </a>
                    <a href="/app/personal" aria-current={tab === "personal" ? "page" : undefined}>
                      Personal
                    </a>
                  </>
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
          {viewer && canGetAvisos(viewer) && (
            // Asked of everyone with an account: in the installed app on any page, in the browser on Resumen.
            // On an iPhone without the app installed, it offers the steps to install it instead. /pwa.js decides.
            <section
              id="avisos-invitacion"
              class="card stack avisos-invite"
              aria-labelledby="avisos-invitacion-titulo"
              data-resumen={tab === "resumen" ? "1" : undefined}
              hidden
            >
              <h2 id="avisos-invitacion-titulo">
                <Icon name="bell" size={20} /> {avisosCopy(viewer).inviteTitle}
              </h2>
              <p>{avisosCopy(viewer).inviteBody}</p>
              <p data-variante="instalar" hidden>
                En iPhone, los avisos llegan a la app instalada. Instálala y actívalos desde ahí.
              </p>
              <div class="actions">
                <button type="button" class="primary" data-accion="activar" data-variante="pedir">
                  Sí, avisarme
                </button>
                <a class="btn primary-btn" href="/app/instalar" data-variante="instalar" hidden>
                  Ver cómo instalarla
                </a>
                <button type="button" class="link-button" data-accion="ahora-no">
                  Ahora no
                </button>
              </div>
            </section>
          )}
          {children}
        </div>
        {tab !== "instalar" && (
          // Hidden once the site is open as the installed app (styles.ts).
          <footer class="site-foot">
            <div class="wrap">
              <a class="install-link" href={`${base}/instalar`}>
                <Icon name="phone" /> Instalar en tu celular
              </a>
            </div>
          </footer>
        )}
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
