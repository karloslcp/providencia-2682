/**
 * The little JavaScript the forms use, served at /registro.js. Everything
 * works without it; it only adds the payment preview, the public-text
 * preview, and shrinking photos before upload (phone photos are 3–5 MB;
 * receipts are readable at 1600 px and ~300 KB).
 */
export const CLIENT_JS = `
(function () {
  var pago = document.getElementById("pago");
  if (pago) {
    var box = document.getElementById("vista-previa");
    var timer;
    var update = function () {
      clearTimeout(timer);
      timer = setTimeout(function () {
        var q = new URLSearchParams({ depto: pago.depto.value, monto: pago.monto.value, fecha: pago.fecha.value });
        if (!pago.depto.value || !pago.monto.value) return;
        fetch("/app/pagos/vista-previa?" + q, { credentials: "same-origin" })
          .then(function (r) { return r.ok ? r.text() : ""; })
          .then(function (html) { if (html) box.innerHTML = html; });
      }, 300);
    };
    ["depto", "monto", "fecha"].forEach(function (n) { pago[n].addEventListener("input", update); pago[n].addEventListener("change", update); });
    update();
  }

  var gasto = document.getElementById("gasto");
  if (gasto) {
    var publica = document.getElementById("vista-publica");
    var step = document.getElementById("pagado-a");
    var payees = Array.prototype.slice.call(step.querySelectorAll("label.payee"));
    var hint = step.querySelector(".payee-hint");
    var none = step.querySelector(".payee-none");
    var all = step.querySelector(".payee-all");
    var nuevo = step.querySelector("details.new-payee");
    var nuevoRadio = step.querySelector('input[value="nuevo"]');
    step.querySelector(".new-payee-check").hidden = true;
    var showAll = false;
    var lastAuto = "";
    var checked = function (name) { var r = gasto.querySelector('input[name="' + name + '"]:checked'); return r ? r.value : ""; };

    // Who to offer: people paid under this category, unless "Ver a todos".
    var filter = function () {
      var cat = checked("categoria");
      var chosen = checked("beneficiario");
      step.disabled = !cat;
      hint.hidden = !!cat;
      var shown = 0;
      var hiddenCount = 0;
      payees.forEach(function (l) {
        var inCat = cat && (l.dataset.cats || "").split(",").indexOf(cat) !== -1;
        var visible = !!cat && !nuevo.open && (showAll || inCat || l.querySelector("input").value === chosen);
        l.hidden = !visible;
        if (visible) shown++;
        else if (cat && !nuevo.open) hiddenCount++;
      });
      nuevo.hidden = !cat;
      none.hidden = !cat || nuevo.open || shown > 0;
      all.hidden = !cat || nuevo.open || hiddenCount === 0;
      all.textContent = shown === 0 ? "Elegir de la lista completa" : "Ver a todos (" + (shown + hiddenCount) + ")";
    };

    var render = function () {
      var esNuevo = nuevo.open;
      var sel = gasto.querySelector('input[name="beneficiario"]:checked');
      var label = esNuevo ? (gasto.nuevo_etiqueta.value || gasto.nuevo_nombre.value) : (sel && sel.parentNode.dataset.label) || "";
      var desc = gasto.descripcion.value.trim();
      publica.textContent = label ? (desc && desc !== label ? label + " – " + desc : label) : "—";
    };

    gasto.addEventListener("change", function (e) {
      var t = e.target;
      if (t.name === "categoria") { showAll = false; filter(); }
      if (t.name === "beneficiario" && t.value !== "nuevo") {
        // Suggest what they were paid for last time, unless the admin already wrote something.
        var d = t.parentNode.dataset.desc || "";
        if (d && (!gasto.descripcion.value || gasto.descripcion.value === lastAuto)) { gasto.descripcion.value = d; lastAuto = d; }
      }
      render();
    });
    gasto.addEventListener("input", render);
    all.addEventListener("click", function () { showAll = true; filter(); });
    nuevo.addEventListener("toggle", function () {
      if (nuevo.open) { nuevoRadio.checked = true; gasto.nuevo_nombre.focus(); }
      else if (nuevoRadio.checked) nuevoRadio.checked = false;
      gasto.nuevo_nombre.required = nuevo.open;
      filter();
      render();
    });
    filter();
    render();
  }

  // Shrink photos before upload, on every receipt field.
  var shrink = function (file) {
    return new Promise(function (resolve) {
      if (!/^image\\//.test(file.type) || file.size < 400000 || !window.createImageBitmap) return resolve(file);
      createImageBitmap(file).then(function (img) {
        var scale = Math.min(1, 1600 / Math.max(img.width, img.height));
        var c = document.createElement("canvas");
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        c.toBlob(function (blob) {
          if (!blob || blob.size >= file.size) return resolve(file);
          resolve(new File([blob], file.name.replace(/\\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" }));
        }, "image/jpeg", 0.8);
      }, function () { resolve(file); });
    });
  };
  // Receipts: "Tomar foto" and "Elegir archivo" add to one list, with previews.
  Array.prototype.forEach.call(document.querySelectorAll("[data-receipts]"), function (box) {
    var out = box.querySelector("[data-receipts-out]");
    var list = box.querySelector(".receipt-list");
    var picks = box.querySelectorAll("[data-pick]");
    var ok = true;
    try { new DataTransfer(); } catch (e) { ok = false; }
    if (!ok) return; // Old browser: the two inputs submit as they are.
    var files = [];
    out.name = "archivos";
    var render = function () {
      var dt = new DataTransfer();
      files.forEach(function (f) { dt.items.add(f); });
      out.files = dt.files;
      list.innerHTML = "";
      files.forEach(function (f, i) {
        var li = document.createElement("li");
        var preview;
        if (/^image\\//.test(f.type)) {
          preview = document.createElement("img");
          preview.src = URL.createObjectURL(f);
          preview.alt = "";
        } else {
          preview = document.createElement("div");
          preview.className = "doc";
          preview.textContent = "PDF";
        }
        var name = document.createElement("div");
        name.className = "name";
        name.textContent = f.name + " · " + Math.max(1, Math.round(f.size / 1000)) + " KB";
        var rm = document.createElement("button");
        rm.type = "button";
        rm.textContent = "×";
        rm.setAttribute("aria-label", "Quitar " + f.name);
        rm.addEventListener("click", function () { files.splice(i, 1); render(); });
        li.appendChild(preview);
        li.appendChild(name);
        li.appendChild(rm);
        list.appendChild(li);
      });
    };
    Array.prototype.forEach.call(picks, function (input) {
      input.removeAttribute("name");
      input.addEventListener("change", function () {
        var picked = Array.prototype.slice.call(input.files);
        input.value = "";
        if (!picked.length) return;
        Promise.all(picked.map(shrink)).then(function (shrunk) {
          shrunk.forEach(function (f) {
            // Every camera photo is "image.jpg": number them so they're told apart.
            if (/^image\\.jpe?g$/i.test(f.name)) f = new File([f], "foto-" + (files.length + 1) + ".jpg", { type: f.type });
            files.push(f);
          });
          files = files.slice(0, 5);
          render();
        });
      });
    });
  });

  // Fees: the apartment only matters for a one-apartment change.
  var cuota = document.getElementById("cuota");
  if (cuota) {
    var depto = document.getElementById("cuota-depto");
    var toggle = function () { depto.hidden = cuota.tipo.value !== "depto"; };
    Array.prototype.forEach.call(cuota.tipo, function (r) { r.addEventListener("change", toggle); });
    toggle();
  }

  // Traspaso: how the amount compares to the records, while typing.
  var traspaso = document.getElementById("traspaso");
  if (traspaso) {
    var expected = Number(document.getElementById("traspaso-esperado").getAttribute("data-cents"));
    var dif = document.getElementById("traspaso-dif");
    var cents = function (v) { var n = Number(String(v || "").replace(/[$,\\s]/g, "")); return isFinite(n) ? Math.round(n * 100) : NaN; };
    var money = function (c) { return (c / 100).toLocaleString("es-MX", { style: "currency", currency: "MXN" }); };
    var update = function () {
      var d = cents(traspaso.monto.value) - expected;
      if (isNaN(d)) { dif.textContent = ""; return; }
      dif.textContent = d === 0 ? "Coincide con los registros" : d < 0 ? "Faltan " + money(-d) + " respecto a los registros" : "Sobran " + money(d) + " respecto a los registros";
      dif.style.color = d === 0 ? "var(--ok)" : "var(--warn)";
    };
    traspaso.monto.addEventListener("input", update);
    update();
  }

  // Por pagar: one bill open at a time (for browsers without <details name>).
  Array.prototype.forEach.call(document.querySelectorAll("details.bill"), function (d) {
    d.addEventListener("toggle", function () {
      if (!d.open) return;
      Array.prototype.forEach.call(document.querySelectorAll("details.bill[open]"), function (o) { if (o !== d) o.open = false; });
    });
  });

  // PDF receipts: show the PDF itself where the browser can display it inline
  // (iPhone, computers). Elsewhere (Chrome on Android) the "Ver PDF" tile stays.
  if (navigator.pdfViewerEnabled) {
    Array.prototype.forEach.call(document.querySelectorAll("[data-pdf]"), function (tile) {
      var frame = document.createElement("iframe");
      frame.src = tile.getAttribute("data-pdf") + "#view=FitH";
      frame.title = "Vista previa del PDF";
      var face = tile.querySelector(".pdf-face");
      // The tile was a link; with the PDF inside, keep "Ver PDF" as the link.
      var holder = document.createElement("div");
      holder.className = "pdf-tile";
      holder.appendChild(frame);
      var open = document.createElement("a");
      open.href = tile.getAttribute("href");
      open.textContent = "Abrir " + (tile.querySelector(".pdf-name").textContent || "PDF");
      holder.appendChild(open);
      tile.parentNode.replaceChild(holder, tile);
    });
  }

  // Directorio: filter while typing (names, trades, categories).
  var buscar = document.getElementById("buscar");
  if (buscar) {
    var rows = Array.prototype.slice.call(document.querySelectorAll("#directorio > li"));
    var empty = document.getElementById("sin-resultados");
    var plain = function (s) { return s.toLowerCase().normalize("NFD").replace(/[\\u0300-\\u036f]/g, ""); };
    buscar.addEventListener("input", function () {
      var q = plain(buscar.value.trim());
      var shown = 0;
      rows.forEach(function (li) {
        var hit = !q || plain(li.getAttribute("data-search")).indexOf(q) !== -1;
        li.hidden = !hit;
        if (hit) shown++;
      });
      empty.hidden = shown > 0;
    });
  }
})();
`;
