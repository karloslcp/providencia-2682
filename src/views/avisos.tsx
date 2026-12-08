import type { FC } from "hono/jsx";
import { Icon } from "./components";

/**
 * "Avisos en este celular", on the admin home and on your own apartment's
 * page: turn notifications on or off for this phone, and send a test. Without
 * JavaScript or without the keys configured it stays hidden; /pwa.js shows
 * the part that fits this phone. intro: what they'll be told about.
 */
export const AvisosBox: FC<{ intro: string }> = ({ intro }) => (
  <section id="avisos" class="card stack avisos" aria-labelledby="avisos-titulo" hidden>
    <h2 id="avisos-titulo">
      <Icon name="bell" size={20} /> Avisos en este celular
    </h2>
    <div data-estado="apagado" class="stack" hidden>
      <p>{intro}</p>
      <button type="button" class="primary" data-accion="activar">
        Activar avisos en este celular
      </button>
    </div>
    <div data-estado="encendido" class="stack" hidden>
      <p class="notice ok">
        <Icon name="check" /> Los avisos están activados en este celular.
      </p>
      <div class="actions">
        <button type="button" class="secondary" data-accion="prueba">
          Enviar aviso de prueba
        </button>
        <button type="button" class="link-button" data-accion="desactivar">
          Desactivar
        </button>
      </div>
    </div>
    <p data-estado="bloqueado" hidden>
      Los avisos están bloqueados para esta página. Para recibirlos, permítelos en los ajustes de notificaciones de tu celular o
      navegador, y vuelve a abrir esta página.
    </p>
    <p data-estado="ios" hidden>
      En iPhone, los avisos solo llegan a la app instalada. <a href="/app/instalar">Instálala</a> y actívalos desde ahí.
    </p>
    <p data-estado="no" hidden>
      Este navegador no puede recibir avisos. Prueba desde Chrome en Android o desde la app instalada en iPhone.
    </p>
    <p data-estado="error" hidden>
      No se pudieron activar los avisos. Vuelve a intentarlo en un momento.
    </p>
    <p class="small muted" data-mensaje role="status" />
  </section>
);
