/* ==========================================================
   Pestaña «Formulario» del detalle de una boda (admin): el
   superadmin crea el formulario de confirmación, elige textos,
   diseño y preguntas (con vista previa en vivo), envía los
   enlaces (general y personal de cada invitado) y ve las
   respuestas. Los datos van a wedding_forms y llegan de
   wedding_rsvp_responses. Todo se pinta con textContent.
   ========================================================== */
(function () {
  var auth = window.LAmore.auth;
  var ui = window.LAmore.ui;
  var RF = window.LAmore.rsvpForm;
  var sb = auth.client;
  var el = ui.el;

  var BUCKET = "wedding-assets"; // ver supabase/migrations/*_imagenes_formulario.sql
  var IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif", "image/svg+xml"];

  function formUrl(token) { return new URL("../confirmar.html#" + token, location.href).href; }

  function copy(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    var ta = el("textarea", { style: "position:fixed;opacity:0" });
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); } finally { ta.remove(); }
    return Promise.resolve();
  }

  // Número para wa.me: solo dígitos y con prefijo de país (10 dígitos sin prefijo = Colombia, 57).
  function waPhone(phone) {
    var raw = String(phone || "").trim(), d = raw.replace(/\D/g, "");
    if (!d) return "";
    if (raw.charAt(0) === "+" || raw.slice(0, 2) === "00") return d.replace(/^00/, "");
    if (d.length === 10) return "57" + d;
    return d.length > 10 ? d : "";
  }

  function download(name, rows) {
    var csv = "﻿" + rows.map(function (r) {
      return r.map(function (v) {
        v = v == null ? "" : String(v);
        return /[";\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
      }).join(";");
    }).join("\r\n") + "\r\n";
    var url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    var a = el("a", { href: url, download: name });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function slug(s) {
    return String(s || "boda").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "boda";
  }

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  // opts: { onChange() cuando cambian respuestas o el formulario (para la columna de Invitados),
  //         onGuestsChanged() cuando se añade un invitado desde las respuestas }
  function editor(container, wedding, opts) {
    opts = opts || {};
    var form = null;          // fila de wedding_forms
    var draft = null;         // { settings, questions, deadline } en edición
    var dirty = false;
    var guests = [], responses = [];
    // diseno | preguntas | respuestas. opts.view: con cuál se abre; opts.onView: avisa al cambiar.
    var view = ["preguntas", "respuestas"].indexOf(opts.view) !== -1 ? opts.view : "diseno";
    function setView(v) { view = v; if (opts.onView) opts.onView(v); }
    var previewMode = "general";    var loaded = false;

    var msg = el("div", { className: "form__message", role: "status" });
    var root = el("div", { className: "rsvp-ed" });
    container.textContent = "";
    container.appendChild(msg);
    container.appendChild(root);

    function say(text, ok) { ui.showMessage(msg, text, ok); }
    function byGuest() {
      var m = {};
      responses.forEach(function (r) { if (r.guest_id) m[r.guest_id] = r; });
      return m;
    }

    // ---------- Carga ----------
    function load() {
      return Promise.all([
        sb.from("wedding_forms").select("*").eq("wedding_id", wedding.id).maybeSingle(),
        sb.from("wedding_rsvp_responses").select("*").eq("wedding_id", wedding.id).order("updated_at", { ascending: false }),
        sb.from("wedding_guests").select("id, name, phone, email, group_name, rsvp, rsvp_token").eq("wedding_id", wedding.id).order("name")
      ]).then(function (res) {
        var err = res[0].error || res[1].error || res[2].error;
        if (err) return say(auth.friendly(err), false);
        loaded = true;
        responses = res[1].data;
        guests = res[2].data;
        // Si hay cambios sin guardar del mismo formulario, se conservan.
        var keep = dirty && form && res[0].data && res[0].data.wedding_id === form.wedding_id;
        form = res[0].data;
        if (!keep) resetDraft();
        render();
        if (opts.onChange) opts.onChange();
      });
    }

    function resetDraft() {
      draft = form ? {
        settings: RF.withDefaults(clone(form.settings)),
        questions: clone(form.questions || []),
        deadline: form.deadline || ""
      } : null;
      dirty = false;
    }

    // ---------- Mensaje para WhatsApp / correo ----------
    function inviteText(guest, url) {
      var s = RF.withDefaults(draft ? draft.settings : form.settings);
      var first = guest ? String(guest.name).trim().split(/\s+/)[0] : "";
      var date = wedding.wedding_date ? ui.parseDate(wedding.wedding_date).toLocaleDateString("es-CO", { day: "numeric", month: "long", year: "numeric" }) : "";
      var t = s.invite_message || RF.DEFAULT_SETTINGS.invite_message;
      if (!date) t = t.replace(/\s*(el\s+)?\{fecha\}/gi, "");
      t = t.replace(/\{nombre\}/gi, first).replace(/\{pareja\}/gi, ui.coupleName(wedding))
        .replace(/\{fecha\}/gi, date).replace(/\{enlace\}/gi, url);
      if (t.indexOf(url) === -1) t += " " + url;
      return t.replace(/[ \t]+([!,.?])/g, "$1").replace(/([¡¿])[ \t]+/g, "$1").replace(/[ \t]{2,}/g, " ").trim();
    }
    function waLink(guest, url) {
      var p = guest ? waPhone(guest.phone) : "";
      return "https://wa.me/" + p + "?text=" + encodeURIComponent(inviteText(guest, url));
    }

    // ---------- Pintado ----------
    function render() {
      root.textContent = "";
      if (!loaded) return;
      if (!form) return root.appendChild(emptyState());
      root.appendChild(topBar());
      root.appendChild(subTabs());
      if (view === "respuestas") root.appendChild(responsesView());
      else {
        var main = el("div", { className: "rsvp-ed__main" });
        if (view === "diseno") designView(main);
        else questionsView(main);
        main.appendChild(saveBar());
        // Editor a la izquierda y vista previa siempre visible a la derecha (debajo solo en pantallas muy estrechas).
        root.appendChild(el("div", { className: "rsvp-ed__grid" }, [main, previewBox()]));
        renderPreview();
      }
    }

    function emptyState() {
      var btn = el("button", { type: "button", className: "btn", text: "Crear formulario" });
      btn.addEventListener("click", function () {
        btn.disabled = true;
        sb.from("wedding_forms").insert({
          wedding_id: wedding.id,
          settings: RF.withDefaults({}),
          questions: RF.defaultQuestions()
        }).select().single().then(function (r) {
          btn.disabled = false;
          if (r.error) return say(auth.friendly(r.error), false);
          form = r.data;
          resetDraft();
          setView("diseno");
          render();
          say("Formulario creado con unas preguntas de ejemplo. Ajusta textos, diseño y preguntas, y envía los enlaces.", true);
          if (opts.onChange) opts.onChange();
        });
      });
      return el("div", { className: "rsvp-ed__empty" }, [
        el("h3", { text: "Formulario de confirmación" }),
        el("p", { text: "Un formulario con el diseño y las preguntas que elijas para que los invitados confirmen si vienen, qué menú quieren o si tienen alergias. Cada invitado recibe su enlace personal (por WhatsApp o correo) y, al responder, se actualiza su ficha en «Invitados» y «Mesas»." }),
        btn
      ]);
    }

    // Barra superior: abierto/cerrado y enlace general.
    function topBar() {
      var url = formUrl(form.token);
      var open = el("input", { type: "checkbox", role: "switch", "aria-label": "Recibiendo respuestas" });
      open.checked = form.is_open;
      open.addEventListener("change", function () {
        var on = open.checked;
        open.disabled = true;
        sb.from("wedding_forms").update({ is_open: on }).eq("wedding_id", wedding.id).then(function (r) {
          open.disabled = false;
          if (r.error) { open.checked = !on; return say(auth.friendly(r.error), false); }
          form.is_open = on;
          render();
          say(on ? "El formulario vuelve a aceptar respuestas." : "Formulario cerrado: los invitados ya no pueden responder.", true);
        });
      });
      var input = el("input", { type: "text", id: "rsvp-general-url", readonly: true, value: url });
      input.addEventListener("focus", function () { input.select(); });
      var copyBtn = el("button", { type: "button", className: "rsvp-ed__act rsvp-ed__act--main", text: "Copiar" });
      var copyTimer = null;
      copyBtn.addEventListener("click", function () {
        copy(url).then(function () {
          copyBtn.textContent = "¡Copiado!";
          copyBtn.classList.add("is-done");
          clearTimeout(copyTimer);
          copyTimer = setTimeout(function () { copyBtn.textContent = "Copiar"; copyBtn.classList.remove("is-done"); }, 1800);
        });
      });
      var regen = el("button", { type: "button", className: "rsvp-ed__minor", text: "Nuevo enlace" });
      regen.addEventListener("click", function () {
        if (!confirm("¿Generar un enlace general nuevo? El actual dejará de funcionar. Los enlaces personales de cada invitado no cambian.")) return;
        sb.rpc("regenerate_rsvp_token", { p_wedding: wedding.id }).then(function (r) {
          if (r.error) return say(auth.friendly(r.error), false);
          form.token = r.data;
          render();
          say("Enlace general nuevo creado. El anterior ya no funciona.", true);
        });
      });
      var del = el("button", { type: "button", className: "rsvp-ed__minor rsvp-ed__minor--danger", text: "Eliminar formulario" });
      del.addEventListener("click", function () {
        if (!confirm("¿Eliminar el formulario? Ningún enlace funcionará. Las respuestas recibidas se conservan.")) return;
        sb.from("wedding_forms").delete().eq("wedding_id", wedding.id).then(function (r) {
          if (r.error) return say(auth.friendly(r.error), false);
          removeUnused(savedImages().concat(uploads), []); // su logo y su portada también
          uploads = [];
          form = null;
          resetDraft();
          render();
          say("Formulario eliminado.", true);
          if (opts.onChange) opts.onChange();
        });
      });
      var closedByDate = form.deadline && ui.daysUntil(form.deadline) < 0;
      var isOpen = form.is_open && !closedByDate;
      var sub = !form.is_open ? "Los invitados no pueden responder."
        : closedByDate ? "Pasó la fecha límite (" + ui.fmtDate(form.deadline) + "). Cámbiala en «Diseño y textos»."
        : form.deadline ? "Hasta el " + ui.parseDate(form.deadline).toLocaleDateString("es-CO", { day: "numeric", month: "long" }) + "."
        : "Sin fecha límite.";

      return el("div", { className: "rsvp-ed__bar" + (isOpen ? " is-open" : " is-closed") }, [
        el("div", { className: "rsvp-ed__bar-head" }, [
          el("label", { className: "switch rsvp-ed__status" }, [
            open, el("span", { className: "switch__track", "aria-hidden": "true" }),
            el("span", { className: "rsvp-ed__status-text" }, [
              el("strong", { text: isOpen ? "Recibiendo respuestas" : "Formulario cerrado" }),
              el("small", { text: sub })
            ])
          ]),
          el("div", { className: "rsvp-ed__bar-menu" }, [regen, del])
        ]),
        el("div", { className: "rsvp-ed__link" }, [
          el("label", { for: input.id }, ["Enlace general ", el("small", { text: "para grupos de WhatsApp o redes" })]),
          el("div", { className: "rsvp-ed__link-row" }, [
            input,
            el("div", { className: "rsvp-ed__link-actions" }, [
              copyBtn,
              el("a", { className: "rsvp-ed__act", href: waLink(null, url), target: "_blank", rel: "noopener", text: "WhatsApp" }),
              el("a", { className: "rsvp-ed__act", href: url, target: "_blank", rel: "noopener", text: "Abrir ↗" })
            ])
          ])
        ])
      ]);
    }

    function subTabs() {
      var bar = el("div", { className: "tabs rsvp-ed__tabs", role: "tablist", "aria-label": "Formulario" });
      [["diseno", "Diseño y textos"], ["preguntas", "Preguntas (" + draft.questions.length + ")"], ["respuestas", "Respuestas (" + responses.length + ")"]].forEach(function (t) {
        var b = el("button", { type: "button", className: "tabs__tab", role: "tab", "aria-selected": String(view === t[0]), text: t[1] });
        b.addEventListener("click", function () { setView(t[0]); render(); });
        bar.appendChild(b);
      });
      return bar;
    }

    // ---------- Vista previa ----------
    var previewFrame = null, previewTimer = null;
    function previewBox() {
      previewFrame = el("div", { className: "rsvp-ed__frame" });
      var mode = el("select", { "aria-label": "Vista previa como" }, [
        el("option", { value: "general", text: "Enlace general" }),
        el("option", { value: "personal", text: "Enlace personal" })
      ]);
      mode.value = previewMode;
      mode.addEventListener("change", function () { previewMode = mode.value; renderPreview(); });
      return el("aside", { className: "rsvp-ed__preview" }, [
        el("div", { className: "rsvp-ed__preview-head" }, [el("span", { text: "Vista previa (móvil)" }), mode]),
        previewFrame
      ]);
    }
    function renderPreview() {
      if (!previewFrame) return;
      var sample = guests[0];
      RF.render(previewFrame, {
        mode: previewMode,
        open: true,
        deadline: draft.deadline || null,
        settings: draft.settings,
        questions: draft.questions,
        wedding: wedding,
        guest: previewMode === "personal" ? { name: sample ? sample.name : "Ana Pérez" } : null,
        response: null
      }, { preview: true });
    }
    function changed(structural) {
      dirty = true;
      if (saveStatus) { saveStatus.textContent = "Cambios sin guardar"; saveStatus.className = "is-dirty"; }
      if (structural) return render();
      clearTimeout(previewTimer);
      previewTimer = setTimeout(renderPreview, 120);
    }

    // ---------- Guardar ----------
    var saveStatus = null;
    function saveBar() {
      var btn = el("button", { type: "button", className: "btn", text: "Guardar cambios" });
      var undo = el("button", { type: "button", className: "btn btn--ghost", text: "Descartar" });
      saveStatus = el("small", { className: dirty ? "is-dirty" : "", text: dirty ? "Cambios sin guardar" : "Todo guardado" });
      btn.addEventListener("click", function () { save(btn); });
      undo.addEventListener("click", function () {
        if (!dirty || !confirm("¿Descartar los cambios sin guardar?")) return;
        removeUnused(uploads, savedImages());
        uploads = [];
        resetDraft();
        render();
      });
      return el("div", { className: "rsvp-ed__save" }, [btn, undo, saveStatus]);
    }

    function validate() {
      var qs = draft.questions;
      for (var i = 0; i < qs.length; i++) {
        var q = qs[i], n = "La pregunta " + (i + 1);
        q.label = (q.label || "").trim();
        q.help = (q.help || "").trim();
        if (!q.label) return n + " no tiene texto.";
        if (q.type === "choice" || q.type === "multi") {
          var seen = {};
          q.options = (q.options || []).map(function (o) { return String(o).trim().slice(0, 120); }).filter(function (o) {
            if (!o || seen[o]) return false;
            seen[o] = 1;
            return true;
          });
          if (q.options.length < 2) return n + " («" + q.label + "») necesita al menos dos opciones.";
        } else if (q.type === "menu") {
          if (!q.options.length) return "Marca al menos un menú en «" + q.label + "».";
        } else {
          q.options = [];
        }
      }
      var s = draft.settings;
      ["title", "attend_label", "yes_label", "no_label"].forEach(function (k) { s[k] = (s[k] || "").trim() || RF.DEFAULT_SETTINGS[k]; });
      if (s.design.cover_url && !RF.imageOk(s.design.cover_url)) return "La imagen de portada tiene que ser un enlace que empiece por https://";
      if (s.design.logo_url && !RF.imageOk(s.design.logo_url)) return "El logo tiene que ser un enlace que empiece por https://";
      return "";
    }

    function save(btn) {
      var problem = validate();
      if (problem) return say(problem, false);
      btn.disabled = true;
      var patch = { settings: draft.settings, questions: draft.questions, deadline: draft.deadline || null };
      var before = savedImages();
      sb.from("wedding_forms").update(patch).eq("wedding_id", wedding.id).select().single().then(function (r) {
        btn.disabled = false;
        if (r.error) return say(auth.friendly(r.error), false);
        form = r.data;
        // Fuera las imágenes que ya no usa (las sustituidas y las subidas sin llegar a usarse).
        removeUnused(before.concat(uploads), savedImages());
        uploads = [];
        resetDraft();
        render();
        say("Formulario guardado: los invitados ya lo ven así.", true);
      });
    }

    // ---------- Imágenes (logo y portada) en Supabase Storage ----------
    var uploads = []; // URLs subidas en esta edición y aún sin guardar

    function savedImages() {
      var d = (form && form.settings && form.settings.design) || {};
      return [d.logo_url, d.cover_url].filter(Boolean);
    }
    // Ruta dentro del bucket si la URL es nuestra (las de otras webs no se tocan).
    function storagePath(url) {
      var mark = "/storage/v1/object/public/" + BUCKET + "/";
      var i = String(url || "").indexOf(mark);
      return i === -1 ? null : decodeURIComponent(url.slice(i + mark.length).split("?")[0]);
    }
    function removeUnused(urls, keep) {
      var paths = urls.filter(function (u) { return keep.indexOf(u) === -1; }).map(storagePath).filter(Boolean);
      if (paths.length) sb.storage.from(BUCKET).remove(paths); // si falla, solo queda un archivo huérfano
    }

    function uploadImage(file, kind) {
      if (IMAGE_TYPES.indexOf(file.type) === -1) return Promise.reject(new Error("Sube una imagen PNG, JPG, WebP, GIF o SVG."));
      if (file.size > 5 * 1024 * 1024) return Promise.reject(new Error("La imagen pesa más de 5 MB. Redúcela y vuelve a probar."));
      var ext = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/svg+xml": "svg" }[file.type];
      var path = wedding.id + "/" + kind + "-" + Date.now() + "." + ext;
      return sb.storage.from(BUCKET).upload(path, file, { cacheControl: "31536000", contentType: file.type, upsert: false }).then(function (r) {
        if (r.error) throw r.error;
        var url = sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
        uploads.push(url);
        return url;
      });
    }

    // Imagen con miniatura, «Subir» (o arrastrar), «Quitar» y, como alternativa, pegar un enlace.
    function imagePicker(key, kind, label, hint, extra) {
      var d = draft.settings.design, url = d[key];
      var file = el("input", { type: "file", accept: IMAGE_TYPES.join(","), hidden: true });
      var thumb = el("div", { className: "rsvp-ed__img-thumb rsvp-ed__img-thumb--" + kind }, [
        url && RF.imageOk(url) ? el("img", { src: url, alt: "" }) : el("span", { text: kind === "logo" ? "Sin logo" : "Sin imagen" })
      ]);
      var upBtn = el("button", { type: "button", className: "btn btn--sm", text: url ? "Cambiar" : (kind === "logo" ? "Subir logo" : "Subir imagen") });
      var rmBtn = url ? el("button", { type: "button", className: "btn btn--sm btn--danger", text: "Quitar" }) : null;
      var link = input(url && !storagePath(url) ? url : "", function (v) { d[key] = v.trim(); }, { type: "url", maxlength: 600, placeholder: "https://…", "aria-label": label + ": enlace" });
      var linkBox = el("details", { className: "rsvp-ed__img-link" }, [el("summary", { text: "o pega un enlace" }), link]);
      if (link.value) linkBox.open = true;

      function take(f) {
        if (!f) return;
        upBtn.disabled = true;
        upBtn.textContent = "Subiendo…";
        uploadImage(f, kind).then(function (u) {
          d[key] = u;
          changed(true);
          say((kind === "logo" ? "Logo subido" : "Imagen subida") + ". Guarda los cambios para que lo vean los invitados.", true);
        }).catch(function (err) {
          upBtn.disabled = false;
          upBtn.textContent = url ? "Cambiar" : "Subir";
          say(err && err.message ? auth.friendly(err) : "No se pudo subir la imagen.", false);
        });
      }
      file.addEventListener("change", function () { take(file.files[0]); file.value = ""; });
      upBtn.addEventListener("click", function () { file.click(); });
      if (rmBtn) rmBtn.addEventListener("click", function () { d[key] = ""; changed(true); });

      var box = el("div", { className: "rsvp-ed__img" }, [
        thumb,
        el("div", { className: "rsvp-ed__img-body" }, [
          el("strong", { text: label }),
          el("small", { className: "rsvp-ed__help", text: hint }),
          el("div", { className: "rsvp-ed__img-actions" }, [upBtn, rmBtn]),
          linkBox,
          extra ? el("div", { className: "rsvp-ed__img-extra" }, extra) : null,
          file
        ])
      ]);
      // Arrastrar y soltar sobre el bloque.
      box.addEventListener("dragover", function (e) { e.preventDefault(); box.classList.add("is-drop"); });
      box.addEventListener("dragleave", function () { box.classList.remove("is-drop"); });
      box.addEventListener("drop", function (e) {
        e.preventDefault();
        box.classList.remove("is-drop");
        take(e.dataTransfer.files[0]);
      });
      return box;
    }

    // ---------- Diseño y textos ----------
    function input(value, onInput, props) {
      var area = !!(props && props.rows);
      var node = el(area ? "textarea" : "input", Object.assign(area ? {} : { type: "text" }, props || {}));
      node.value = value == null ? "" : value;
      node.addEventListener("input", function () { onInput(node.value); changed(); });
      return node;
    }
    var fid = 0;
    function field(label, control, note, help) {
      control.id = control.id || "rsvp-f" + (++fid);
      return el("div", { className: "field" }, [
        el("label", { for: control.id }, [label, note ? el("small", { text: " " + note }) : null]),
        control,
        help ? el("small", { className: "rsvp-ed__help", text: help }) : null
      ]);
    }

    function designView(main) {
      var s = draft.settings, d = s.design;
      function set(k) { return function (v) { s[k] = v; }; }

      // Textos
      var showDetails = el("input", { type: "checkbox" });
      showDetails.checked = s.show_details !== false;
      showDetails.addEventListener("change", function () { s.show_details = showDetails.checked; changed(); });
      var deadline = el("input", { type: "date" });
      deadline.value = draft.deadline || "";
      deadline.addEventListener("input", function () { draft.deadline = deadline.value; changed(); });

      main.appendChild(el("fieldset", null, [
        el("legend", { text: "Textos" }),
        field("Título", input(s.title, set("title"), { maxlength: 120 })),
        field("Mensaje de bienvenida", input(s.intro, set("intro"), { rows: 3, maxlength: 2000 })),
        el("div", { className: "form__row" }, [
          field("Gracias (si viene)", input(s.thanks_yes, set("thanks_yes"), { rows: 3, maxlength: 600 })),
          field("Gracias (si no viene)", input(s.thanks_no, set("thanks_no"), { rows: 3, maxlength: 600 }))
        ]),
        field("Fecha límite para responder", deadline, "(opcional)", "Después de esa fecha el formulario se cierra solo."),
        el("label", { className: "check" }, [showDetails, el("span", null, [
          el("strong", { text: "Mostrar fecha y lugar de la boda" }), el("br"), el("small", { text: "Se toman de la ficha de la boda." })
        ])])
      ]));

      // Diseño
      var themes = el("div", { className: "rsvp-ed__themes", role: "radiogroup", "aria-label": "Tema" });
      Object.keys(RF.THEMES).forEach(function (k) {
        var t = RF.THEMES[k];
        var radio = el("input", { type: "radio", name: "rsvp-theme", value: k });
        radio.checked = d.theme === k;
        radio.addEventListener("change", function () { d.theme = k; d.accent = ""; changed(true); });
        var sw = el("i");
        sw.style.background = "linear-gradient(135deg, " + t.bg + " 0 55%, " + t.accent + " 55% 100%)";
        themes.appendChild(el("label", { className: "rsvp-ed__theme" }, [radio, el("span", null, [sw, t.label])]));
      });

      var theme = RF.THEMES[d.theme] || RF.THEMES.clasico;
      var color = el("input", { type: "color", "aria-label": "Color de acento" });
      color.value = /^#[0-9a-f]{6}$/i.test(d.accent) ? d.accent : theme.accent;
      color.addEventListener("input", function () { d.accent = color.value; changed(); });
      var resetColor = el("button", { type: "button", className: "btn btn--sm btn--ghost", text: "Usar el del tema" });
      resetColor.addEventListener("click", function () { d.accent = ""; changed(true); });

      var font = el("select", null, [el("option", { value: "", text: "La del tema (" + RF.FONTS[theme.font].label.split(" (")[0] + ")" })].concat(
        Object.keys(RF.FONTS).map(function (k) { return el("option", { value: k, text: RF.FONTS[k].label }); })));
      font.value = d.font || "";
      font.addEventListener("change", function () { d.font = font.value; changed(); });

      var orn = el("select", null, Object.keys(RF.ORNAMENTS).map(function (k) { return el("option", { value: k, text: RF.ORNAMENTS[k] }); }));
      orn.value = d.ornament || "none";
      orn.addEventListener("change", function () { d.ornament = orn.value; changed(); });

      main.appendChild(el("fieldset", null, [
        el("legend", { text: "Diseño" }),
        themes,
        el("div", { className: "form__row" }, [
          el("div", { className: "field" }, [el("label", { text: "Color de acento" }), el("div", { className: "rsvp-ed__color" }, [color, resetColor])]),
          field("Tipografía de los títulos", font)
        ]),
        field("Adorno", orn)
      ]));

      // Imágenes
      var logoSize = el("select", null, Object.keys(RF.LOGO_SIZES).map(function (k) { return el("option", { value: k, text: RF.LOGO_SIZES[k] }); }));
      logoSize.value = RF.LOGO_SIZES[d.logo_size] ? d.logo_size : "m";
      logoSize.addEventListener("change", function () { d.logo_size = logoSize.value; changed(); });
      var hideNames = el("input", { type: "checkbox" });
      hideNames.checked = !!d.hide_names;
      hideNames.addEventListener("change", function () { d.hide_names = hideNames.checked; changed(); });

      // Va lo primero de la pestaña: es lo que más se busca.
      main.insertBefore(el("fieldset", null, [
        el("legend", { text: "Logo e imágenes" }),
        imagePicker("logo_url", "logo", "Logo de la boda", "PNG con fondo transparente o SVG. Sale arriba, encima de los nombres.",
          d.logo_url ? [
            field("Tamaño del logo", logoSize),
            el("label", { className: "check" }, [hideNames, el("span", null, [
              el("strong", { text: "Ocultar los nombres" }), el("br"), el("small", { text: "Si el logo ya los lleva." })
            ])])
          ] : null),
        imagePicker("cover_url", "portada", "Imagen de portada", "Foto horizontal de la pareja o del lugar. Sale arriba del todo.")
      ]), main.firstChild);

      // Mensaje para enviar
      main.appendChild(el("fieldset", null, [
        el("legend", { text: "Mensaje para enviar el enlace" }),
        field("Texto de WhatsApp / correo", input(s.invite_message, set("invite_message"), { rows: 3, maxlength: 1000 }),
          "{nombre}, {pareja}, {fecha} y {enlace} se rellenan solos"),
        el("p", { className: "panel__note", text: "Ejemplo: " + inviteText(guests[0] || { name: "Ana" }, "https://…") })
      ]));
    }

    // ---------- Preguntas ----------
    function questionsView(main) {
      var s = draft.settings, qs = draft.questions;
      function set(k) { return function (v) { s[k] = v; }; }

      // Asistencia: siempre se pregunta.
      main.appendChild(el("div", { className: "rsvp-ed__q rsvp-ed__q--fixed" }, [
        el("div", { className: "rsvp-ed__q-head" }, [el("strong", { text: "Asistencia" }), el("span", { className: "badge", text: "Siempre" })]),
        field("Pregunta", input(s.attend_label, set("attend_label"), { maxlength: 160 })),
        el("div", { className: "form__row" }, [
          field("Botón «sí»", input(s.yes_label, set("yes_label"), { maxlength: 60 })),
          field("Botón «no»", input(s.no_label, set("no_label"), { maxlength: 60 }))
        ]),
        el("p", { className: "panel__note", text: "Al responder, el invitado queda «Confirmado» o «No viene» en Invitados. Si responde por el enlace general, se busca su nombre en la lista." })
      ]));

      qs.forEach(function (q, i) { main.appendChild(questionCard(q, i)); });

      // Añadir
      var has = {};
      qs.forEach(function (q) { has[q.type] = true; });
      var add = el("div", { className: "rsvp-ed__add" }, [el("p", { text: "Añadir pregunta:" })]);
      Object.keys(RF.TYPES).forEach(function (t) {
        var special = t === "menu" || t === "allergies";
        var b = el("button", { type: "button", className: "btn btn--sm btn--ghost", text: "+ " + RF.TYPES[t], disabled: special && has[t] });
        if (special) b.title = has[t] ? "Ya hay una pregunta de este tipo" : "Se guarda en la ficha del invitado";
        b.addEventListener("click", function () {
          if (qs.length >= 40) return say("Máximo 40 preguntas.", false);
          qs.push(newQuestion(t));
          changed(true);
        });
        add.appendChild(b);
      });
      main.appendChild(add);
    }

    function newQuestion(type) {
      var q = { id: RF.newId(), type: type, label: "", help: "", required: false, only_attending: true, options: [] };
      if (type === "menu") { q.label = "¿Qué menú prefieres?"; q.required = true; q.options = ["normal", "vegetariano", "vegano", "sin_gluten", "infantil"]; }
      if (type === "allergies") { q.label = "¿Tienes alguna alergia o intolerancia alimentaria?"; q.help = "Déjalo en blanco si no tienes ninguna."; }
      if (type === "choice" || type === "multi") q.options = ["Opción 1", "Opción 2"];
      if (type === "yesno") q.label = "";
      return q;
    }

    function questionCard(q, i) {
      var qs = draft.questions;
      function tool(text, label, fn, disabled) {
        var b = el("button", { type: "button", className: "btn btn--sm btn--ghost", text: text, "aria-label": label, title: label, disabled: disabled });
        b.addEventListener("click", fn);
        return b;
      }
      var head = el("div", { className: "rsvp-ed__q-head" }, [
        el("strong", { text: (i + 1) + " · " + RF.TYPES[q.type] }),
        q.type === "menu" || q.type === "allergies" ? el("span", { className: "badge badge--rsvp-confirmado", text: "Va a la ficha del invitado" }) : null,
        el("span", { className: "rsvp-ed__q-tools" }, [
          tool("↑", "Subir", function () { qs.splice(i - 1, 0, qs.splice(i, 1)[0]); changed(true); }, i === 0),
          tool("↓", "Bajar", function () { qs.splice(i + 1, 0, qs.splice(i, 1)[0]); changed(true); }, i === qs.length - 1),
          tool("✕", "Quitar pregunta", function () {
            var used = responses.some(function (r) { return r.answers && r.answers[q.id] != null; });
            if (used && !confirm("Hay respuestas a esta pregunta. Si la quitas, dejarán de verse en la lista. ¿Quitarla?")) return;
            qs.splice(i, 1);
            changed(true);
          })
        ])
      ]);

      var label = input(q.label, function (v) { q.label = v; }, { maxlength: 250, placeholder: "Escribe la pregunta" });
      var help = input(q.help, function (v) { q.help = v; }, { maxlength: 250, placeholder: "Aclaración opcional" });
      var body = [head, field("Pregunta", label), field("Texto de ayuda", help, "(opcional)")];

      if (q.type === "choice" || q.type === "multi") {
        var opts = el("textarea", { rows: Math.max(3, q.options.length + 1), maxlength: 3000 });
        opts.value = q.options.join("\n");
        opts.addEventListener("input", function () {
          q.options = opts.value.split("\n").map(function (o) { return o.trim(); }).filter(Boolean);
          changed();
        });
        body.push(field("Opciones", opts, "(una por línea)"));
      } else if (q.type === "menu") {
        body.push(el("div", { className: "field" }, [
          el("label", { text: "Menús que se ofrecen" }),
          el("div", { className: "rsvp-ed__menus" }, Object.keys(RF.MENUS).map(function (k) {
            var c = el("input", { type: "checkbox" });
            c.checked = q.options.indexOf(k) !== -1;
            c.addEventListener("change", function () {
              q.options = Object.keys(RF.MENUS).filter(function (m) { return m === k ? c.checked : q.options.indexOf(m) !== -1; });
              changed();
            });
            return el("label", { className: "check" }, [c, el("span", { text: RF.MENUS[k] })]);
          }))
        ]));
      }

      function flag(key, text) {
        var c = el("input", { type: "checkbox" });
        c.checked = !!q[key];
        c.addEventListener("change", function () { q[key] = c.checked; changed(); });
        return el("label", { className: "check" }, [c, el("span", { text: text })]);
      }
      body.push(el("div", { className: "rsvp-ed__q-flags" }, [flag("required", "Obligatoria"), flag("only_attending", "Solo si asiste")]));
      return el("div", { className: "rsvp-ed__q" }, body);
    }

    // ---------- Respuestas ----------
    function answerText(q, v) {
      if (v == null || v === "") return "";
      if (q.type === "menu") return (RF.MENUS[v] || v).replace(/ \(.*\)$/, "");
      if (q.type === "yesno") return v === "si" ? "Sí" : "No";
      if (Array.isArray(v)) return v.join(", ");
      return String(v);
    }

    function stat(label, value) {
      return el("div", { className: "stat" }, [
        el("div", { className: "stat__label", text: label }),
        el("div", { className: "stat__value stat__value--sm", text: String(value) })
      ]);
    }

    function guestLinkButtons(g) {
      var url = formUrl(g.rsvp_token);
      var copyBtn = el("button", { type: "button", className: "btn btn--sm btn--ghost", text: "Copiar enlace" });
      copyBtn.addEventListener("click", function () {
        copy(url).then(function () { say("Enlace personal de " + g.name + " copiado.", true); });
      });
      return [
        el("a", { className: "btn btn--sm", href: waLink(g, url), target: "_blank", rel: "noopener", text: "WhatsApp", title: g.phone ? "Enviar a " + g.phone : "Sin teléfono: elige el contacto en WhatsApp" }),
        copyBtn
      ];
    }

    function responsesView() {
      var qs = form.questions || [];
      var answered = byGuest();
      var pending = guests.filter(function (g) { return !answered[g.id]; });
      var outside = responses.filter(function (r) { return !r.guest_id; });
      var box = el("div");

      box.appendChild(el("div", { className: "stats stats--compact" }, [
        stat("Respuestas", responses.length),
        stat("Vienen", responses.filter(function (r) { return r.attending; }).length),
        stat("No vienen", responses.filter(function (r) { return !r.attending; }).length),
        stat("Sin responder", pending.length + (guests.length ? " de " + guests.length : "")),
        outside.length ? stat("Fuera de la lista", outside.length) : null
      ]));

      var csvBtn = el("button", { type: "button", className: "btn btn--sm", text: "Descargar respuestas (CSV)", disabled: !responses.length });
      csvBtn.addEventListener("click", function () {
        download("respuestas-" + slug(ui.coupleName(wedding)) + ".csv", [["Nombre", "En la lista", "Asiste"].concat(qs.map(function (q) { return q.label; })).concat(["Respondió"])].concat(
          responses.map(function (r) {
            return [r.name, r.guest_id ? "Sí" : "No", r.attending ? "Sí" : "No"]
              .concat(qs.map(function (q) { return answerText(q, r.answers[q.id]); }))
              .concat([new Date(r.updated_at).toLocaleString("es-CO")]);
          })));
      });
      var linksBtn = el("button", { type: "button", className: "btn btn--sm btn--ghost", text: "Descargar enlaces personales (CSV)", disabled: !guests.length });
      linksBtn.addEventListener("click", function () {
        download("enlaces-" + slug(ui.coupleName(wedding)) + ".csv", [["Nombre", "Grupo", "Teléfono", "Correo", "Respondió", "Enlace", "Mensaje"]].concat(
          guests.map(function (g) {
            var url = formUrl(g.rsvp_token);
            return [g.name, g.group_name, g.phone, g.email, answered[g.id] ? "Sí" : "No", url, inviteText(g, url)];
          })));
      });
      box.appendChild(el("div", { className: "guest-toolbar__actions", style: "margin-bottom:14px" }, [csvBtn, linksBtn]));

      if (responses.length) {
        var tbody = el("tbody");
        responses.forEach(function (r) {
          var cells = [
            el("td", null, [
              el("strong", { text: r.name }),
              r.guest_id ? el("small", { text: r.via === "personal" ? "Enlace personal" : "Enlace general" }) : el("small", { className: "warn", text: "No está en la lista" }),
              !r.guest_id ? addToListButton(r) : null
            ]),
            el("td", null, [el("span", { className: "badge badge--rsvp-" + (r.attending ? "confirmado" : "rechazado"), text: r.attending ? "Viene" : "No viene" })])
          ];
          qs.forEach(function (q) {
            cells.push(el("td", { className: q.type === "long" ? "rsvp-ed__long" : null, text: answerText(q, r.answers[q.id]) || "—" }));
          });
          var del = el("button", { type: "button", className: "btn btn--sm btn--danger", text: "✕", "aria-label": "Borrar la respuesta de " + r.name, title: "Borrar respuesta" });
          del.addEventListener("click", function () {
            if (!confirm("¿Borrar la respuesta de " + r.name + "? Su ficha de invitado no cambia.")) return;
            sb.from("wedding_rsvp_responses").delete().eq("id", r.id).then(function (x) {
              if (x.error) return say(auth.friendly(x.error), false);
              say("Respuesta borrada.", true);
              load();
            });
          });
          cells.push(el("td", { className: "num", text: new Date(r.updated_at).toLocaleDateString("es-CO", { day: "numeric", month: "short" }) }));
          cells.push(el("td", { className: "data-table__actions" }, [del]));
          tbody.appendChild(el("tr", null, cells));
        });
        box.appendChild(el("div", { className: "data-table-wrap" }, [
          el("table", { className: "data-table rsvp-ed__answers" }, [
            el("thead", null, [el("tr", null, [el("th", { text: "Invitado" }), el("th", { text: "Asiste" })]
              .concat(qs.map(function (q) { return el("th", { text: q.label }); }))
              .concat([el("th", { className: "num", text: "Fecha" }), el("th", null, [el("span", { className: "visually-hidden", text: "Acciones" })])]))]),
            tbody
          ])
        ]));
      } else {
        box.appendChild(el("p", { className: "empty", text: "Todavía no ha respondido nadie. Envía los enlaces desde aquí abajo o desde la pestaña «Invitados»." }));
      }

      if (pending.length) {
        box.appendChild(el("h3", { className: "share-page__sub", style: "margin-top:28px", text: "Aún no han respondido (" + pending.length + ")" }));
        box.appendChild(el("ul", { className: "rsvp-ed__pending" }, pending.map(function (g) {
          return el("li", null, [el("span", { text: g.name, title: g.phone || "Sin teléfono" })].concat(guestLinkButtons(g)));
        })));
        box.appendChild(el("p", { className: "panel__note", text: "Cada enlace es personal: quien lo abre responde por ese invitado y su ficha se actualiza sola. WhatsApp se abre con el mensaje escrito; sin teléfono, eliges el contacto. Para enviarlos todos de golpe con otra herramienta, descarga los enlaces en CSV." }));
      } else if (!guests.length) {
        box.appendChild(el("p", { className: "panel__note", text: "Sube la lista de invitados para enviar a cada uno su enlace personal. Mientras tanto, puedes compartir el enlace general." }));
      }
      return box;
    }

    // Alguien respondió por el enlace general con un nombre que no está en la lista: se le da de alta.
    function addToListButton(r) {
      var b = el("button", { type: "button", className: "btn btn--sm btn--ghost", text: "Añadir a la lista" });
      b.addEventListener("click", function () {
        var qs = form.questions || [];
        var menu = "normal", allergies = "";
        qs.forEach(function (q) {
          var v = r.answers[q.id];
          if (q.type === "menu" && v && RF.MENUS[v]) menu = v;
          if (q.type === "allergies" && v) allergies = v;
        });
        if (allergies && menu === "normal") menu = "alergias";
        b.disabled = true;
        sb.from("wedding_guests").insert({
          wedding_id: wedding.id, name: r.name,
          rsvp: r.attending ? "confirmado" : "rechazado",
          menu: r.attending ? menu : "normal",
          notes: r.attending && allergies ? ("Alergias: " + allergies).slice(0, 300) : ""
        }).select("id").single().then(function (x) {
          if (x.error) throw x.error;
          return sb.from("wedding_rsvp_responses").update({ guest_id: x.data.id }).eq("id", r.id);
        }).then(function (x) {
          if (x.error) throw x.error;
          say(r.name + " añadido a la lista de invitados.", true);
          if (opts.onGuestsChanged) opts.onGuestsChanged();
          return load();
        }).catch(function (err) {
          b.disabled = false;
          say(auth.friendly(err), false);
        });
      });
      return b;
    }

    // ---------- Columna «Formulario» de la tabla de Invitados ----------
    function cell(g) {
      if (!loaded || !form || !g.rsvp_token) return null;
      var r = byGuest()[g.id];
      return el("div", { className: "rsvp-cell" }, [
        r ? el("small", { className: "ok", text: (r.attending ? "Respondió: viene" : "Respondió: no viene") + " · " + new Date(r.updated_at).toLocaleDateString("es-CO", { day: "numeric", month: "short" }) })
          : el("small", { text: "Sin responder" }),
        el("span", { className: "rsvp-cell__actions" }, guestLinkButtons(g))
      ]);
    }

    load();

    return {
      reload: load,
      cell: cell,
      setWedding: function (w) { wedding = w; if (form) render(); },
      isDirty: function () { return dirty; }
    };
  }

  window.LAmore.rsvpAdmin = { editor: editor, waPhone: waPhone };
})();
