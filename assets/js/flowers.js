/* ==========================================================
   Galería de flores del equipo (panel de superadmin, vista «Flores»).
   - Catálogo común a todas las bodas (tabla flowers): foto, nombre y nota.
     En «Mesas», la ventana de cada mesa deja ponerlas sobre la mesa y
     colocarlas (wedding_tables.flowers; ver seating-plan.js); desde ahí
     también se suben fotos nuevas, que entran en esta galería (add).
   - «Añadir flores» (o arrastrar las fotos a la página): una flor por
     foto, con el nombre del archivo; nombre y nota se corrigen en la
     propia tarjeta y se guardan al salir del campo.
   - A cada foto se le quita el fondo en el navegador (el arreglo queda
     recortado, para ponerlo tal cual sobre la mesa), se recorta al borde y
     se reduce (lado mayor 800 px, WebP con transparencia) antes de subirla
     al bucket «wedding-assets», carpeta flores/. El recorte lo hace
     @imgly/background-removal, que se descarga (con su modelo, unos 40 MB
     la primera vez) solo al subir una foto. Si falla, la foto se sube con
     su fondo y la tarjeta ofrece «Quitar fondo». Las que ya vienen sin
     fondo (PNG o WebP transparentes) se dejan como están; SVG y GIF también.
   Necesita session.js y wedding-ui.js. Textos de usuario siempre
   con textContent.
   ========================================================== */
(function () {
  var auth = window.LAmore.auth;
  var ui = window.LAmore.ui;
  var sb = auth.client;
  var el = ui.el;

  var BUCKET = "wedding-assets"; // ver supabase/migrations/*_imagenes_formulario.sql
  var IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif", "image/svg+xml"];
  var EXT = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/svg+xml": "svg" };
  var WORK_SIDE = 1024, MAX_SIDE = 800, MAX_BYTES = 5 * 1024 * 1024;
  // Recorte del fondo en el navegador (modelo «isnet_quint8»); solo se carga al subir una foto.
  var BG_URL = "https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.7.0/+esm";
  var NO_CUT = "No se pudo quitar el fondo (revisa la conexión): la foto se ha subido con él. Prueba «Quitar fondo» en su tarjeta de la galería.";
  var bgLib = null;
  function loadBg() {
    if (!bgLib) bgLib = import(BG_URL).catch(function (err) { bgLib = null; throw err; });
    return bgLib;
  }

  // Ruta dentro del bucket si la URL es nuestra (las de otras webs no se tocan).
  function storagePath(url) {
    var mark = "/storage/v1/object/public/" + BUCKET + "/";
    var i = String(url || "").indexOf(mark);
    return i === -1 ? null : decodeURIComponent(url.slice(i + mark.length).split("?")[0]);
  }
  function removeFile(url) {
    var path = storagePath(url);
    if (path) sb.storage.from(BUCKET).remove([path]); // si falla, solo queda un archivo huérfano
  }

  // «rosa-blanca_01.jpg» -> «Rosa blanca 01»
  function nameFromFile(file) {
    var n = String(file.name || "").replace(/\.[a-z0-9]+$/i, "").replace(/[-_.]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
    return n ? n.charAt(0).toUpperCase() + n.slice(1) : "Flor";
  }

  function toCanvas(bmp, max) {
    var k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    var c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(bmp.width * k));
    c.height = Math.max(1, Math.round(bmp.height * k));
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    if (bmp.close) bmp.close();
    return c;
  }
  function canvasBlob(c, type, q) { return new Promise(function (done) { c.toBlob(done, type, q); }); }
  // Recuadro de lo que no es transparente y qué parte de la imagen lo es (clear, 0-1). null: todo transparente.
  function alphaBox(c) {
    var w = c.width, h = c.height, d = c.getContext("2d").getImageData(0, 0, w, h).data;
    var x0 = w, y0 = h, x1 = -1, y1 = -1, clear = 0;
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        if (d[(y * w + x) * 4 + 3] > 12) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        } else clear++;
      }
    }
    return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, clear: clear / (w * h) };
  }
  // Recorta al recuadro, reduce y codifica: { blob, aspect (ancho / alto), cutout, warn }.
  function finish(c, box, cutout, warn) {
    var k = Math.min(1, MAX_SIDE / Math.max(box.w, box.h));
    var out = document.createElement("canvas");
    out.width = Math.max(1, Math.round(box.w * k));
    out.height = Math.max(1, Math.round(box.h * k));
    out.getContext("2d").drawImage(c, box.x, box.y, box.w, box.h, 0, 0, out.width, out.height);
    var aspect = Math.min(10, Math.max(0.1, Math.round(out.width / out.height * 1000) / 1000));
    return canvasBlob(out, "image/webp", 0.9).then(function (blob) {
      // Navegadores sin WebP en canvas devuelven PNG, que también guarda la transparencia.
      return blob || canvasBlob(out, "image/png");
    }).then(function (blob) {
      if (!blob) throw new Error("No se pudo preparar la imagen.");
      return { blob: blob, aspect: aspect, cutout: cutout, warn: warn || "" };
    });
  }
  // Proporción de una imagen que no pasa por el canvas (SVG, GIF).
  function measure(file) {
    return new Promise(function (done) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        done(img.naturalWidth && img.naturalHeight ? Math.min(10, Math.max(0.1, img.naturalWidth / img.naturalHeight)) : 1);
      };
      img.onerror = function () { URL.revokeObjectURL(url); done(1); };
      img.src = url;
    });
  }

  // Deja la foto lista para la mesa: sin fondo, recortada al borde del arreglo y ligera.
  // step(texto) avisa de en qué va (el recorte tarda unos segundos; la primera vez, más).
  function prepare(file, step) {
    if (file.type === "image/svg+xml" || file.type === "image/gif" || !window.createImageBitmap) {
      return measure(file).then(function (a) { return { blob: file, aspect: a, cutout: false, warn: "" }; });
    }
    return createImageBitmap(file).then(function (bmp) {
      var c = toCanvas(bmp, WORK_SIDE), box = alphaBox(c);
      if (!box) throw new Error("«" + file.name + "» está vacía (es toda transparente).");
      if (box.clear > 0.05) return finish(c, box, true); // ya viene sin fondo
      if (step) step("Quitando el fondo");
      return canvasBlob(c, "image/png").then(function (png) {
        return loadBg().then(function (lib) {
          return lib.removeBackground(png, { model: "isnet_quint8", output: { format: "image/png" } });
        });
      }).then(function (cutBlob) { return createImageBitmap(cutBlob); }).then(function (bmp2) {
        var c2 = toCanvas(bmp2, WORK_SIDE), box2 = alphaBox(c2);
        if (!box2) throw new Error("sin sujeto");
        return finish(c2, box2, true);
      }).catch(function () {
        return finish(c, { x: 0, y: 0, w: c.width, h: c.height }, false, NO_CUT);
      });
    }, function () { throw new Error("«" + file.name + "» no se puede leer como imagen."); });
  }

  // Sube la foto ya preparada: { url, aspect, cutout, warn }.
  function upload(file, step) {
    if (IMAGE_TYPES.indexOf(file.type) === -1) return Promise.reject(new Error("«" + file.name + "» no es una imagen PNG, JPG, WebP, GIF o SVG."));
    return prepare(file, step).then(function (img) {
      if (img.blob.size > MAX_BYTES) throw new Error("«" + file.name + "» pesa más de 5 MB. Redúcela y vuelve a probar.");
      if (step) step("Subiendo");
      var rand = Math.random().toString(36).slice(2, 8);
      var path = "flores/" + Date.now() + "-" + rand + "." + EXT[img.blob.type];
      return sb.storage.from(BUCKET).upload(path, img.blob, { cacheControl: "31536000", contentType: img.blob.type, upsert: false }).then(function (r) {
        if (r.error) throw r.error;
        return { url: sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl, aspect: img.aspect, cutout: img.cutout, warn: img.warn };
      });
    });
  }

  // Sube la foto y crea su flor en la galería (nombre: el del archivo). Devuelve la fila
  // (con .warn si no se pudo quitar el fondo).
  function add(file, step) {
    return upload(file, step).then(function (up) {
      return sb.from("flowers").insert({ name: nameFromFile(file), image_url: up.url, aspect: up.aspect, cutout: up.cutout }).select().single().then(function (r) {
        if (r.error) { removeFile(up.url); throw r.error; }
        if (up.warn) r.data.warn = up.warn;
        return r.data;
      });
    });
  }

  function gallery(container, opts) {
    opts = opts || {};
    var flowers = [], used = {}, query = "", busy = false, loaded = false;

    var message = el("div", { className: "form__message", role: "status" });
    var file = el("input", { type: "file", accept: IMAGE_TYPES.join(","), multiple: true, hidden: true });
    var replace = el("input", { type: "file", accept: IMAGE_TYPES.join(","), hidden: true });
    var replacing = null;
    var addBtn = el("button", { type: "button", className: "btn", text: "+ Añadir flores" });
    var search = el("input", { type: "search", id: "fl-search", placeholder: "Nombre, color, temporada…" });
    var grid = el("div", { className: "flower-grid" });
    var empty = el("p", { className: "empty" });
    var drop = el("div", { className: "flower-drop", "aria-hidden": "true" }, [el("span", { text: "Suelta las fotos para añadirlas a la galería" })]);

    container.textContent = "";
    container.className = "flowers";
    [
      message,
      el("div", { className: "toolbar flowers__bar" }, [
        el("div", { className: "field" }, [el("label", { "for": "fl-search", text: "Buscar" }), search]),
        el("div", { className: "flowers__add" }, [addBtn, el("small", { text: "o arrastra las fotos aquí · una por arreglo, se les quita el fondo" })])
      ]),
      grid, empty, drop, file, replace
    ].forEach(function (n) { container.appendChild(n); });

    function say(text, ok) { ui.showMessage(message, text, ok); }
    function clear() { message.className = "form__message"; message.textContent = ""; }
    function byId(id) { return flowers.filter(function (f) { return f.id === id; })[0]; }
    function sort() { flowers.sort(function (a, b) { return a.name.localeCompare(b.name, "es"); }); }
    function setBusy(on, label) {
      busy = on;
      addBtn.disabled = on;
      addBtn.textContent = on ? label : "+ Añadir flores";
    }

    function card(f) {
      var name = el("input", { type: "text", maxlength: 60, value: f.name, "aria-label": "Nombre de la flor", "data-field": "name" });
      var notes = el("input", { type: "text", maxlength: 120, value: f.notes, placeholder: "Color, temporada, proveedor…", "aria-label": "Nota de " + f.name, "data-field": "notes" });
      var n = used[f.id] || 0;
      return el("article", { className: "flower-card", "data-flower": f.id }, [
        el("div", { className: "flower-card__pic" + (f.cutout ? " is-cutout" : "") }, [el("img", { src: f.image_url, alt: f.name, loading: "lazy" })]),
        el("div", { className: "flower-card__body" }, [
          name, notes,
          el("div", { className: "flower-card__foot" }, [
            el("small", { text: n ? "En " + n + (n === 1 ? " mesa" : " mesas") : "Sin usar" }),
            el("span", null, [
              !f.cutout && !/\.(svg|gif)$/i.test(f.image_url) ? el("button", { type: "button", className: "plan__link", "data-cut": f.id, title: "Recortar el arreglo para ponerlo sobre la mesa", text: "Quitar fondo" }) : null,
              el("button", { type: "button", className: "plan__link", "data-replace": f.id, text: "Cambiar foto" }),
              ui.iconButton("trash", "Eliminar " + f.name, { "data-del": f.id })
            ])
          ])
        ])
      ]);
    }

    function render() {
      var q = query.trim().toLowerCase();
      var list = flowers.filter(function (f) { return !q || (f.name + " " + f.notes).toLowerCase().indexOf(q) !== -1; });
      grid.textContent = "";
      list.forEach(function (f) { grid.appendChild(card(f)); });
      empty.hidden = !loaded || !!list.length;
      empty.textContent = flowers.length ? "Ninguna flor coincide con la búsqueda."
        : "Aún no hay flores. Añade las fotos de las que ofrecéis y podrás elegirlas en cada mesa.";
      if (opts.onCount) opts.onCount(flowers.length);
    }

    function load() {
      return Promise.all([
        sb.from("flowers").select("*").order("name"),
        sb.from("wedding_tables").select("flowers").neq("flowers", "[]")
      ]).then(function (res) {
        if (res[0].error) throw res[0].error;
        flowers = res[0].data;
        used = {};
        ((!res[1].error && res[1].data) || []).forEach(function (t) {
          var seen = {}; // la misma flor puede estar varias veces en una mesa: cuenta una
          (Array.isArray(t.flowers) ? t.flowers : []).forEach(function (p) {
            if (!p || seen[p.id]) return;
            seen[p.id] = true;
            used[p.id] = (used[p.id] || 0) + 1;
          });
        });
        loaded = true;
        sort();
        render();
      }).catch(function (err) {
        say(/flowers/.test(String(err && err.message)) && /exist|schema cache|find/i.test(String(err.message))
          ? "La galería de flores aún no está en la base de datos: aplica las migraciones (npm run db:migrate)."
          : auth.friendly(err), false);
      });
    }

    // Una flor por foto. Las que fallan se cuentan y no paran al resto.
    function addFiles(files) {
      files = Array.prototype.slice.call(files || []).filter(function (f) { return /^image\//.test(f.type); });
      if (!files.length || busy) return;
      clear();
      var done = 0, errors = [], warn = "";
      setBusy(true, "Preparando 1 de " + files.length + "…");
      files.reduce(function (chain, f, i) {
        return chain.then(function () {
          var of = files.length > 1 ? " " + (i + 1) + " de " + files.length : "";
          return add(f, function (what) { setBusy(true, what + of + "…"); }).then(function (row) {
            if (row.warn) { warn = row.warn; delete row.warn; }
            flowers.push(row);
            done++;
          }).catch(function (err) { errors.push(auth.friendly(err)); });
        });
      }, Promise.resolve()).then(function () {
        setBusy(false);
        sort();
        render();
        if (errors.length) say((done ? done + (done === 1 ? " flor añadida. " : " flores añadidas. ") : "") + errors[0] + (errors.length > 1 ? " (y " + (errors.length - 1) + " más)" : ""), false);
        else if (warn) say(warn, false);
        else say(done === 1 ? "Flor añadida. Corrige su nombre en la tarjeta si hace falta." : done + " flores añadidas. Corrige sus nombres en las tarjetas si hace falta.", true);
      });
    }

    addBtn.addEventListener("click", function () { file.click(); });
    file.addEventListener("change", function () { addFiles(file.files); file.value = ""; });
    search.addEventListener("input", function () { query = search.value; render(); });

    // Nombre y nota: se guardan al salir del campo (Intro también; Esc deshace).
    grid.addEventListener("keydown", function (e) {
      var input = e.target.closest("input[data-field]");
      if (!input) return;
      if (e.key === "Enter") { e.preventDefault(); input.blur(); }
      if (e.key === "Escape") {
        var f = byId(input.closest("[data-flower]").getAttribute("data-flower"));
        if (f) input.value = f[input.getAttribute("data-field")];
        input.blur();
      }
    });
    grid.addEventListener("change", function (e) {
      var input = e.target.closest("input[data-field]");
      if (!input) return;
      var f = byId(input.closest("[data-flower]").getAttribute("data-flower")), key = input.getAttribute("data-field");
      if (!f) return;
      var v = input.value.trim();
      if (key === "name" && !v) { input.value = f.name; return say("La flor necesita un nombre.", false); }
      if (v === f[key]) { input.value = v; return; }
      var patch = {};
      patch[key] = v;
      sb.from("flowers").update(patch).eq("id", f.id).then(function (r) {
        if (r.error) { input.value = f[key]; return say(auth.friendly(r.error), false); }
        f[key] = v;
        input.value = v;
        if (key === "name") {
          var img = input.closest("[data-flower]").querySelector("img");
          if (img) img.alt = v;
        }
        say("«" + f.name + "» guardada.", true);
      });
    });

    grid.addEventListener("click", function (e) {
      var b;
      if ((b = e.target.closest("[data-replace]"))) {
        replacing = byId(b.getAttribute("data-replace"));
        if (replacing) replace.click();
        return;
      }
      if ((b = e.target.closest("[data-cut]"))) {
        var c = byId(b.getAttribute("data-cut"));
        if (c) cutFlower(c);
        return;
      }
      if (!(b = e.target.closest("[data-del]"))) return;
      var f = byId(b.getAttribute("data-del"));
      if (!f) return;
      var n = used[f.id] || 0;
      if (!confirm("¿Eliminar «" + f.name + "» de la galería?" + (n ? " Se quitará de " + n + (n === 1 ? " mesa" : " mesas") + " que la llevan." : ""))) return;
      sb.from("flowers").delete().eq("id", f.id).then(function (r) {
        if (r.error) return say(auth.friendly(r.error), false);
        removeFile(f.image_url);
        flowers = flowers.filter(function (x) { return x !== f; });
        render();
        say("«" + f.name + "» eliminada de la galería.", true);
      });
    });

    replace.addEventListener("change", function () {
      var f = replacing, picked = replace.files[0];
      replacing = null;
      replace.value = "";
      if (!f || !picked || busy) return;
      clear();
      swapImage(f, picked, "Foto de «" + f.name + "» cambiada.");
    });

    // Cambia la foto de una flor por «picked» (pasa por el recorte del fondo) y borra la anterior.
    function swapImage(f, picked, okMsg) {
      setBusy(true, "Preparando…");
      return upload(picked, function (what) { setBusy(true, what + "…"); }).then(function (up) {
        return sb.from("flowers").update({ image_url: up.url, aspect: up.aspect, cutout: up.cutout }).eq("id", f.id).then(function (r) {
          if (r.error) { removeFile(up.url); throw r.error; }
          removeFile(f.image_url);
          f.image_url = up.url; f.aspect = up.aspect; f.cutout = up.cutout;
          return up.warn;
        });
      }).then(function (warn) {
        setBusy(false);
        render();
        say(warn || okMsg, !warn);
      }).catch(function (err) {
        setBusy(false);
        say(auth.friendly(err), false);
      });
    }
    // «Quitar fondo» de una foto que se subió con él.
    function cutFlower(f) {
      if (busy) return;
      clear();
      setBusy(true, "Preparando…");
      fetch(f.image_url).then(function (r) {
        if (!r.ok) throw new Error("No se pudo leer la foto de «" + f.name + "».");
        return r.blob();
      }).then(function (blob) {
        return swapImage(f, new File([blob], f.name, { type: blob.type }), "Fondo de «" + f.name + "» quitado.");
      }).catch(function (err) {
        setBusy(false);
        say(auth.friendly(err), false);
      });
    }

    // Arrastrar fotos desde el escritorio a cualquier parte de la galería.
    var depth = 0;
    function hasFiles(e) { return e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], "Files") !== -1; }
    function over(on) { container.classList.toggle("is-dropping", on); }
    container.addEventListener("dragenter", function (e) { if (hasFiles(e)) { e.preventDefault(); depth++; over(true); } });
    container.addEventListener("dragover", function (e) { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } });
    container.addEventListener("dragleave", function (e) { if (hasFiles(e) && --depth <= 0) { depth = 0; over(false); } });
    container.addEventListener("drop", function (e) {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      over(false);
      addFiles(e.dataTransfer.files);
    });

    render();
    load();
    return { reload: load };
  }

  window.LAmore.flowers = { gallery: gallery, add: add, IMAGE_TYPES: IMAGE_TYPES };
})();
