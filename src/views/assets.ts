import { CLIENT_JS } from "./client";
import { PWA_JS } from "./pwa";
import { STYLES } from "./styles";

/**
 * The stylesheet and scripts are linked with a version made from their
 * content (/styles.css?v=…), so browsers and the installed app can keep them
 * for a long time and still get each change the moment it's deployed: a new
 * version is a new address. The handlers in index.tsx cache versioned
 * requests for a year and unversioned ones for an hour.
 */
function version(text: string): string {
  // FNV-1a, 32 bits: enough to tell versions apart, not for security.
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

export const STYLES_HREF = `/styles.css?v=${version(STYLES)}`;
export const CLIENT_SRC = `/registro.js?v=${version(CLIENT_JS)}`;
export const PWA_SRC = `/pwa.js?v=${version(PWA_JS)}`;

export const assetCache = (versioned: boolean) => (versioned ? "public, max-age=31536000, immutable" : "public, max-age=3600");
