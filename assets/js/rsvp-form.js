/* ==========================================================
   Formulario de confirmación de asistencia (RSVP): temas,
   preguntas por defecto y el formulario tal como lo ve el
   invitado. Lo usan la página pública (confirmar.html) y la
   vista previa del editor en el admin, así que se ven igual.
   Todo lo que escribe el equipo o el invitado se pinta con
   textContent (nunca innerHTML).
   ========================================================== */
(function () {
  var ui = window.LAmore.ui;
  var el = ui.el;

  // Paletas: fondo, tarjeta, texto, texto suave, acento, línea y tipografía de títulos.
  var THEMES = {
    clasico:  { label: "Clásico",  bg: "#fbf8f4", card: "#ffffff", ink: "#2b2523", muted: "#6f6461", accent: "#b5838d", line: "#e9e0d8", font: "cormorant" },
    botanico: { label: "Botánico", bg: "#eff3ec", card: "#ffffff", ink: "#24302a", muted: "#5d6b61", accent: "#5f7d63", line: "#dbe3d6", font: "cormorant" },
    dorado:   { label: "Dorado",   bg: "#f6f0e4", card: "#fffdf8", ink: "#3a2f22", muted: "#7a6c58", accent: "#a88442", line: "#e8dcc4", font: "playfair" },
    playa:    { label: "Playa",    bg: "#edf5f6", card: "#ffffff", ink: "#1f3438", muted: "#5b7377", accent: "#3d8a99", line: "#d3e5e8", font: "lora" },
    moderno:  { label: "Moderno",  bg: "#f3f3f1", card: "#ffffff", ink: "#1b1b1b", muted: "#666666", accent: "#1b1b1b", line: "#e2e2df", font: "montserrat" },
    noche:    { label: "Noche",    bg: "#1d2333", card: "#262d40", ink: "#f3efe7", muted: "#b9b3a8", accent: "#d4b483", line: "#3a4259", font: "playfair" }
  };
  var FONTS = {
    cormorant:  { label: "Cormorant (elegante)", css: '"Cormorant Garamond", Georgia, serif' },
    playfair:   { label: "Playfair (clásica)", css: '"Playfair Display", Georgia, serif' },
    lora:       { label: "Lora (cálida)", css: '"Lora", Georgia, serif' },
    greatvibes: { label: "Great Vibes (caligráfica)", css: '"Great Vibes", cursive' },
    montserrat: { label: "Montserrat (moderna)", css: '"Montserrat", "Inter", sans-serif' }
  };
  var ORNAMENTS = { none: "Sin adorno", line: "Línea con corazón", frame: "Marco doble" };
  var LOGO_SIZES = { s: "Pequeño", m: "Mediano", l: "Grande" };

  var TYPES = {
    short: "Respuesta corta", long: "Párrafo", choice: "Una opción", multi: "Varias opciones",
    yesno: "Sí / No", number: "Número", menu: "Menú", allergies: "Alergias"
  };
  // Opciones de menú: las mismas de la ficha del invitado (wedding_guests.menu).
  var MENUS = {
    normal: "Menú normal", vegetariano: "Vegetariano", vegano: "Vegano",
    sin_gluten: "Sin gluten", infantil: "Infantil", alergias: "Con alergias (lo indico abajo)"
  };

  var DEFAULT_SETTINGS = {
    title: "Confirma tu asistencia",
    intro: "Nos haría muchísima ilusión que nos acompañes en nuestro gran día. Por favor, cuéntanos si podrás venir.",
    attend_label: "¿Podrás acompañarnos?",
    yes_label: "Sí, allí estaré",
    no_label: "No podré ir",
    thanks_yes: "¡Gracias por confirmar! Tenemos muchas ganas de celebrarlo contigo.",
    thanks_no: "Gracias por avisarnos. ¡Te echaremos de menos!",
    show_details: true,
    invite_message: "¡Hola {nombre}! {pareja} se casan el {fecha} y nos encantaría contar contigo. Confirma tu asistencia aquí: {enlace}",
    design: { theme: "clasico", accent: "", font: "", ornament: "line", cover_url: "", logo_url: "", logo_size: "m", hide_names: false }
  };

  function qid() { return "q_" + Math.random().toString(36).slice(2, 10); }

  function defaultQuestions() {
    return [
      { id: qid(), type: "menu", label: "¿Qué menú prefieres?", help: "", required: true, only_attending: true,
        options: ["normal", "vegetariano", "vegano", "sin_gluten", "infantil"] },
      { id: qid(), type: "allergies", label: "¿Tienes alguna alergia o intolerancia alimentaria?", help: "Déjalo en blanco si no tienes ninguna.", required: false, only_attending: true, options: [] },
      { id: qid(), type: "short", label: "¿Qué canción no puede faltar en la fiesta?", help: "", required: false, only_attending: true, options: [] },
      { id: qid(), type: "long", label: "¿Quieres dejarnos un mensaje?", help: "", required: false, only_attending: false, options: [] }
    ];
  }

  // Ajustes completos (los que falten, por defecto).
  function withDefaults(s) {
    s = s || {};
    var out = Object.assign({}, DEFAULT_SETTINGS, s);
    out.design = Object.assign({}, DEFAULT_SETTINGS.design, s.design || {});
    return out;
  }

  function hexOk(c) { return /^#[0-9a-f]{6}$/i.test(c || ""); }
  // Imágenes (logo, portada): solo https, salvo el Supabase local de desarrollo.
  function imageOk(url) { return /^(https:\/\/|http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/)\S+$/i.test(url || ""); }
  // Texto legible encima de un color: blanco u oscuro según su luminosidad.
  function onColor(hex) {
    var n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    return (0.299 * r + 0.587 * g + 0.114 * b) > 165 ? "#1d1d1d" : "#ffffff";
  }

  function applyTheme(node, design) {
    var t = THEMES[design.theme] || THEMES.clasico;
    var accent = hexOk(design.accent) ? design.accent : t.accent;
    var font = FONTS[design.font] || FONTS[t.font];
    var vars = {
      "--rf-bg": t.bg, "--rf-card": t.card, "--rf-ink": t.ink, "--rf-muted": t.muted,
      "--rf-accent": accent, "--rf-on-accent": onColor(accent), "--rf-line": t.line, "--rf-head": font.css
    };
    Object.keys(vars).forEach(function (k) { node.style.setProperty(k, vars[k]); });
    node.classList.toggle("rf--dark", design.theme === "noche");
    node.classList.toggle("rf--script", design.font === "greatvibes" || (!design.font && t.font === "greatvibes"));
  }

  function fmtLongDate(str) {
    var d = ui.parseDate(str);
    if (!d) return "";
    var s = d.toLocaleDateString("es-CO", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function coupleNames(w) {
    var a = (w.partner1_name || "").trim(), b = (w.partner2_name || "").trim();
    return a && b ? [a, b] : [a || b || "Nuestra boda"];
  }

  // Ornamento entre bloques.
  function ornament(kind) {
    if (kind !== "line") return null;
    return el("div", { className: "rf__ornament", "aria-hidden": "true" }, [
      el("span"), el("i", { text: "♥" }), el("span")
    ]);
  }

  // ---------- Campo de cada pregunta ----------
  // Devuelve { node, read() → valor, set(valor) }.
  var uniq = 0;
  function questionField(q, preview) {
    var id = "rf-" + (++uniq);
    var label = el("span", { className: "rf__label" }, [q.label || "Pregunta sin título", q.required ? el("span", { className: "rf__req", text: " *", "aria-hidden": "true" }) : null]);
    var help = q.help ? el("small", { className: "rf__help", id: id + "-help", text: q.help }) : null;
    var control, read, set;

    if (q.type === "long") {
      control = el("textarea", { id: id, rows: 3, maxlength: 2000 });
    } else if (q.type === "short" || q.type === "allergies") {
      control = el("input", { id: id, type: "text", maxlength: 250, placeholder: q.type === "allergies" ? "Ej.: frutos secos, mariscos, lactosa…" : "" });
    } else if (q.type === "number") {
      control = el("input", { id: id, type: "number", min: 0, max: 999, step: 1, inputmode: "numeric" });
    }
    if (control) {
      if (help) control.setAttribute("aria-describedby", help.id);
      if (q.required) control.required = true;
      read = function () { return control.value.trim(); };
      set = function (v) { control.value = v == null ? "" : String(v); };
      return {
        q: q,
        node: el("div", { className: "rf__field" }, [el("label", { for: id }, [label]), help, control]),
        read: read, set: set, focus: function () { control.focus(); }
      };
    }

    // Opciones: botones de radio / casillas con aspecto de tarjeta.
    var opts;
    if (q.type === "yesno") opts = [["si", "Sí"], ["no", "No"]];
    else if (q.type === "menu") opts = (q.options || []).filter(function (k) { return MENUS[k]; }).map(function (k) { return [k, MENUS[k]]; });
    else opts = (q.options || []).map(function (o) { return [o, o]; });
    var multi = q.type === "multi";
    var inputs = opts.map(function (o) {
      return el("input", { type: multi ? "checkbox" : "radio", name: id, value: o[0] });
    });
    var group = el("fieldset", { className: "rf__field rf__choices" + (q.type === "yesno" ? " rf__choices--inline" : "") }, [
      el("legend", null, [label]),
      help,
      el("div", { className: "rf__options" }, inputs.map(function (inp, i) {
        return el("label", { className: "rf__option" }, [inp, el("span", { text: opts[i][1] })]);
      })),
      !opts.length && preview ? el("small", { className: "rf__help", text: "Añade opciones a esta pregunta." }) : null
    ]);
    if (help) group.setAttribute("aria-describedby", help.id);
    read = function () {
      var on = inputs.filter(function (i) { return i.checked; }).map(function (i) { return i.value; });
      return multi ? on : on[0] || "";
    };
    set = function (v) {
      var list = Array.isArray(v) ? v : [v];
      inputs.forEach(function (i) { i.checked = list.indexOf(i.value) !== -1; });
    };
    return { q: q, node: group, read: read, set: set, focus: function () { if (inputs[0]) inputs[0].focus(); } };
  }

  function isEmpty(v) { return v == null || v === "" || (Array.isArray(v) && !v.length); }

  // ---------- Formulario completo ----------
  // data: { mode: "general" | "personal", open, deadline, settings, questions, wedding, guest, response }
  // opts: { preview: true (vista previa del editor, no envía), onSubmit(payload) → Promise }
  function render(container, data, opts) {
    opts = opts || {};
    var s = withDefaults(data.settings);
    var questions = (data.questions || []).filter(function (q) { return TYPES[q.type]; });
    var w = data.wedding || {};
    var personal = data.mode === "personal";

    var root = el("div", { className: "rf" + (opts.preview ? " rf--preview" : "") + (s.design.ornament === "frame" ? " rf--frame" : "") });
    applyTheme(root, s.design);

    var card = el("div", { className: "rf__card" });
    var cover = imageOk(s.design.cover_url) ? el("img", { className: "rf__cover", src: s.design.cover_url, alt: "", loading: "lazy", referrerpolicy: "no-referrer" }) : null;
    if (cover) cover.addEventListener("error", function () { cover.remove(); });

    // Cabecera: logo, nombres, fecha y lugar.
    var names = coupleNames(w);
    var hasLogo = imageOk(s.design.logo_url);
    var logo = hasLogo ? el("img", {
      className: "rf__logo rf__logo--" + (LOGO_SIZES[s.design.logo_size] ? s.design.logo_size : "m"),
      src: s.design.logo_url, alt: s.design.hide_names ? "" : "Logo de la boda", referrerpolicy: "no-referrer"
    }) : null;
    if (logo) logo.addEventListener("error", function () { logo.remove(); });
    var head = el("header", { className: "rf__head" }, [
      logo,
      el("p", { className: "rf__eyebrow", text: "Nos casamos" }),
      // Si el logo ya lleva los nombres, se ocultan (siguen ahí para lectores de pantalla).
      el("h1", { className: "rf__names" + (hasLogo && s.design.hide_names ? " visually-hidden" : "") }, names.length === 2
        ? [names[0], el("span", { className: "rf__amp", text: " & " }), names[1]]
        : [names[0]]),
      ornament(s.design.ornament)
    ]);
    var details = [];
    if (s.show_details !== false) {
      var date = fmtLongDate(w.wedding_date);
      if (date) details.push(date + (w.ceremony_time ? " · " + String(w.ceremony_time).slice(0, 5) + " h" : ""));
      var places = [w.venue, w.reception_venue && w.reception_venue !== w.venue ? w.reception_venue : ""].filter(Boolean).join(" · ");
      if (places || w.city) details.push([places, w.city].filter(Boolean).join(", "));
    }
    if (details.length) head.appendChild(el("div", { className: "rf__details" }, details.map(function (d) { return el("p", { text: d }); })));

    var body = el("div", { className: "rf__body" });
    card.appendChild(head);
    card.appendChild(body);
    root.appendChild(el("div", { className: "rf__wrap" }, [cover, card]));
    container.textContent = "";
    container.appendChild(root);

    function deadlineText() {
      if (!data.deadline) return "";
      var d = ui.parseDate(data.deadline);
      return "Confirma antes del " + d.toLocaleDateString("es-CO", { day: "numeric", month: "long" }) + ".";
    }

    // ---- Pantalla de gracias ----
    function showThanks(attending, name) {
      body.textContent = "";
      body.appendChild(el("div", { className: "rf__thanks", role: "status" }, [
        el("p", { className: "rf__thanks-icon", "aria-hidden": "true", text: attending ? "♥" : "✉" }),
        el("h2", { className: "rf__title", text: name ? "¡Gracias, " + name.split(" ")[0] + "!" : "¡Gracias!" }),
        el("p", { className: "rf__intro", text: attending ? s.thanks_yes : s.thanks_no })
      ]));
      var again = el("button", { type: "button", className: "rf__link", text: personal ? "Cambiar mi respuesta" : "Enviar otra respuesta (otra persona)" });
      again.addEventListener("click", function () { showForm(personal ? last : null); });
      body.appendChild(again);
    }

    // ---- Formulario ----
    var last = data.response; // última respuesta enviada (enlace personal)

    function showForm(prev) {
      body.textContent = "";
      if (!data.open && !opts.preview) {
        body.appendChild(el("div", { className: "rf__closed" }, [
          el("h2", { className: "rf__title", text: "El formulario está cerrado" }),
          el("p", { className: "rf__intro", text: "Ya no se pueden enviar respuestas. Si necesitas cambiar algo, escribe directamente a los novios." }),
          prev ? el("p", { className: "rf__note", text: "Tu respuesta: " + (prev.attending ? s.yes_label : s.no_label) + "." }) : null
        ]));
        return;
      }

      var form = el("form", { className: "rf__form", novalidate: true });
      var msg = el("p", { className: "rf__msg", role: "alert", hidden: true });
      body.appendChild(el("h2", { className: "rf__title", text: s.title }));
      if (s.intro) body.appendChild(el("p", { className: "rf__intro", text: s.intro }));
      var dl = deadlineText();
      if (dl) body.appendChild(el("p", { className: "rf__note", text: dl }));
      if (personal && prev && prev.updated_at) {
        // updated_at es un instante (UTC): se muestra en la fecha local del invitado.
        var when = new Date(prev.updated_at).toLocaleDateString("es-CO", { day: "numeric", month: "long" });
        body.appendChild(el("p", { className: "rf__note rf__note--box", text: "Ya respondiste el " + when + ". Si cambias algo, vuelve a enviarlo." }));
      }
      body.appendChild(form);

      // Nombre: en el enlace personal ya lo sabemos.
      var nameInput = null;
      if (personal) {
        form.appendChild(el("p", { className: "rf__hello" }, ["Hola, ", el("strong", { text: (data.guest && data.guest.name) || "" })]));
      } else {
        nameInput = el("input", { id: "rf-name", type: "text", maxlength: 120, autocomplete: "name", required: true, placeholder: "Como aparece en la invitación" });
        form.appendChild(el("div", { className: "rf__field" }, [
          el("label", { for: "rf-name" }, [el("span", { className: "rf__label" }, ["Nombre y apellido", el("span", { className: "rf__req", text: " *", "aria-hidden": "true" })])]),
          nameInput
        ]));
      }

      // Asistencia.
      var yes = el("input", { type: "radio", name: "rf-attending", value: "yes" });
      var no = el("input", { type: "radio", name: "rf-attending", value: "no" });
      form.appendChild(el("fieldset", { className: "rf__field rf__attend" }, [
        el("legend", null, [el("span", { className: "rf__label" }, [s.attend_label, el("span", { className: "rf__req", text: " *", "aria-hidden": "true" })])]),
        el("div", { className: "rf__options rf__options--big" }, [
          el("label", { className: "rf__option rf__option--yes" }, [yes, el("span", { text: s.yes_label })]),
          el("label", { className: "rf__option rf__option--no" }, [no, el("span", { text: s.no_label })])
        ])
      ]));

      var fields = questions.map(function (q) { return questionField(q, opts.preview); });
      fields.forEach(function (f) { form.appendChild(f.node); });

      function attending() { return yes.checked ? true : no.checked ? false : null; }
      function sync() {
        var a = attending();
        fields.forEach(function (f) { f.node.hidden = !!f.q.only_attending && a !== true; });
      }
      yes.addEventListener("change", sync);
      no.addEventListener("change", sync);

      if (prev) {
        (prev.attending ? yes : no).checked = true;
        fields.forEach(function (f) { if (prev.answers && prev.answers[f.q.id] != null) f.set(prev.answers[f.q.id]); });
      }
      sync();

      var submit = el("button", { type: "submit", className: "rf__submit", text: "Enviar respuesta" });
      form.appendChild(msg);
      form.appendChild(submit);

      function fail(text, focus) {
        msg.textContent = text;
        msg.hidden = false;
        if (focus) focus();
      }

      form.addEventListener("submit", function (e) {
        e.preventDefault();
        msg.hidden = true;
        if (opts.preview) return fail("Esto es una vista previa: aquí no se guardan respuestas.");
        var name = nameInput ? nameInput.value.replace(/\s+/g, " ").trim() : "";
        if (nameInput && name.length < 2) return fail("Escribe tu nombre y apellido.", function () { nameInput.focus(); });
        var a = attending();
        if (a === null) return fail("Cuéntanos si vas a asistir.", function () { yes.focus(); });
        var answers = {};
        for (var i = 0; i < fields.length; i++) {
          var f = fields[i];
          if (f.node.hidden) continue;
          var v = f.read();
          if (isEmpty(v)) {
            if (f.q.required) return fail("Falta responder: «" + f.q.label + "».", f.focus);
            continue;
          }
          answers[f.q.id] = v;
        }
        submit.disabled = true;
        submit.textContent = "Enviando…";
        opts.onSubmit({ name: name, attending: a, answers: answers }).then(function (res) {
          last = { attending: a, answers: answers, updated_at: new Date().toISOString() };
          showThanks(a, (res && res.name) || name || (data.guest && data.guest.name));
          root.scrollIntoView({ behavior: "smooth", block: "start" });
        }, function (err) {
          submit.disabled = false;
          submit.textContent = "Enviar respuesta";
          fail((err && err.message) || "No se pudo enviar. Inténtalo de nuevo.");
        });
      });
    }

    showForm(personal ? last : null);
    return root;
  }

  window.LAmore.rsvpForm = {
    THEMES: THEMES,
    FONTS: FONTS,
    ORNAMENTS: ORNAMENTS,
    LOGO_SIZES: LOGO_SIZES,
    imageOk: imageOk,
    TYPES: TYPES,
    MENUS: MENUS,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    defaultQuestions: defaultQuestions,
    withDefaults: withDefaults,
    newId: qid,
    fmtLongDate: fmtLongDate,
    render: render
  };
})();
