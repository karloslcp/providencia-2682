/**
 * Installing the site as an app on a phone (a Progressive Web App): the
 * manifest, a small service worker and the script that offers to install.
 * The installed app is the same site in its own window; nothing is stored
 * on the phone except the "Sin conexión" page.
 */

/** Where the installed app opens: decides between the logged-in and the public home (see /abrir). */
export const START_URL = "/abrir";

export const MANIFEST = JSON.stringify(
  {
    id: "/",
    name: "Providencia 2682",
    short_name: "Providencia 2682",
    description: "Cuotas de mantenimiento y gastos del edificio",
    lang: "es-MX",
    dir: "ltr",
    start_url: START_URL,
    scope: "/",
    display: "standalone",
    background_color: "#F7F6F2",
    theme_color: "#0E5A60",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/favicon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
  },
  null,
  2,
);

/** The page shown when a page can't load because there's no connection. */
export const OFFLINE_URL = "/sin-conexion";

/**
 * The service worker. It only steps in when a page fails to load because
 * there's no connection, and shows "Sin conexión" instead of the browser's
 * error. It never stores pages or data, so what you see is always current,
 * and it leaves form submissions, receipts and everything else alone.
 * Change CACHE when the offline page changes, so phones fetch it again.
 */
export const SW_JS = `
var CACHE = "providencia-offline-1";
var OFFLINE = ${JSON.stringify(OFFLINE_URL)};

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE)
      .then(function (cache) { return cache.add(new Request(OFFLINE, { cache: "reload" })); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.mode !== "navigate" || req.method !== "GET") return;
  event.respondWith(
    fetch(req).catch(function () {
      return caches.match(OFFLINE).then(function (page) {
        return page || new Response("Sin conexión", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
      });
    })
  );
});
`;

/**
 * /pwa.js, on every page: registers the service worker, and on /instalar
 * shows the steps for this phone, or Chrome's install button when it offers one.
 */
export const PWA_JS = `
(function () {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(function () {});
  }

  var page = document.getElementById("instalar");
  if (!page) return;

  var show = function (id, on) { var el = document.getElementById(id); if (el) el.hidden = !on; };
  var standalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
  if (standalone) {
    show("ya-instalada", true);
    show("pasos", false);
    return;
  }

  var ua = navigator.userAgent;
  var ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  var android = /Android/.test(ua);
  if (ios) show("pasos-android", false);
  if (android) show("pasos-iphone", false);

  var deferred = null;
  var button = document.getElementById("boton-instalar");
  window.addEventListener("beforeinstallprompt", function (event) {
    event.preventDefault();
    deferred = event;
    show("instalar-ahora", true);
  });
  if (button) {
    button.addEventListener("click", function () {
      if (!deferred) return;
      deferred.prompt();
      deferred.userChoice.then(function () { deferred = null; show("instalar-ahora", false); });
    });
  }
  window.addEventListener("appinstalled", function () {
    show("instalar-ahora", false);
    show("instalada-ahora", true);
  });
})();
`;
