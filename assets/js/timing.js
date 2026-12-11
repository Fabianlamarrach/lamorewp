/* ==========================================================
   Timing (minuto a minuto) de una boda: cada momento del día
   con su hora, hasta cuándo dura, dónde y quién se encarga.
   Se edita directamente en la tabla (se guarda al salir de la
   celda), se pueden mover todas las horas a la vez y copiar
   como texto para enviarlo a los proveedores.
   Filas de wedding_timeline. Todo se pinta con textContent.
   ========================================================== */
(function () {
  var auth = window.LAmore.auth;
  var ui = window.LAmore.ui;
  var sb = auth.client;
  var el = ui.el;

  // Lo que pasa entre las 00:00 y las 04:59 es la madrugada de la fiesta: va al final.
  var DAY_START = 5 * 60;
  var DEFAULT_CEREMONY = 16 * 60;

  // Timing base: [minutos desde la ceremonia, duración (o null), momento, responsable, lugar]
  // lugar: "cer" = lugar de la ceremonia, "rec" = lugar del banquete.
  var TEMPLATE = [
    [-300, 120, "Peluquería y maquillaje", "Peluquería y maquillaje", ""],
    [-180, 60, "Fotos de preparativos", "Fotografía y vídeo", ""],
    [-60, null, "Salida hacia la ceremonia", "Transporte", ""],
    [-30, null, "Llegada de los invitados", "", "cer"],
    [-10, null, "Llegada del novio", "", "cer"],
    [0, 45, "Ceremonia", "Oficiante", "cer"],
    [45, 15, "Salida de los novios y lluvia de pétalos", "Fotografía y vídeo", "cer"],
    [60, 90, "Cóctel de bienvenida", "Catering", "rec"],
    [75, 45, "Sesión de fotos de pareja", "Fotografía y vídeo", ""],
    [150, null, "Entrada de los novios al salón", "DJ / música", "rec"],
    [160, 15, "Brindis y palabras", "", "rec"],
    [180, 90, "Cena", "Catering", "rec"],
    [270, 10, "Primer baile", "DJ / música", "rec"],
    [285, null, "Apertura de la pista", "DJ / música", "rec"],
    [330, 15, "Corte de la torta", "Catering", "rec"],
    [420, 45, "Hora loca", "DJ / música", "rec"],
    [540, null, "Fin de la fiesta", "", "rec"]
  ];

  var FIELDS = {
    start_time: { label: "Hora", type: "time" },
    end_time: { label: "Hasta", type: "time" },
    title: { label: "Momento", max: 200 },
    place: { label: "Lugar", max: 120 },
    responsible: { label: "Responsable", max: 120 },
    notes: { label: "Notas", max: 500 }
  };

  // "16:30:00" -> 990; "" / null -> null
  function toMin(t) {
    if (!t) return null;
    var p = String(t).split(":");
    return (+p[0]) * 60 + (+p[1]);
  }
  function toTime(min) {
    min = ((min % 1440) + 1440) % 1440;
    return String(Math.floor(min / 60)).padStart(2, "0") + ":" + String(min % 60).padStart(2, "0");
  }
  function hhmm(t) { return t ? String(t).slice(0, 5) : ""; }
  function sortKey(t) { var m = toMin(t); return m < DAY_START ? m + 1440 : m; }
  function duration(a, b) {
    if (!a || !b) return null;
    var d = toMin(b) - toMin(a);
    return d < 0 ? d + 1440 : d;
  }
  function fmtDuration(d) {
    if (d == null) return "";
    if (d < 60) return d + " min";
    return Math.floor(d / 60) + " h" + (d % 60 ? " " + (d % 60) + " min" : "");
  }

  function field(label, input, wide) {
    return el("div", { className: "field" + (wide ? " field--wide" : "") }, [
      el("label", { for: input.id, text: label }), input, el("span", { className: "field__error" })
    ]);
  }

  // opts: { onChange(list) }
  function list(container, wedding, opts) {
    opts = opts || {};
    var items = [];
    var id = "tm-" + Math.random().toString(36).slice(2, 8);

    var msg = el("div", { className: "form__message", role: "status" });
    var summary = el("p", { className: "timing__summary" });
    var shiftBtn = el("button", { type: "button", className: "btn btn--sm btn--ghost", text: "Mover horas…" });
    var copyBtn = el("button", { type: "button", className: "btn btn--sm btn--ghost", text: "Copiar timing" });
    var clearBtn = el("button", { type: "button", className: "btn btn--sm btn--danger", text: "Vaciar" });
    var toolbar = el("div", { className: "timing__toolbar" }, [summary, el("div", { className: "timing__tools" }, [shiftBtn, copyBtn, clearBtn])]);

    var tbody = el("tbody");
    var table = el("div", { className: "data-table-wrap" }, [
      el("table", { className: "data-table timing" }, [
        el("thead", null, [el("tr", null, [
          el("th", { className: "timing__c-start", text: "Hora" }),
          el("th", { className: "timing__c-end", text: "Hasta" }),
          el("th", { className: "timing__c-title", text: "Momento" }),
          el("th", { className: "timing__c-place", text: "Lugar" }),
          el("th", { className: "timing__c-resp", text: "Responsable" }),
          el("th", { className: "timing__c-notes", text: "Notas" }),
          el("th", { className: "timing__c-del" }, [el("span", { className: "visually-hidden", text: "Acciones" })])
        ])]),
        tbody
      ])
    ]);
    var empty = el("div", { className: "empty", hidden: true }, [
      el("p", { text: "Todavía no hay timing. Añade el primer momento abajo o genera uno base a partir de la hora de la ceremonia." }),
      el("button", { type: "button", className: "btn btn--sm btn--ghost", text: "Generar timing base", "data-seed": "1" })
    ]);

    // Alta de un momento
    var f = {};
    Object.keys(FIELDS).forEach(function (k) {
      var d = FIELDS[k];
      f[k] = el("input", { id: id + "-" + k, name: k, type: d.type || "text", maxlength: d.max, required: k === "start_time" || k === "title" });
    });
    f.title.placeholder = "Ej.: entrada de los novios";
    f.place.placeholder = "Ej.: salón principal";
    f.responsible.placeholder = "Ej.: DJ, fotógrafo…";
    var form = el("form", { className: "form timing__form", novalidate: true }, [
      el("h3", { text: "Añadir momento" }),
      el("div", { className: "timing__add" }, [
        field("Hora", f.start_time), field("Hasta (opcional)", f.end_time), field("Momento", f.title, true),
        field("Lugar", f.place), field("Responsable", f.responsible), field("Notas", f.notes, true)
      ]),
      el("div", { className: "form__actions" }, [el("button", { className: "btn", type: "submit", text: "Añadir al timing" })])
    ]);

    function fail(r) { ui.showMessage(msg, auth.friendly(r.error || r), false); }
    function byId(x) { return items.filter(function (it) { return it.id === x; })[0]; }

    function sorted() {
      return items.slice().sort(function (a, b) {
        var d = sortKey(a.start_time) - sortKey(b.start_time);
        if (d) return d;
        return a.created_at < b.created_at ? -1 : 1;
      });
    }

    function cell(it, k) {
      var d = FIELDS[k];
      var v = d.type === "time" ? hhmm(it[k]) : it[k] || "";
      var input = el("input", {
        type: d.type || "text", value: v, maxlength: d.max, "data-id": it.id, "data-field": k,
        className: "timing__input" + (d.type === "time" ? " timing__input--time" : ""),
        "aria-label": d.label + " · " + (it.title || "momento"), required: k === "start_time" || k === "title",
        placeholder: d.type === "time" ? null : "Añadir " + d.label.toLowerCase(),
        title: d.type === "time" ? null : v || null // texto completo al pasar el ratón si no cabe
      });
      return input;
    }

    function render() {
      // Se conserva el foco al volver a pintar (p. ej. al pasar con Tab a la siguiente celda).
      var a = document.activeElement;
      var focus = a && tbody.contains(a) ? { id: a.getAttribute("data-id"), field: a.getAttribute("data-field") } : null;

      var rows = sorted();
      tbody.textContent = "";
      rows.forEach(function (it) {
        var dur = duration(it.start_time, it.end_time);
        var late = toMin(it.start_time) < DAY_START;
        // data-label: en pantallas estrechas cada fila es una tarjeta y la etiqueta va encima del campo.
        tbody.appendChild(el("tr", null, [
          el("td", { className: "timing__time timing__c-start", "data-label": "Hora" }, [cell(it, "start_time"), late ? el("small", { text: "madrugada" }) : null]),
          el("td", { className: "timing__time timing__c-end", "data-label": "Hasta" }, [cell(it, "end_time"), dur != null ? el("small", { text: fmtDuration(dur) }) : null]),
          el("td", { className: "timing__wide timing__c-title", "data-label": "Momento" }, [cell(it, "title")]),
          el("td", { className: "timing__c-place", "data-label": "Lugar" }, [cell(it, "place")]),
          el("td", { className: "timing__c-resp", "data-label": "Responsable" }, [cell(it, "responsible")]),
          el("td", { className: "timing__wide timing__c-notes", "data-label": "Notas" }, [cell(it, "notes")]),
          el("td", { className: "data-table__actions timing__c-del" }, [
            el("button", { type: "button", className: "btn btn--sm btn--danger", "data-del": it.id, "aria-label": "Eliminar " + it.title, text: "×" })
          ])
        ]));
      });

      table.hidden = !rows.length;
      empty.hidden = rows.length > 0;
      shiftBtn.disabled = copyBtn.disabled = clearBtn.disabled = !rows.length;
      if (rows.length) {
        var last = rows[rows.length - 1];
        summary.textContent = rows.length + (rows.length === 1 ? " momento" : " momentos") +
          " · de " + hhmm(rows[0].start_time) + " a " + hhmm(last.end_time || last.start_time);
      } else summary.textContent = "";

      if (focus) {
        var back = tbody.querySelector('[data-id="' + focus.id + '"][data-field="' + focus.field + '"]');
        if (back) back.focus();
      }
      if (opts.onChange) opts.onChange(items);
    }

    function load() {
      return sb.from("wedding_timeline").select("*").eq("wedding_id", wedding.id).then(function (r) {
        if (r.error) return fail(r);
        items = r.data;
        render();
      });
    }

    // ---- Edición en la tabla: se guarda al salir de la celda ----
    function save(input) {
      var it = byId(input.getAttribute("data-id"));
      var k = input.getAttribute("data-field");
      if (!it || !k) return;
      var isTime = FIELDS[k].type === "time";
      var before = isTime ? hhmm(it[k]) : it[k] || "";
      var value = isTime ? input.value : input.value.trim();
      if (value === before) return;
      if (!value && (k === "start_time" || k === "title")) {
        input.value = before;
        ui.showMessage(msg, k === "title" ? "El momento necesita un nombre." : "El momento necesita una hora.", false);
        return;
      }
      var patch = {};
      patch[k] = isTime ? value || null : value;
      input.classList.add("is-saving");
      sb.from("wedding_timeline").update(patch).eq("id", it.id).select().single().then(function (r) {
        input.classList.remove("is-saving");
        if (r.error) { input.value = before; return fail(r); }
        msg.className = "form__message";
        Object.assign(it, r.data);
        if (!isTime) input.title = it[k] || "";
        render();
      });
    }

    tbody.addEventListener("focusout", function (e) {
      if (e.target.matches("[data-field]")) save(e.target);
    });
    tbody.addEventListener("keydown", function (e) {
      if (!e.target.matches("[data-field]")) return;
      if (e.key === "Enter") { e.preventDefault(); e.target.blur(); }
      if (e.key === "Escape") {
        var it = byId(e.target.getAttribute("data-id"));
        var k = e.target.getAttribute("data-field");
        e.target.value = FIELDS[k].type === "time" ? hhmm(it[k]) : it[k] || "";
        e.target.blur();
      }
    });

    tbody.addEventListener("click", function (e) {
      var b = e.target.closest("[data-del]");
      if (!b) return;
      var it = byId(b.getAttribute("data-del"));
      if (!it || !confirm("¿Quitar «" + it.title + "» del timing?")) return;
      sb.from("wedding_timeline").delete().eq("id", it.id).then(function (r) {
        if (r.error) return fail(r);
        items = items.filter(function (x) { return x !== it; });
        render();
      });
    });

    // ---- Timing base a partir de la hora de la ceremonia ----
    empty.addEventListener("click", function (e) {
      var b = e.target.closest("[data-seed]");
      if (!b) return;
      var base = toMin(wedding.ceremony_time);
      var places = { cer: wedding.venue || "", rec: wedding.reception_venue || wedding.venue || "" };
      var rows = TEMPLATE.map(function (t) {
        var start = (base == null ? DEFAULT_CEREMONY : base) + t[0];
        return {
          wedding_id: wedding.id, start_time: toTime(start), end_time: t[1] ? toTime(start + t[1]) : null,
          title: t[2], responsible: t[3], place: places[t[4]] || ""
        };
      });
      b.disabled = true;
      sb.from("wedding_timeline").insert(rows).then(function (r) {
        b.disabled = false;
        if (r.error) return fail(r);
        load().then(function () {
          if (base == null) ui.showMessage(msg, "La boda no tiene hora de ceremonia: se ha tomado las 16:00. Usa «Mover horas…» para ajustarlo todo de una vez.", true);
        });
      });
    });

    // ---- Mover todas las horas (p. ej. la ceremonia se retrasa) ----
    shiftBtn.addEventListener("click", function () {
      var answer = prompt("¿Cuántos minutos movemos todo el timing?\nEj.: 30 para retrasar media hora, -15 para adelantar un cuarto de hora.", "15");
      if (answer == null) return;
      var n = Number(String(answer).trim().replace(",", "."));
      if (!Number.isInteger(n) || !n) return ui.showMessage(msg, "Escribe un número entero de minutos (positivo o negativo).", false);
      shiftBtn.disabled = true;
      Promise.all(items.map(function (it) {
        return sb.from("wedding_timeline").update({
          start_time: toTime(toMin(it.start_time) + n),
          end_time: it.end_time ? toTime(toMin(it.end_time) + n) : null
        }).eq("id", it.id);
      })).then(function (res) {
        var bad = res.filter(function (r) { return r.error; })[0];
        if (bad) fail(bad);
        else ui.showMessage(msg, "Timing movido " + Math.abs(n) + " min " + (n > 0 ? "más tarde" : "antes") + ".", true);
        return load();
      });
    });

    // ---- Copiar como texto (para WhatsApp o correo a proveedores) ----
    copyBtn.addEventListener("click", function () {
      var lines = ["Timing · " + ui.coupleName(wedding) + (wedding.wedding_date ? " · " + ui.fmtDate(wedding.wedding_date, true) : ""), ""];
      sorted().forEach(function (it) {
        var when = hhmm(it.start_time) + (it.end_time ? "–" + hhmm(it.end_time) : "");
        lines.push(when + "  " + [it.title, it.place, it.responsible].filter(Boolean).join(" · "));
        if (it.notes) lines.push("        " + it.notes);
      });
      var text = lines.join("\n");
      function done() { ui.showMessage(msg, "Timing copiado. Pégalo en WhatsApp o en un correo.", true); }
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).then(done, function () { fail(new Error("No se pudo copiar.")); });
      } else {
        var ta = el("textarea", { className: "visually-hidden" });
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand("copy"); done(); } catch (err) { fail(err); }
        ta.remove();
      }
    });

    clearBtn.addEventListener("click", function () {
      if (!confirm("¿Borrar todo el timing de esta boda? No se puede deshacer.")) return;
      sb.from("wedding_timeline").delete().eq("wedding_id", wedding.id).then(function (r) {
        if (r.error) return fail(r);
        items = [];
        render();
      });
    });

    // ---- Alta ----
    form.addEventListener("input", function (e) { if (e.target === f.start_time || e.target === f.title) setError(e.target, ""); });
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var ok = [
        setError(f.start_time, f.start_time.value ? "" : "Pon la hora."),
        setError(f.title, f.title.value.trim() ? "" : "Escribe qué pasa.")
      ].every(Boolean);
      if (!ok) return;
      var btn = form.querySelector("button[type=submit]");
      btn.disabled = true;
      sb.from("wedding_timeline").insert({
        wedding_id: wedding.id,
        start_time: f.start_time.value,
        end_time: f.end_time.value || null,
        title: f.title.value.trim(),
        place: f.place.value.trim(),
        responsible: f.responsible.value.trim(),
        notes: f.notes.value.trim()
      }).select().single().then(function (r) {
        btn.disabled = false;
        if (r.error) return fail(r);
        msg.className = "form__message";
        items.push(r.data);
        // La siguiente empieza donde acaba esta (o a la misma hora).
        var next = r.data.end_time || r.data.start_time;
        form.reset();
        f.start_time.value = hhmm(next);
        render();
        f.title.focus();
      });
    });

    function setError(input, text) {
      var fld = input.closest(".field");
      fld.classList.toggle("is-invalid", !!text);
      fld.querySelector(".field__error").textContent = text || "";
      return !text;
    }

    container.textContent = "";
    container.classList.add("timing-box");
    [msg, toolbar, table, empty, form].forEach(function (n) { container.appendChild(n); });
    load();

    return {
      reload: load,
      setWedding: function (w) { wedding = w; }
    };
  }

  window.LAmore.timing = { list: list };
})();
