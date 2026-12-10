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
    short_name: "Provi 2682",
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

// Notifications ("avisos", src/db/push.ts): show them, and open the page they point to when tapped.
self.addEventListener("push", function (event) {
  var data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) {}
  event.waitUntil(self.registration.showNotification(data.title || "Provi 2682", {
    body: data.body || "",
    // Only the small badge: a large icon would sit on the right and take room from the text.
    badge: "/icon-badge.png",
    lang: "es-MX",
    tag: data.tag || "aviso",
    renotify: true,
    data: { url: data.url || "/abrir" }
  }));
});

self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  var path = (event.notification.data && event.notification.data.url) || "/abrir";
  var url = new URL(path.charAt(0) === "/" ? path : "/abrir", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) {
        var w = list[i];
        if (w.url.indexOf(self.location.origin) === 0 && "focus" in w) {
          return w.focus().then(function (f) { return (f || w).navigate(url); }).catch(function () { return self.clients.openWindow(url); });
        }
      }
      return self.clients.openWindow(url);
    })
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

  // "Ver 5 más" / "Ver menos" under long lists (Paging in components.tsx), in place instead of reloading.
  document.addEventListener("click", function (event) {
    var link = event.target.closest && event.target.closest("[data-paging] a[href]");
    if (!link || !window.fetch || !window.DOMParser) return;
    var box = link.closest("[data-paging]");
    var list = document.getElementById(box.getAttribute("data-paging"));
    if (!list) return;
    var step = Number(box.getAttribute("data-step")) || 5;
    var more = box.querySelector("[data-more]");
    var less = box.querySelector("[data-less]");
    var address = function (href) { return href.split("#")[0]; };
    event.preventDefault();

    if (link === less) {
      // Back to the first few, right away: the others are dropped and fetched again if asked.
      var dropped = 0;
      while (list.children.length > step) { list.removeChild(list.lastElementChild); dropped++; }
      var left = dropped + (more.hidden ? 0 : step);
      more.href = more.href.replace(/([?&]ver=)\\d+/, "$1" + step * 2);
      more.textContent = "Ver " + Math.min(step, left) + " más";
      more.hidden = left === 0;
      less.hidden = true;
      history.replaceState(null, "", address(less.href));
      if (list.getBoundingClientRect().top < 0) list.scrollIntoView({ block: "start" });
      return;
    }

    var asked = link.href;
    more.setAttribute("aria-busy", "true");
    fetch(asked, { credentials: "same-origin" })
      .then(function (r) { if (!r.ok) throw new Error(String(r.status)); return r.text(); })
      .then(function (html) {
        var doc = new DOMParser().parseFromString(html, "text/html");
        var fresh = doc.getElementById(list.id);
        var freshBox = doc.querySelector('[data-paging="' + list.id + '"]');
        if (!fresh || !freshBox) throw new Error("lista");
        // The page with ?ver=N has the same first items: add only the new ones to the end of this list.
        var items = Array.prototype.slice.call(fresh.children, list.children.length);
        items.forEach(function (li) { list.appendChild(document.importNode(li, true)); });
        var nextMore = freshBox.querySelector("[data-more]");
        more.href = nextMore.getAttribute("href");
        more.textContent = nextMore.textContent;
        more.hidden = nextMore.hasAttribute("hidden");
        less.hidden = false;
        more.removeAttribute("aria-busy");
        history.replaceState(null, "", address(asked));
      })
      .catch(function () { location.href = asked; });
  });

  var avisos = document.getElementById("avisos");
  var invite = document.getElementById("avisos-invitacion");
  if (avisos || invite) setupAvisos(avisos, invite);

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

  // Notifications ("avisos"): the box on the admin home and the one-time invitation in the installed app.
  function setupAvisos(box, invite) {
    var ua = navigator.userAgent;
    var ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    var standalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
    var supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    var key = null;

    var state = function (name) {
      if (!box) return;
      box.hidden = false;
      Array.prototype.forEach.call(box.querySelectorAll("[data-estado]"), function (el) { el.hidden = el.getAttribute("data-estado") !== name; });
    };
    var say = function (text) { var m = box && box.querySelector("[data-mensaje]"); if (m) m.textContent = text || ""; };
    var call = function (method, url, body) {
      return fetch(url, { method: method, credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined })
        .then(function (r) { if (!r.ok) throw new Error(String(r.status)); return r.json(); });
    };
    var keyBytes = function (k) {
      var bin = atob(k.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((k.length + 3) % 4));
      var out = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    };
    var current = function () { return navigator.serviceWorker.ready.then(function (r) { return r.pushManager.getSubscription(); }); };
    // "Ahora no" is remembered on this phone for 30 days; then the invitation may show once more.
    var dismissed = function () {
      try {
        var v = localStorage.getItem("avisos-invitacion");
        return !!v && (v === "no" || Date.now() - Number(v) < 30 * 24 * 3600 * 1000);
      } catch (e) { return false; }
    };
    // In the installed app it can show on any page; in the browser, only on Resumen.
    var onResumen = !!invite && invite.hasAttribute("data-resumen");
    var invitation = function (variant) {
      if (!invite || dismissed()) return;
      Array.prototype.forEach.call(invite.querySelectorAll("[data-variante]"), function (el) { el.hidden = el.getAttribute("data-variante") !== variant; });
      invite.hidden = false;
    };

    var refresh = function () {
      if (Notification.permission === "denied") return state("bloqueado");
      current().then(function (sub) {
        if (sub && Notification.permission === "granted") {
          state("encendido");
          // Make sure the server has it, for whoever is signed in now.
          call("POST", "/app/avisos", sub.toJSON()).catch(function () {});
        } else state("apagado");
      });
    };

    var enable = function () {
      say("");
      // Straight from the tap: iPhone only shows its question then.
      Notification.requestPermission().then(function (permission) {
        if (permission !== "granted") { if (invite) invite.hidden = true; refresh(); return; }
        return navigator.serviceWorker.ready
          .then(function (reg) {
            return reg.pushManager.getSubscription().then(function (old) {
              var fresh = function () { return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) }); };
              // A new subscription each time, so it always uses the current key.
              return old ? old.unsubscribe().then(fresh, fresh) : fresh();
            });
          })
          .then(function (sub) { return call("POST", "/app/avisos", sub.toJSON()); })
          .then(function () {
            if (invite) invite.hidden = true;
            refresh();
            say("¡Listo! Te avisaremos en este celular.");
          });
      }).catch(function () { if (invite) invite.hidden = true; state("error"); });
    };

    var disable = function () {
      say("");
      current().then(function (sub) {
        if (!sub) return;
        return call("DELETE", "/app/avisos", { endpoint: sub.endpoint }).catch(function () {}).then(function () { return sub.unsubscribe(); });
      }).then(refresh, refresh);
    };

    var test = function (button) {
      button.disabled = true;
      say("Enviando…");
      call("POST", "/app/avisos/prueba").then(function (r) {
        say(r.sent ? "Enviado. Debería llegar en unos segundos." : "No se pudo enviar. Desactiva y vuelve a activar los avisos.");
      }, function () { say("No se pudo enviar. Revisa tu conexión."); }).then(function () { button.disabled = false; });
    };

    document.addEventListener("click", function (event) {
      var b = event.target.closest && event.target.closest("[data-accion]");
      if (!b) return;
      var action = b.getAttribute("data-accion");
      if (action !== "ahora-no" && !key) return;
      if (action === "activar") enable();
      else if (action === "desactivar") disable();
      else if (action === "prueba") test(b);
      else if (action === "ahora-no") {
        try { localStorage.setItem("avisos-invitacion", String(Date.now())); } catch (e) {}
        invite.hidden = true;
      }
    });

    if (!supported) {
      state(ios && !standalone ? "ios" : "no");
      // Safari on iPhone can't get notifications until the app is installed: offer that instead.
      if (ios && !standalone && onResumen) invitation("instalar");
      return;
    }
    fetch("/app/avisos/clave", { credentials: "same-origin" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (!j || !j.publicKey) return; // not configured: everything stays hidden
        key = j.publicKey;
        if (box) refresh();
        if ((standalone || onResumen) && Notification.permission === "default") invitation("pedir");
      })
      .catch(function () {});
  }
})();
`;
