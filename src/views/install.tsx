import type { FC } from "hono/jsx";
import { raw } from "hono/html";
import type { PublicData } from "../db/public";
import type { Viewer } from "../db/session";
import { Icon, Layout } from "./components";
import { ICON_SVG } from "./icon";

/**
 * "Instalar en tu celular": how to put the site on the phone's home screen.
 * Without JavaScript it shows the steps for iPhone and Android; /pwa.js keeps
 * only this phone's, shows Chrome's install button when it offers one, and
 * says so when the page is already open as the installed app.
 */
export const InstalarPage: FC<{ data: PublicData; viewer?: Viewer }> = ({ data, viewer }) => (
  <Layout title="Instalar en tu celular" tab="instalar" buildingName={data.buildingName} term={data.term} viewer={viewer}>
    <main id="instalar">
      <section class="card stack install-intro">
        <span class="install-icon">{raw(ICON_SVG)}</span>
        <h2>Instala la app en tu celular</h2>
        <p>
          Tendrás el edificio en la pantalla de tu celular, como cualquier otra app: un toque y ya estás dentro. No se descarga de ninguna
          tienda, casi no ocupa espacio y no pide permisos.
        </p>
        <p id="ya-instalada" class="notice ok" hidden>
          <Icon name="check" /> Ya la estás usando como app.
        </p>
        <p id="instalada-ahora" class="notice ok" hidden>
          <Icon name="check" /> ¡Listo! Búscala en la pantalla de inicio de tu celular.
        </p>
        <div id="instalar-ahora" hidden>
          <button type="button" id="boton-instalar" class="btn primary-btn install-btn">
            Instalar la app
          </button>
        </div>
      </section>

      <div id="pasos" class="stack">
        <section id="pasos-iphone" class="card install-steps">
          <h3>En iPhone</h3>
          <ol>
            <li>
              Abre esta página en <b>Safari</b>. Si la abriste desde otra app, como WhatsApp o Facebook, ábrela primero en Safari.
            </li>
            <li>
              Toca el botón <span class="key" aria-label="Más">⋯</span> abajo, a la derecha, y luego{" "}
              <span class="key">
                <Icon name="share" /> Compartir
              </span>
              <span class="small muted block">
                En versiones anteriores, el botón <Icon name="share" size={14} /> Compartir ya está en la barra de abajo.
              </span>
            </li>
            <li>
              Desliza hacia abajo y toca{" "}
              <span class="key">
                <Icon name="plusSquare" /> Agregar a Inicio
              </span>
              <span class="small muted block">Puede decir “Agregar a pantalla de inicio”.</span>
            </li>
            <li>
              Deja activado <b>Abrir como app web</b> y toca <b>Agregar</b>.
            </li>
          </ol>
          <p class="small muted">Si tienes cuenta y la app no te reconoce, toca “Entrar” y escribe tu correo. Después ya no te lo pide.</p>
        </section>

        <section id="pasos-android" class="card install-steps">
          <h3>En Android</h3>
          <ol>
            <li>
              Abre esta página en <b>Chrome</b>.
            </li>
            <li>
              Toca el menú <span class="key" aria-label="Menú">⋮</span> arriba, a la derecha.
            </li>
            <li>
              Toca <b>Instalar app</b>.
              <span class="small muted block">Puede decir “Agregar a la pantalla principal”.</span>
            </li>
            <li>
              Confirma con <b>Instalar</b>.
            </li>
          </ol>
        </section>
      </div>
    </main>
  </Layout>
);

const OFFLINE_CSS = `
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#F7F6F2;color:#1d1b18;font-family:system-ui,sans-serif;text-align:center}
main{max-width:360px;display:flex;flex-direction:column;align-items:center;gap:14px}
svg{width:72px;height:72px}
h1{margin:0;font-size:1.6rem;color:#0E5A60}
p{margin:0;font-size:1.1rem;line-height:1.45}
button{font:inherit;font-size:1.1rem;font-weight:700;min-height:52px;width:100%;border:0;border-radius:12px;background:#0E5A60;color:#fff;margin-top:8px}
`;

/** Shown by the service worker when a page can't load. Self-contained: no fonts, styles or scripts to fetch. */
export const OfflinePage: FC = () => (
  <html lang="es">
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <meta name="robots" content="noindex, nofollow" />
      <meta name="theme-color" content="#0E5A60" />
      <title>Sin conexión · Providencia 2682</title>
      <style>{raw(OFFLINE_CSS)}</style>
    </head>
    <body>
      <main>
        {raw(ICON_SVG)}
        <h1>Sin conexión</h1>
        <p>No se pudo abrir la página. Revisa que tengas internet (Wi-Fi o datos) y vuelve a intentar.</p>
        <button type="button" onclick="location.reload()">
          Reintentar
        </button>
      </main>
    </body>
  </html>
);
