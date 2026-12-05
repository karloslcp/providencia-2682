import type { FC } from "hono/jsx";
import { formatPhone, telLink, whatsappLink } from "../domain/contact";
import { formatCents } from "../domain/money";
import type { DirectoryEntry, PayeeProfile } from "../db/directory";
import type { PublicData } from "../db/public";
import type { Viewer } from "../db/session";
import { Flash } from "./app";
import { Icon, Layout, ReceiptBadge } from "./components";
import { dayShortYear } from "./format";
import { CLIENT_SRC } from "./assets";

const firstLine = (s: string | null) => s?.split("\n")[0] ?? null;

const DirectoryList: FC<{ entries: DirectoryEntry[] }> = ({ entries }) => (
  <ul class="menu-list">
    {entries.map((p) => (
      <li data-search={[p.name, p.publicLabel, p.services ?? "", ...p.categories].join(" ").toLowerCase()}>
        <a href={`/app/directorio/${p.id}`}>
          <span class="menu-icon initial" aria-hidden="true">
            {p.name.trim().charAt(0).toUpperCase()}
          </span>
          <span class="menu-text">
            <b>{p.name}</b>
            <span class="small muted">{firstLine(p.services) ?? (p.categories.join(", ") || p.publicLabel)}</span>
            <span class="small muted">
              {p.lastJobOn ? `Último trabajo: ${dayShortYear(p.lastJobOn)}` : "Sin trabajos todavía"}
              {p.phone && " · Tiene teléfono"}
            </span>
          </span>
          <Icon name="chevron" size={18} />
        </a>
      </li>
    ))}
  </ul>
);

export const DirectorioPage: FC<{ data: PublicData; viewer: Viewer; entries: DirectoryEntry[]; canEdit: boolean; ok?: string }> = ({
  data,
  viewer,
  entries,
  canEdit,
  ok,
}) => (
  <Layout title="Directorio" tab="directorio" buildingName={data.buildingName} term={data.term} viewer={viewer}>
    <main>
      <h2 style="font-size:1.6rem">Directorio</h2>
      <Flash ok={ok} />
      <p class="muted" style="margin:0">
        Quienes le han cobrado al edificio: cómo contactarlos, qué hacen y sus últimos trabajos.
      </p>
      {canEdit && (
        <a class="btn" href="/app/directorio/nuevo">
          <Icon name="plus" size={18} /> Agregar a alguien
        </a>
      )}
      <label class="field">
        <span class="sr-only">Buscar</span>
        <input type="search" id="buscar" placeholder="Buscar: plomero, ferretería, agua…" autocomplete="off" />
      </label>
      <div id="directorio" class="stack">
        {entries.some((p) => p.featured) && (
          <section class="stack" data-group>
            <h2>Frecuentes</h2>
            <DirectoryList entries={entries.filter((p) => p.featured)} />
          </section>
        )}
        {entries.some((p) => !p.featured) && (
          <details class="others" data-group open={!entries.some((p) => p.featured)}>
            <summary>
              Otros que han cobrado alguna vez <span class="muted">({entries.filter((p) => !p.featured).length})</span>
            </summary>
            <DirectoryList entries={entries.filter((p) => !p.featured)} />
          </details>
        )}
      </div>
      <p class="muted" id="sin-resultados" hidden>
        Nadie coincide con la búsqueda.
      </p>
      <script src={CLIENT_SRC} defer />
    </main>
  </Layout>
);

export const PayeePage: FC<{
  data: PublicData;
  viewer: Viewer;
  profile: PayeeProfile;
  canEdit: boolean;
  canRecord?: boolean;
  all: boolean;
  ok?: string;
}> = ({ data, viewer, profile, canEdit, canRecord, all, ok }) => {
  const p = profile.payee;
  const jobs = all ? profile.jobs : profile.jobs.slice(0, 10);
  const liveJobs = profile.jobs.filter((j) => !j.voided).length;
  return (
    <Layout title={p.name} tab="directorio" buildingName={data.buildingName} term={data.term} viewer={viewer}>
      <main>
        <a href="/app/directorio">‹ Directorio</a>
        <Flash ok={ok} />
        <section class="card stack">
          <div class="row" style="align-items:flex-start">
            <div>
              <h2 style="font-size:1.5rem">{p.name}</h2>
              {p.publicLabel !== p.name && <p class="small muted" style="margin:4px 0 0">En público aparece como “{p.publicLabel}”</p>}
            </div>
            {canEdit && (
              <a href={`/app/directorio/${p.id}/editar`} style="white-space:nowrap">
                Editar
              </a>
            )}
          </div>
          {p.phone || p.email ? (
            <div class="stack" style="gap:10px">
              {p.phone && <b class="num" style="font-size:1.25rem">{formatPhone(p.phone)}</b>}
              {p.phone && (
                <div class={p.whatsapp ? "grid2" : ""}>
                  <a class="btn" href={telLink(p.phone)}>
                    Llamar
                  </a>
                  {p.whatsapp && (
                    <a class="btn" href={whatsappLink(p.phone)} target="_blank" rel="noopener">
                      WhatsApp
                    </a>
                  )}
                </div>
              )}
              {p.email && (
                <a class="btn secondary" href={`mailto:${p.email}`}>
                  {p.email}
                </a>
              )}
            </div>
          ) : (
            <p class="small muted" style="margin:0">
              Sin datos de contacto.{canEdit && " Puedes agregarlos con “Editar”."}
            </p>
          )}
        </section>

        {canRecord && (
          <a class="btn primary-btn record-btn" href={`/app/gastos/nuevo?beneficiario=${p.id}&volver=/app/directorio/${p.id}`}>
            <Icon name="receipt" size={22} />
            Registrar pago a {p.name}
          </a>
        )}

        {p.services && (
          <section class="stack" aria-labelledby="que-hace">
            <h2 id="que-hace">¿Qué hace?</h2>
            <ul class="card plain-list">
              {p.services.split("\n").map((s) => (
                <li>{s}</li>
              ))}
            </ul>
          </section>
        )}

        <section class="stack" aria-labelledby="trabajos">
          <h2 id="trabajos">Trabajos para el edificio</h2>
          {liveJobs > 0 ? (
            <p style="margin:0">
              {liveJobs} {liveJobs === 1 ? "pago" : "pagos"} por <b class="num">{formatCents(profile.totalCents)}</b> desde{" "}
              {dayShortYear(profile.firstJobOn!)}
              {profile.categories.length > 0 && <span class="muted"> · {profile.categories.join(", ")}</span>}
            </p>
          ) : (
            <p class="muted" style="margin:0">
              Todavía no hay gastos registrados con esta persona o negocio.
            </p>
          )}
          {(profile.employeeId !== null || (canEdit && profile.recurring.some((r) => r.active))) && (
            <div class="stack" style="gap:8px">
              {profile.employeeId !== null && (
                <a href="/app/personal">Ver su pago semanal y prestaciones ›</a>
              )}
              {profile.recurring
                .filter((r) => r.active && canEdit)
                .map((r) => (
                  <a href={`/app/recurrentes/${r.id}`}>Pago recurrente: {r.title} ›</a>
                ))}
            </div>
          )}
          {jobs.length > 0 && (
            <ul class="list">
              {jobs.map((j) => (
                <li class={j.voided ? "expense is-voided" : "expense"}>
                  <div class="row">
                    <a class="row-link" href={`/app/gastos/${j.id}`} style="font-weight:600">
                      {j.description}
                    </a>
                    <b class="num" style="white-space:nowrap">
                      {j.voided ? <s>{formatCents(j.amountCents)}</s> : formatCents(j.amountCents)}
                    </b>
                  </div>
                  <div class="meta">
                    <span>
                      {dayShortYear(j.spentOn)} · {j.category}
                      {j.voided && " · Anulado"}
                    </span>
                    {j.hasReceipt && <ReceiptBadge open />}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {!all && profile.jobs.length > jobs.length && (
            <a class="btn secondary" href={`/app/directorio/${p.id}?todos=1`}>
              Ver todos ({profile.jobs.length})
            </a>
          )}
        </section>
      </main>
    </Layout>
  );
};

export const PayeeFormPage: FC<{ data: PublicData; viewer: Viewer; id: number | null; values: Record<string, string>; error?: string }> = ({
  data,
  viewer,
  id,
  values,
  error,
}) => (
  <Layout title={id ? "Editar contacto" : "Agregar al directorio"} tab="directorio" buildingName={data.buildingName} term={data.term} viewer={viewer}>
    <main>
      <a href={id ? `/app/directorio/${id}` : "/app/directorio"}>‹ {id ? "Volver" : "Directorio"}</a>
      <h2 style="font-size:1.6rem">{id ? "Editar contacto" : "Agregar al directorio"}</h2>
      <Flash error={error} />
      <form method="post" action={id ? `/app/directorio/${id}/editar` : "/app/directorio/nuevo"} class="stack">
        <label class="field">
          Nombre
          <input name="nombre" required value={values.nombre ?? ""} placeholder="Persona o negocio" autocomplete="off" />
        </label>
        <label class="field">
          Cómo aparece en público
          <input name="etiqueta" value={values.etiqueta ?? ""} placeholder="Si es una persona: “Plomero”, “Jardinero”…" />
        </label>
        <p class="small muted" style="margin:0">
          Si es un negocio, deja vacío y se mostrará su nombre. Si es una persona, escribe su oficio: su nombre y sus datos solo se ven con
          sesión.{id && " Cambiarlo cambia también cómo se ven sus gastos anteriores."}
        </p>
        <label class="field">
          Teléfono
          <input name="telefono" type="tel" inputmode="tel" value={values.telefono ?? ""} placeholder="33 1234 5678" autocomplete="off" />
        </label>
        <label class="choice">
          <input type="checkbox" name="whatsapp" value="1" checked={values.whatsapp === "1"} /> Tiene WhatsApp en ese número
        </label>
        <label class="field">
          Correo <span class="small muted" style="font-weight:400">(opcional)</span>
          <input name="correo" type="email" value={values.correo ?? ""} autocomplete="off" />
        </label>
        <label class="choice wrap">
          <input type="checkbox" name="frecuente" value="1" checked={values.frecuente === "1"} />
          <span>
            Mostrar en Frecuentes
            <span class="small muted block">Si no, aparece abajo, en “Otros”</span>
          </span>
        </label>
        <label class="field">
          ¿Qué hace? <span class="small muted" style="font-weight:400">(una cosa por renglón)</span>
          <textarea name="servicios" rows={4} placeholder={"Plomería\nReparación de bombas de agua\nAtiende fines de semana"}>
            {values.servicios ?? ""}
          </textarea>
        </label>
        <button class="primary" type="submit">
          Guardar
        </button>
      </form>
    </main>
  </Layout>
);

/** /directorio when logged out: what's there, and how to get in. */
export const DirectorioLockedPage: FC<{ data: PublicData; count: number }> = ({ data, count }) => (
  <Layout title="Directorio" tab="directorio" buildingName={data.buildingName} term={data.term}>
    <main>
      <section class="card stack" style="text-align:center;align-items:center;padding:28px 20px">
        <span class="menu-icon" style="width:56px;height:56px">
          <Icon name="lock" size={28} />
        </span>
        <h2 style="font-size:1.5rem">Directorio</h2>
        <p style="margin:0">
          Los teléfonos y datos de {count > 0 ? `las ${count} personas y negocios` : "quienes"} que le han trabajado al edificio: plomería,
          luz, agua, limpieza y más.
        </p>
        <p class="muted" style="margin:0">
          Son datos personales, por eso solo se ven al iniciar sesión.
        </p>
        <a class="btn primary-btn" href="/app/directorio" style="width:100%">
          Entrar para verlo
        </a>
        <p class="small muted" style="margin:0">
          ¿No tienes acceso? Pídelo a la administración: solo necesitas un correo.
        </p>
      </section>
    </main>
  </Layout>
);
