/* ==========================================================
   Lista de invitados de una boda: importación desde un
   documento (Excel, CSV u OpenDocument) y tabla con la
   información de cada invitado. Los invitados son las filas
   de wedding_guests, las mismas que se sientan en el plan
   de mesas. Todo se pinta con textContent (nunca innerHTML).
   ========================================================== */
(function () {
  var auth = window.LAmore.auth;
  var ui = window.LAmore.ui;
  var sb = auth.client;
  var el = ui.el;

  // Librería para leer .xlsx / .xls / .ods; solo se descarga cuando se sube uno de esos archivos.
  var SHEETJS_URL = "https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js";
  // Huella del archivo: si el CDN sirviera otra cosa, el navegador no lo ejecuta.
  var SHEETJS_SRI = "sha384-EnyY0/GSHQGSxSgMwaIPzSESbqoOLSexfnSMN2AP+39Ckmn92stwABZynq1JyzdT";
  var ACCEPT = ".xlsx,.xls,.ods,.csv,.tsv,.txt";
  var MAX_BYTES = 5 * 1024 * 1024;

  var MENUS = {
    normal: "Normal", vegetariano: "Vegetariano", vegano: "Vegano",
    sin_gluten: "Sin gluten", infantil: "Infantil", alergias: "Alergias"
  };
  var RSVP = { pendiente: "Pendiente", confirmado: "Confirmado", rechazado: "No viene" };

  // Encabezados reconocidos (ya normalizados: minúsculas, sin tildes ni signos).
  var HEADERS = {
    name: ["nombre", "nombres", "nombre completo", "nombre y apellidos", "nombre y apellido", "invitado", "invitados", "name", "full name"],
    surname: ["apellido", "apellidos", "last name", "surname"],
    age: ["edad", "edades", "anos", "age"],
    group: ["grupo", "familia", "grupo familia", "categoria", "group", "family"],
    side: ["lado", "de parte de", "invitado de", "parte", "side"],
    rsvp: ["asistencia", "asiste", "confirmado", "confirmacion", "confirma", "viene", "rsvp", "estado"],
    menu: ["menu", "menu especial", "dieta", "comida", "restriccion", "restricciones", "restricciones alimentarias"],
    allergies: ["alergia", "alergias", "intolerancias"],
    notes: ["notas", "nota", "observaciones", "observacion", "comentarios", "comentario", "notes"],
    phone: ["numero", "numero de telefono", "numero de celular", "numero celular", "telefono", "tel", "celular", "movil", "whatsapp", "phone", "telefono movil"],
    email: ["correo", "correo electronico", "email", "e mail", "mail"],
    type: ["tipo", "tipo invitado", "tipo de invitado", "type"],
    table: ["mesa", "mesa zona", "zona", "numero de mesa", "mesa asignada", "table"]
  };

  function norm(s) {
    return String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "")
      .toLowerCase().replace(/[^a-z0-9@.]+/g, " ").trim();
  }
  function clean(s, max) {
    return String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, max);
  }

  // ---------- Lectura del archivo ----------
  var sheetjs = null;
  function loadSheetJS() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    if (sheetjs) return sheetjs;
    sheetjs = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = SHEETJS_URL;
      s.integrity = SHEETJS_SRI;
      s.crossOrigin = "anonymous";
      s.onload = function () { resolve(window.XLSX); };
      s.onerror = function () { sheetjs = null; reject(new Error("No se pudo cargar el lector de Excel. Revisa la conexión o sube el archivo en CSV.")); };
      document.head.appendChild(s);
    });
    return sheetjs;
  }

  function decodeText(buf) {
    try { return new TextDecoder("utf-8", { fatal: true }).decode(buf); }
    catch (e) { return new TextDecoder("windows-1252").decode(buf); } // CSV guardado por Excel en Windows
  }

  // CSV con comillas (RFC 4180); el separador se deduce de la primera línea.
  function parseCSV(text) {
    text = text.replace(/^﻿/, "");
    var head = text.split(/\r?\n/, 5).join("\n");
    var sep = [";", ",", "\t"].sort(function (a, b) { return head.split(b).length - head.split(a).length; })[0];
    var rows = [], row = [], cell = "", q = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) {
        if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') q = false;
        else cell += c;
      } else if (c === '"') q = true;
      else if (c === sep) { row.push(cell); cell = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(cell); rows.push(row); row = []; cell = "";
      } else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }

  function readRows(file) {
    if (file.size > MAX_BYTES) return Promise.reject(new Error("El archivo pesa más de 5 MB. ¿Seguro que es la lista de invitados?"));
    var ext = (file.name.split(".").pop() || "").toLowerCase();
    return file.arrayBuffer().then(function (buf) {
      if (ext === "csv" || ext === "tsv" || ext === "txt") return parseCSV(decodeText(buf));
      if (ext === "xlsx" || ext === "xls" || ext === "ods") {
        return loadSheetJS().then(function (XLSX) {
          var wb = XLSX.read(buf, { type: "array" });
          var ws = wb.Sheets[wb.SheetNames[0]];
          return XLSX.utils.sheet_to_json(ws, { header: 1, defval: "", raw: false, blankrows: false });
        });
      }
      throw new Error("Formato no admitido. Sube un Excel (.xlsx, .xls), un .ods o un .csv.");
    });
  }

  // Qué columna es cada dato: la fila de encabezados es, entre las 10 primeras, la que
  // tiene columna de nombre y más columnas reconocidas (así se salta un título encima).
  function mapColumns(rows) {
    var best = null;
    for (var r = 0; r < Math.min(rows.length, 10); r++) {
      var cols = {};
      rows[r].forEach(function (h, i) {
        var n = norm(h);
        if (!n) return;
        Object.keys(HEADERS).some(function (k) {
          if (cols[k] == null && HEADERS[k].indexOf(n) !== -1) { cols[k] = i; return true; }
        });
      });
      // Segunda pasada: «Nombre del invitado», «Teléfono de contacto»…
      rows[r].forEach(function (h, i) {
        var n = " " + norm(h) + " ";
        if (n.trim() === "" || Object.keys(cols).some(function (k) { return cols[k] === i; })) return;
        var isTable = n.indexOf(" mesa ") !== -1; // «Número de mesa» no es un teléfono
        Object.keys(HEADERS).some(function (k) {
          if (cols[k] == null && (k === "table") === isTable && HEADERS[k].some(function (a) { return a.length > 3 && n.indexOf(" " + a + " ") !== -1; })) { cols[k] = i; return true; }
        });
      });
      var n = Object.keys(cols).length;
      if (cols.name != null && (!best || n > best.n)) best = { header: r, cols: cols, n: n };
    }
    return best || { header: -1, cols: { name: 0 } }; // sin encabezados: la primera columna es el nombre
  }

  // «Lado / Vínculo»: Novia = pareja (1), Novio = pareja (2), o el nombre de quien invita.
  function sideOf(v, wedding) {
    var n = norm(v), w = " " + n + " ";
    if (!n) return "comun";
    if (w.indexOf(" novia ") !== -1 && w.indexOf(" novio ") === -1) return "p1";
    if (w.indexOf(" novio ") !== -1 && w.indexOf(" novia ") === -1) return "p2";
    var p1 = norm(wedding.partner1_name).split(" ")[0], p2 = norm(wedding.partner2_name).split(" ")[0];
    if (p1 && (" " + n + " ").indexOf(" " + p1 + " ") !== -1) return "p1";
    if (p2 && (" " + n + " ").indexOf(" " + p2 + " ") !== -1) return "p2";
    if (n === "1" || n === "p1") return "p1";
    if (n === "2" || n === "p2") return "p2";
    return "comun";
  }

  function rsvpOf(v) {
    var n = norm(v);
    if (["si", "s", "x", "yes", "y", "1", "true", "confirmado", "confirmada", "confirmo", "asiste", "viene", "va"].indexOf(n) !== -1) return "confirmado";
    if (["no", "n", "0", "false", "rechazado", "rechazada", "no asiste", "no viene", "no va", "cancelado", "cancelada"].indexOf(n) !== -1) return "rechazado";
    return "pendiente";
  }

  function menuOf(v) {
    var n = norm(v);
    if (!n || n === "normal" || n === "no" || n === "ninguno" || n === "ninguna" || n === "estandar") return "normal";
    if (n.indexOf("vegan") !== -1) return "vegano";
    if (n.indexOf("vegetar") !== -1) return "vegetariano";
    if (n.indexOf("gluten") !== -1 || n.indexOf("celia") !== -1) return "sin_gluten";
    if (n.indexOf("infantil") !== -1 || n.indexOf("nino") !== -1 || n.indexOf("nina") !== -1) return "infantil";
    if (n.indexOf("alerg") !== -1) return "alergias";
    return null; // otro valor: se guarda en notas
  }

  // Si el vínculo dice algo más que el lado («Amigos novio», «Familia de la novia»), sirve de grupo.
  function bondGroup(v) {
    var rest = norm(v).split(" ").filter(function (x) {
      return ["novia", "novio", "novios", "de", "del", "la", "el", "los", "las", "ambos", "comun", "comunes", "lado", "parte"].indexOf(x) === -1;
    });
    return rest.length ? clean(v, 60) : "";
  }

  function isChild(type) { return /\b(nin[oa]s?|infantil|menor(es)?|bebe s?|bebes?|kids?|child)\b/.test(norm(type)); }

  // Filas de wedding_guests a partir de la hoja (sin wedding_id). _table: mesa pedida en el archivo.
  function toGuests(rows, wedding) {
    var map = mapColumns(rows), c = map.cols;
    function get(row, k) { return c[k] == null ? "" : String(row[c[k]] == null ? "" : row[c[k]]).trim(); }
    var out = [];
    rows.slice(map.header + 1).forEach(function (row) {
      var name = clean(get(row, "name") + " " + get(row, "surname"), 120);
      if (!name || norm(name) === "total" || /^\(.*\)$/.test(name)) return; // vacías, totales y «(Novia)» sin rellenar
      var notes = [get(row, "notes")];
      var ageMatch = get(row, "age").match(/\d+/), age = ageMatch ? +ageMatch[0] : null;
      if (age != null && age > 120) age = null;
      var menuRaw = get(row, "menu"), menu = menuOf(menuRaw);
      var type = clean(get(row, "type"), 40);
      if (!menuRaw && ((age != null && age < 12) || isChild(type))) menu = "infantil"; // niños: menú infantil si no se indica otro
      if (menu == null) { notes.push("Menú: " + menuRaw); menu = "normal"; }
      var allergies = get(row, "allergies");
      if (allergies && ["no", "ninguna", "ninguno", "-"].indexOf(norm(allergies)) === -1) {
        notes.push("Alergias: " + allergies);
        if (menu === "normal") menu = "alergias";
      }
      out.push({
        name: name,
        age: age,
        guest_type: type,
        group_name: clean(get(row, "group"), 60) || bondGroup(get(row, "side")),
        side: sideOf(get(row, "side"), wedding),
        rsvp: rsvpOf(get(row, "rsvp")),
        menu: menu,
        notes: clean(notes.filter(Boolean).join(" · "), 300),
        phone: clean(get(row, "phone"), 40),
        email: clean(get(row, "email"), 254).toLowerCase(),
        _table: clean(get(row, "table"), 60)
      });
    });
    return out;
  }

  function templateCSV(wedding) {
    var lines = [
      ["Nombre y Apellido", "Lado / Vínculo", "Teléfono / WhatsApp", "Tipo Invitado", "Mesa / Zona", "Edad", "Correo", "Asistencia", "Menú", "Notas"],
      ["(Novia)", "Novia", "", "", "", "", "", "", "", ""],
      ["(Novio)", "Novio", "", "", "", "", "", "", "", ""],
      ["Ana Pérez Gómez", "Familia novia", "300 123 4567", "Adulto", "Mesa 1", "34", "ana@ejemplo.com", "Sí", "Vegetariano", ""],
      ["Luis Rojas", "Amigos novio", "310 765 4321", "Adulto", "Mesa 2", "29", "", "Pendiente", "", "Alergia a las nueces"],
      ["Sofía Pérez", "Familia novia", "", "Niño", "Mesa 1", "7", "", "Sí", "", ""]
    ];
    return "﻿" + lines.map(function (l) {
      return l.map(function (v) { return /[";\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(";");
    }).join("\r\n") + "\r\n";
  }

  // ---------- Lista de invitados ----------
  // opts: { onChange(guests), onStart() al elegir un archivo, onImported(count),
  //         rsvpCell(guest) → nodo de la columna «Formulario» (si no se pasa, no hay columna) }
  function guestList(container, wedding, opts) {
    opts = opts || {};
    var guests = [], tables = {}, tableRows = [];
    var query = "", rsvpFilter = "";

    var msg = el("div", { className: "form__message", role: "status" });
    var fileInput = el("input", { type: "file", accept: ACCEPT, hidden: true });
    var stats = el("div", { className: "stats stats--compact" });
    var search = el("input", { type: "search", id: "g-search", placeholder: "Nombre, grupo, teléfono o correo" });
    var filter = el("select", { id: "g-rsvp" }, [el("option", { value: "", text: "Todos" })].concat(
      Object.keys(RSVP).map(function (k) { return el("option", { value: k, text: RSVP[k] }); })));
    var uploadBtn = el("button", { type: "button", className: "btn btn--sm", text: "Subir otro documento" });
    var templateBtn = el("button", { type: "button", className: "btn btn--sm btn--ghost", text: "Descargar plantilla" });
    var clearBtn = el("button", { type: "button", className: "btn btn--sm btn--danger", text: "Eliminar todos" });
    var tbody = el("tbody");
    var table = el("div", { className: "data-table-wrap" }, [
      el("table", { className: "data-table guest-table" }, [
        el("thead", null, [el("tr", null, [
          el("th", { text: "Invitado" }), el("th", { text: "Tipo" }), el("th", { className: "num", text: "Edad" }), el("th", { text: "De parte de" }), el("th", { text: "Contacto" }),
          el("th", { text: "Asistencia" }), el("th", { text: "Menú" }), el("th", { text: "Mesa" }), el("th", { text: "Notas" }),
          opts.rsvpCell ? el("th", { text: "Formulario" }) : null
        ])]),
        tbody
      ])
    ]);
    var empty = el("p", { className: "empty", hidden: true });

    function sideLabel(s) {
      if (s === "p1") return wedding.partner1_name || "Pareja (1)";
      if (s === "p2") return wedding.partner2_name || "Pareja (2)";
      return "Ambos";
    }

    function stat(label, value) {
      return el("div", { className: "stat" }, [
        el("div", { className: "stat__label", text: label }),
        el("div", { className: "stat__value stat__value--sm", text: String(value) })
      ]);
    }

    function render() {
      var count = function (f) { return guests.filter(f).length; };
      stats.textContent = "";
      [
        stat("Invitados", guests.length),
        stat("Confirmados", count(function (g) { return g.rsvp === "confirmado"; })),
        stat("Pendientes", count(function (g) { return g.rsvp === "pendiente"; })),
        stat("No vienen", count(function (g) { return g.rsvp === "rechazado"; })),
        stat("Confirmados sin mesa", count(function (g) { return g.rsvp === "confirmado" && !g.table_id; }))
      ].forEach(function (s) { stats.appendChild(s); });

      var q = norm(query);
      var shown = guests.filter(function (g) {
        if (rsvpFilter && g.rsvp !== rsvpFilter) return false;
        return !q || norm([g.name, g.group_name, g.guest_type, g.phone, g.email].join(" ")).indexOf(q) !== -1;
      }).sort(function (a, b) {
        return (a.group_name || "￿").localeCompare(b.group_name || "￿", "es") || a.name.localeCompare(b.name, "es");
      });

      tbody.textContent = "";
      shown.forEach(function (g) {
        var t = g.table_id && tables[g.table_id];
        tbody.appendChild(el("tr", null, [
          el("td", null, [el("strong", { text: g.name }), g.group_name ? el("small", { text: g.group_name }) : null]),
          el("td", { text: g.guest_type || "—" }),
          el("td", { className: "num", text: g.age != null ? String(g.age) : "—" }),
          el("td", { text: sideLabel(g.side) }),
          el("td", null, [
            g.phone ? el("span", { text: g.phone }) : null,
            g.email ? el("small", { text: g.email }) : null,
            !g.phone && !g.email ? el("span", { text: "—" }) : null
          ]),
          el("td", null, [rsvpSwitch(g)]),
          el("td", { text: MENUS[g.menu] || g.menu }),
          el("td", { text: t ? t + (g.seat != null ? " · silla " + (g.seat + 1) : "") : g.rsvp === "confirmado" ? "Sin mesa" : "—" }),
          el("td", { className: "guest-table__notes", text: g.notes || "—" }),
          opts.rsvpCell ? el("td", null, [opts.rsvpCell(g) || el("small", { text: "Sin formulario" })]) : null
        ]));
      });
      table.hidden = !shown.length;
      empty.hidden = !!shown.length;
      empty.textContent = guests.length ? "Ningún invitado coincide con la búsqueda." : "Todavía no hay invitados. Sube la lista en Excel o CSV.";
      clearBtn.hidden = !guests.length;
      uploadBtn.textContent = guests.length ? "Subir otro documento" : "Subir lista de invitados";
      if (opts.onChange) opts.onChange(guests);
    }

    // Toggle «Confirmado»: encendido = confirmado (sale en «Mesas»); apagado = pendiente.
    function rsvpSwitch(g) {
      var on = g.rsvp === "confirmado";
      var input = el("input", { type: "checkbox", role: "switch", "data-confirm": g.id, "aria-label": "Confirmado: " + g.name });
      input.checked = on;
      return el("label", { className: "switch" }, [
        input,
        el("span", { className: "switch__track", "aria-hidden": "true" }),
        el("span", { className: "switch__text", text: on ? "Confirmado" : RSVP[g.rsvp] || g.rsvp })
      ]);
    }

    function setConfirmed(g, on) {
      var patch = { rsvp: on ? "confirmado" : "pendiente" }, note = "";
      if (on) {
        // Si al subirlo pidió una mesa («Mesa / zona: …» en notas), se le sienta ahí si hay sitio.
        var m = /^Mesa \/ zona: (.+?)(?: \(estaba completa\))?(?: · (.*))?$/.exec(g.notes || "");
        var t = m && findTable(m[1]), seat = t && freeSeat(t, takenSeats());
        if (seat != null) {
          patch.table_id = t.id;
          patch.seat = seat;
          patch.notes = m[2] || "";
          note = " y sentado en " + (t.name || "su mesa");
        }
      } else if (g.table_id) {
        patch.table_id = null;
        patch.seat = null;
        note = " y quitado de " + (tables[g.table_id] || "su mesa");
      }
      var before = { rsvp: g.rsvp, table_id: g.table_id, seat: g.seat, notes: g.notes };
      Object.assign(g, patch);
      render();
      sb.from("wedding_guests").update(patch).eq("id", g.id).then(function (r) {
        if (r.error) {
          Object.assign(g, before);
          render();
          return ui.showMessage(msg, auth.friendly(r.error), false);
        }
        ui.showMessage(msg, g.name + (on ? " confirmado" : " ya no está confirmado") + note + ".", true);
        if (opts.onGuestChange) opts.onGuestChange(g);
      });
    }

    tbody.addEventListener("change", function (e) {
      var id = e.target.getAttribute && e.target.getAttribute("data-confirm");
      var g = id && guests.filter(function (x) { return x.id === id; })[0];
      if (g) setConfirmed(g, e.target.checked);
    });

    function load() {
      return Promise.all([
        sb.from("wedding_guests").select("*").eq("wedding_id", wedding.id).order("created_at"),
        sb.from("wedding_tables").select("id, name, kind, seats").eq("wedding_id", wedding.id).order("created_at")
      ]).then(function (res) {
        if (res[0].error || res[1].error) return ui.showMessage(msg, auth.friendly(res[0].error || res[1].error), false);
        guests = res[0].data;
        tables = {};
        tableRows = res[1].data;
        res[1].data.forEach(function (t) { tables[t.id] = t.name || "Mesa"; });
        render();
      });
    }

    // Lee el documento y añade sus invitados; devuelve cuántos se añadieron.
    function importFile(file) {
      if (opts.onStart) opts.onStart();
      ui.showMessage(msg, "Leyendo «" + file.name + "»…", true);
      return load().then(function () { return readRows(file); }).then(function (rows) {
        var parsed = toGuests(rows, wedding);
        if (!parsed.length) throw new Error("No encontramos invitados en «" + file.name + "». Pon los nombres en una columna «Nombre» (descarga la plantilla para ver un ejemplo).");
        var seen = {};
        guests.forEach(function (g) { seen[norm(g.name)] = 1; });
        var fresh = parsed.filter(function (g) {
          var k = norm(g.name);
          if (seen[k]) return false;
          seen[k] = 1;
          return true;
        });
        var skipped = parsed.length - fresh.length;
        if (!fresh.length) {
          ui.showMessage(msg, "Los " + parsed.length + " invitados de «" + file.name + "» ya estaban en la lista.", true);
          return 0;
        }
        var placed = seatByTable(fresh);
        var rowsToInsert = fresh.map(function (g) { return Object.assign({ wedding_id: wedding.id }, g); });
        var chunks = [];
        for (var i = 0; i < rowsToInsert.length; i += 500) chunks.push(rowsToInsert.slice(i, i + 500));
        return chunks.reduce(function (p, chunk) {
          return p.then(function () {
            return sb.from("wedding_guests").insert(chunk).then(function (r) { if (r.error) throw r.error; });
          });
        }, Promise.resolve()).then(function () {
          return load().then(function () {
            ui.showMessage(msg, fresh.length + (fresh.length === 1 ? " invitado añadido" : " invitados añadidos") + " desde «" + file.name + "»" +
              (skipped ? " (" + skipped + " ya estaban en la lista y se omitieron)" : "") +
              (placed.seated ? ". " + placed.seated + " ya sentados en su mesa" : "") +
              (placed.missing.length ? ". Mesas que no están en el plan (apuntadas en notas): " + placed.missing.join(", ") : "") + ".", true);
            if (opts.onImported) opts.onImported(fresh.length);
            return fresh.length;
          });
        });
      }).catch(function (err) {
        ui.showMessage(msg, err && err.code ? auth.friendly(err) : (err && err.message) || "No se pudo leer el archivo.", false);
        load(); // por si una parte se llegó a guardar
        return 0;
      });
    }

    // Mesa del plan con ese nombre («5» = «Mesa 5»).
    function findTable(want) {
      var n = norm(want);
      return tableRows.filter(function (t) {
        return (t.kind === "redonda" || t.kind === "rectangular") && (norm(t.name) === n || (/^\d+$/.test(n) && norm(t.name) === "mesa " + n));
      })[0] || null;
    }
    function takenSeats() {
      var taken = {};
      guests.forEach(function (g) { if (g.table_id && g.seat != null) (taken[g.table_id] = taken[g.table_id] || {})[g.seat] = 1; });
      return taken;
    }
    function freeSeat(t, taken) {
      for (var i = 0; i < t.seats; i++) if (!(taken[t.id] && taken[t.id][i])) return i;
      return null;
    }

    // «Mesa / Zona» del archivo: a los confirmados se les da la primera silla libre de esa mesa; si no
    // existe, está llena o aún no han confirmado, queda apuntado en sus notas (al confirmarlos se sientan).
    function seatByTable(list) {
      var taken = takenSeats(), seated = 0, missing = {};
      list.forEach(function (g) {
        var want = g._table;
        delete g._table;
        if (!want) return;
        var t = findTable(want);
        var seat = t && g.rsvp === "confirmado" ? freeSeat(t, taken) : null;
        if (seat != null) {
          (taken[t.id] = taken[t.id] || {})[seat] = 1;
          g.table_id = t.id;
          g.seat = seat;
          seated++;
        } else {
          if (!t) missing[want] = 1;
          g.notes = clean(["Mesa / zona: " + want + (t && g.rsvp === "confirmado" ? " (estaba completa)" : ""), g.notes].filter(Boolean).join(" · "), 300);
        }
      });
      return { seated: seated, missing: Object.keys(missing) };
    }

    function pickFile() { fileInput.value = ""; fileInput.click(); }

    fileInput.addEventListener("change", function () {
      var file = fileInput.files[0];
      if (!file) return;
      uploadBtn.disabled = true;
      importFile(file).then(function () { uploadBtn.disabled = false; });
    });
    uploadBtn.addEventListener("click", pickFile);

    templateBtn.addEventListener("click", function () {
      var url = URL.createObjectURL(new Blob([templateCSV(wedding)], { type: "text/csv;charset=utf-8" }));
      var a = el("a", { href: url, download: "plantilla-invitados.csv" });
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    });

    clearBtn.addEventListener("click", function () {
      if (!guests.length || !confirm("¿Eliminar los " + guests.length + " invitados de esta boda? También se quitan de sus mesas. No se puede deshacer.")) return;
      clearBtn.disabled = true;
      sb.from("wedding_guests").delete().eq("wedding_id", wedding.id).then(function (r) {
        clearBtn.disabled = false;
        if (r.error) return ui.showMessage(msg, auth.friendly(r.error), false);
        ui.showMessage(msg, "Lista de invitados vaciada.", true);
        load();
        if (opts.onImported) opts.onImported(0);
      });
    });

    search.addEventListener("input", function () { query = search.value; render(); });
    filter.addEventListener("change", function () { rsvpFilter = filter.value; render(); });

    container.textContent = "";
    [
      msg,
      fileInput,
      stats,
      el("div", { className: "toolbar guest-toolbar" }, [
        el("div", { className: "field" }, [el("label", { for: search.id, text: "Buscar" }), search]),
        el("div", { className: "field field--narrow" }, [el("label", { for: filter.id, text: "Asistencia" }), filter]),
        el("div", { className: "guest-toolbar__actions" }, [uploadBtn, templateBtn, clearBtn])
      ]),
      table,
      empty,
      el("p", { className: "panel__note", text: "Columnas que se reconocen: Nombre y Apellido, Lado / Vínculo (Novia, Novio, Ambos o algo como «Amigos novio», que también sirve de grupo), Teléfono / WhatsApp, Tipo Invitado, Mesa / Zona (si hay una mesa con ese nombre en «Mesas», los confirmados se sientan ahí; los demás, al confirmarlos), Edad, Correo, Grupo o Familia, Asistencia (Sí / No / Pendiente), Menú, Alergias y Notas. Las filas «(Novia)» y «(Novio)» sin rellenar se ignoran; niños y menores de 12 años sin menú indicado reciben menú infantil. Los nombres que ya estén en la lista no se repiten. En «Mesas» solo salen los invitados con el toggle «Confirmado» encendido; al apagarlo se les quita de su mesa." })
    ].forEach(function (n) { container.appendChild(n); });
    load();

    return {
      pickFile: pickFile,
      importFile: importFile,
      reload: load,
      refresh: render, // vuelve a pintar sin pedir datos (p. ej. al llegar respuestas del formulario)
      setWedding: function (w) { wedding = w; render(); }
    };
  }

  window.LAmore.guests = { list: guestList, ACCEPT: ACCEPT, _parse: { parseCSV: parseCSV, toGuests: toGuests } };
})();
