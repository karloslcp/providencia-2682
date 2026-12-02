import type { FC } from "hono/jsx";
import { raw } from "hono/html";
import { QR_SVG } from "./qr";

const CSS = `
@page{size:letter;margin:16mm}
*{box-sizing:border-box}
body{margin:0;font-family:"Atkinson Hyperlegible Next",system-ui,sans-serif;color:#1d1b18;background:#f4f1ea}
.sheet{max-width:8.5in;min-height:11in;margin:24px auto;padding:.7in .6in;background:#fff;display:flex;flex-direction:column;align-items:center;text-align:center;gap:18px;box-shadow:0 1px 6px rgba(0,0,0,.12)}
h1{font-size:54px;margin:0;color:#0f5a5f;letter-spacing:-.5px}
.sub{font-size:26px;margin:0;color:#3d3a35}
.qr{width:4.6in;height:4.6in;margin:12px 0}
.qr svg{width:100%;height:100%;display:block}
.step{font-size:28px;margin:0;font-weight:700}
.or{font-size:22px;margin:0;color:#57534c}
.url{font-size:40px;font-weight:700;margin:0;color:#0f5a5f}
.note{font-size:20px;margin:auto 0 0;color:#57534c;border-top:2px solid #e6e1d6;padding-top:16px;width:100%}
.actions{text-align:center;margin:20px}
.actions button{font:inherit;font-size:18px;font-weight:700;padding:12px 22px;border-radius:12px;border:0;background:#0f5a5f;color:#fff;cursor:pointer}
.actions a{display:block;margin-top:12px;color:#0f5a5f}
@media print{body{background:#fff}.sheet{margin:0;box-shadow:none;min-height:auto;height:calc(11in - 32mm);padding:0}.actions{display:none}}
`;

/** A letter-size poster for the lobby: scan the code, or type the address. */
export const PosterPage: FC<{ buildingName: string; host: string }> = ({ buildingName, host }) => (
  <html lang="es">
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <meta name="robots" content="noindex, nofollow" />
      <title>{`Cartel con código QR · ${buildingName}`}</title>
      <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
      <link rel="icon" href="/favicon.png" type="image/png" sizes="32x32" />
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible+Next:wght@400;700&display=swap" />
      <style>{raw(CSS)}</style>
    </head>
    <body>
      <div class="actions">
        <button type="button" onclick="window.print()">
          Imprimir o guardar como PDF
        </button>
        <a href="/app/inicio">‹ Volver</a>
      </div>
      <main class="sheet">
        <h1>{buildingName}</h1>
        <p class="sub">Cuotas de mantenimiento y gastos del edificio</p>
        <div class="qr" role="img" aria-label={`Código QR que abre ${host}`}>
          {raw(QR_SVG)}
        </div>
        <p class="step">Apunta la cámara de tu celular al código</p>
        <p class="or">o escribe en el navegador:</p>
        <p class="url">{host}</p>
        <p class="note">
          Aquí puedes ver qué departamentos están al corriente y en qué se gasta el dinero. Para ver los comprobantes y todos los detalles,
          pide tu acceso a la administración.
        </p>
      </main>
    </body>
  </html>
);
