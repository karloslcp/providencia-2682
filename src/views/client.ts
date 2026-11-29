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
    var nuevo = document.getElementById("nuevo-beneficiario");
    var publica = document.getElementById("vista-publica");
    var render = function () {
      var sel = gasto.beneficiario;
      var opt = sel.options[sel.selectedIndex];
      var esNuevo = sel.value === "nuevo";
      nuevo.hidden = !esNuevo;
      var label = esNuevo ? (gasto.nuevo_etiqueta.value || gasto.nuevo_nombre.value) : (opt && opt.dataset.label) || "";
      var desc = gasto.descripcion.value.trim();
      publica.textContent = label ? (desc && desc !== label ? label + " – " + desc : label) : "—";
    };
    ["beneficiario", "descripcion", "nuevo_nombre", "nuevo_etiqueta"].forEach(function (n) {
      gasto[n].addEventListener("input", render);
      gasto[n].addEventListener("change", render);
    });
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
  Array.prototype.forEach.call(document.querySelectorAll('input[type="file"]'), function (input) {
    var info = input.form && input.form.querySelector(".archivos-info");
    input.addEventListener("change", function () {
      var files = Array.prototype.slice.call(input.files);
      if (!files.length || !window.DataTransfer) return;
      if (info) info.textContent = "Preparando " + files.length + " archivo(s)…";
      Promise.all(files.map(shrink)).then(function (out) {
        var dt = new DataTransfer();
        out.forEach(function (f) { dt.items.add(f); });
        input.files = dt.files;
        if (info) info.textContent = out.map(function (f) { return f.name + " (" + Math.max(1, Math.round(f.size / 1000)) + " KB)"; }).join(", ");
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

  // Handover: how what's handed over compares to the records, while typing.
  var entrega = document.getElementById("entrega");
  if (entrega) {
    var expected = Number(document.getElementById("entrega-esperado").getAttribute("data-cents"));
    var dif = document.getElementById("entrega-dif");
    var cents = function (v) { var n = Number(String(v || "").replace(/[$,\\s]/g, "")); return isFinite(n) ? Math.round(n * 100) : NaN; };
    var money = function (c) { return (c / 100).toLocaleString("es-MX", { style: "currency", currency: "MXN" }); };
    var update = function () {
      var total = cents(entrega.efectivo.value) + cents(entrega.transferencia.value);
      if (isNaN(total)) { dif.textContent = ""; return; }
      var d = total - expected;
      dif.textContent = "Total: " + money(total) + (d === 0 ? " · coincide con los registros" : d < 0 ? " · faltan " + money(-d) : " · sobran " + money(d));
      dif.style.color = d === 0 ? "var(--ok)" : "var(--warn)";
    };
    entrega.efectivo.addEventListener("input", update);
    entrega.transferencia.addEventListener("input", update);
    update();
  }
})();
`;
