import type { FC } from "hono/jsx";
import { Icon } from "./components";

/**
 * Receipts from a phone: "Tomar foto" opens the camera, "Elegir archivo"
 * the gallery or files (for a PDF from paying online). Several can be added,
 * each shown with a preview and a way to remove it.
 *
 * Without JavaScript both inputs are named "archivos" and submit as they
 * are. With it (registro.js), photos are shrunk, collected in the hidden
 * input, and the two buttons only add to the list.
 */
export const ReceiptPicker: FC<{ title?: string; required?: boolean }> = ({ title = "Comprobante", required }) => (
  <div class="field receipts" data-receipts data-required={required ? "" : undefined}>
    <span>
      {title}{" "}
      <span class="small muted" style="font-weight:400">
        {required ? "" : "(opcional)"}
      </span>
    </span>
    <div class="grid2">
      <label class="btn pick">
        <Icon name="camera" size={20} />
        Tomar foto
        <input class="sr-only" name="archivos" type="file" accept="image/*" capture="environment" data-pick />
      </label>
      <label class="btn secondary pick">
        <Icon name="file" size={20} />
        Elegir archivo
        <input class="sr-only" name="archivos" type="file" accept="image/*,application/pdf" multiple data-pick />
      </label>
    </div>
    <ul class="receipt-list" aria-live="polite" />
    <input type="file" multiple hidden data-receipts-out />
  </div>
);
