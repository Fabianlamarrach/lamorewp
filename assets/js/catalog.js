/* ==========================================================
   Catálogo del equipo (panel de superadmin, vista «Catálogo»).
   - Común a todas las bodas (tabla catalog_items): foto, nombre y nota,
     con una categoría (CATS). Pestañas: «Flores» y «Sillas». Para una
     categoría nueva basta con añadirla a CATS (y al check de la tabla)
     y decidir cómo se usa en el plano.
     · Flores: en «Mesas», la ventana de cada mesa deja ponerlas sobre la
       mesa y colocarlas (wedding_tables.flowers; ver seating-plan.js).
     · Sillas: props = { model, color }: el modelo y el color con que se
       dibujan en el plano y en 3D (LAmore.seating.CHAIR_MODELS); la foto
       se ve en las fichas. Se elige la de la boda (weddings.chair_id) y,
       si una mesa lleva otra, la de esa mesa (wedding_tables.chair_id).
     Desde el plano también se suben fotos nuevas, que entran aquí (add).
   - «Añadir…» (o arrastrar las fotos a la página): una ficha por foto,
     con el nombre del archivo; nombre, nota (y en las sillas, modelo y
     color) se corrigen en la propia tarjeta y se guardan al momento.
   - A cada foto se le quita el fondo en el navegador (queda recortada,
     para ponerla tal cual sobre la mesa), se recorta al borde y se reduce
     (lado mayor 800 px, WebP con transparencia) antes de subirla al bucket
     «wedding-assets», en la carpeta de su categoría. El recorte lo hace
     @imgly/background-removal, que se descarga (con su modelo, unos 40 MB
     la primera vez) solo al subir una foto. Si falla, la foto se sube con
     su fondo y la tarjeta ofrece «Quitar fondo». Las que ya vienen sin
     fondo (PNG o WebP transparentes) se dejan como están; SVG y GIF también.
   Necesita session.js y wedding-ui.js (y seating-plan.js para los modelos
   de silla). Textos de usuario siempre con textContent.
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
  function nameFromFile(file, fallback) {
    var n = String(file.name || "").replace(/\.[a-z0-9]+$/i, "").replace(/[-_.]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
    return n ? n.charAt(0).toUpperCase() + n.slice(1) : fallback;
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


  // Categorías del catálogo (tabla catalog_items, columna category).
  var CATS = {
    flor: {
      tab: "Flores", one: "flor", many: "flores", folder: "flores", fallback: "Flor",
      add: "+ Añadir flores", hint: "o arrastra las fotos aquí · una por arreglo, se les quita el fondo",
      search: "Nombre, color, temporada…", notes: "Color, temporada, proveedor…",
      empty: "Aún no hay flores. Añade las fotos de las que ofrecéis y podrás elegirlas en cada mesa.",
      cutTitle: "Recortar el arreglo para ponerlo sobre la mesa"
    },
    silla: {
      tab: "Sillas", one: "silla", many: "sillas", folder: "sillas", fallback: "Silla",
      add: "+ Añadir sillas", hint: "o arrastra las fotos aquí · una por modelo, se les quita el fondo",
      search: "Nombre, modelo, proveedor…", notes: "Proveedor, unidades, precio…",
      empty: "Aún no hay sillas. Añade las fotos de las que ofrecéis: en el plano de cada boda se elige la de la boda y, si alguna mesa lleva otra, la de esa mesa.",
      cutTitle: "Recortar la silla para que la foto quede limpia en las fichas"
    }
  };
  var ORDER = ["flor", "silla"];
  // Categorías que aún no se usan: su pestaña dice «Próximamente» y no monta la galería.
  // Las sillas se encienden con CHAIRS_READY de seating-plan.js.
  function soon(k) { return k === "silla" && !(window.LAmore.seating && window.LAmore.seating.CHAIRS_READY); }

  // Modelos con los que se dibuja una silla en el plano y en 3D (los define seating-plan.js).
  function chairModels() { return (window.LAmore.seating && window.LAmore.seating.CHAIR_MODELS) || {}; }
  // { model, color } de una silla, con lo de por defecto si falta algo.
  function chairStyle(item) {
    var M = chairModels(), p = (item && item.props) || {}, model = M[p.model] ? p.model : "chiavari";
    var color = /^#[0-9a-f]{6}$/i.test(p.color || "") ? p.color : (M[model] && M[model].color) || "#c9a45c";
    return { model: model, color: color };
  }
  // Muestra de cómo se ve la silla en el plano, desde arriba.
  function chairSwatch(item) {
    var st = chairStyle(item);
    var n = el("span", { className: "chair-swatch pseat pseat--" + st.model, "aria-hidden": "true" }, [el("span", { className: "pseat__chair" })]);
    n.style.setProperty("--chair", st.color);
    return n;
  }

  // Sube la foto ya preparada a la carpeta de su categoría: { url, aspect, cutout, warn }.
  function upload(file, category, step) {
    if (IMAGE_TYPES.indexOf(file.type) === -1) return Promise.reject(new Error("«" + file.name + "» no es una imagen PNG, JPG, WebP, GIF o SVG."));
    return prepare(file, step).then(function (img) {
      if (img.blob.size > MAX_BYTES) throw new Error("«" + file.name + "» pesa más de 5 MB. Redúcela y vuelve a probar.");
      if (step) step("Subiendo");
      var rand = Math.random().toString(36).slice(2, 8);
      var path = CATS[category].folder + "/" + Date.now() + "-" + rand + "." + EXT[img.blob.type];
      return sb.storage.from(BUCKET).upload(path, img.blob, { cacheControl: "31536000", contentType: img.blob.type, upsert: false }).then(function (r) {
        if (r.error) throw r.error;
        return { url: sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl, aspect: img.aspect, cutout: img.cutout, warn: img.warn };
      });
    });
  }

  // Sube la foto y crea su ficha en el catálogo (nombre: el del archivo). Devuelve la fila
  // (con .warn si no se pudo quitar el fondo). Las sillas entran como Chiavari, con su color.
  function add(file, category, step) {
    if (!CATS[category]) return Promise.reject(new Error("Categoría desconocida: " + category));
    return upload(file, category, step).then(function (up) {
      var row = { category: category, name: nameFromFile(file, CATS[category].fallback), image_url: up.url, aspect: up.aspect, cutout: up.cutout };
      if (category === "silla") row.props = chairStyle(null);
      return sb.from("catalog_items").insert(row).select().single().then(function (r) {
        if (r.error) { removeFile(up.url); throw r.error; }
        if (up.warn) r.data.warn = up.warn;
        return r.data;
      });
    });
  }

  // Galería de una categoría. opts: { category, onCount(n) }.
  function gallery(container, opts) {
    opts = opts || {};
    var cat = opts.category || "flor", C = CATS[cat], chairs = cat === "silla";
    var items = [], used = {}, query = "", busy = false, loaded = false;
    var sid = "cat-search-" + cat;

    var message = el("div", { className: "form__message", role: "status" });
    var file = el("input", { type: "file", accept: IMAGE_TYPES.join(","), multiple: true, hidden: true });
    var replace = el("input", { type: "file", accept: IMAGE_TYPES.join(","), hidden: true });
    var replacing = null;
    var addBtn = el("button", { type: "button", className: "btn", text: C.add });
    var search = el("input", { type: "search", id: sid, placeholder: C.search });
    var grid = el("div", { className: "flower-grid" });
    var empty = el("p", { className: "empty" });
    var drop = el("div", { className: "flower-drop", "aria-hidden": "true" }, [el("span", { text: "Suelta las fotos para añadirlas al catálogo" })]);

    container.textContent = "";
    container.className = "flowers";
    [
      message,
      el("div", { className: "toolbar flowers__bar" }, [
        el("div", { className: "field" }, [el("label", { "for": sid, text: "Buscar" }), search]),
        el("div", { className: "flowers__add" }, [addBtn, el("small", { text: C.hint })])
      ]),
      grid, empty, drop, file, replace
    ].forEach(function (n) { container.appendChild(n); });

    function say(text, ok) { ui.showMessage(message, text, ok); }
    function clear() { message.className = "form__message"; message.textContent = ""; }
    function byId(id) { return items.filter(function (f) { return f.id === id; })[0]; }
    function sort() { items.sort(function (a, b) { return a.name.localeCompare(b.name, "es"); }); }
    function setBusy(on, label) {
      busy = on;
      addBtn.disabled = on;
      addBtn.textContent = on ? label : C.add;
    }
    function usedText(n) {
      if (!n) return "Sin usar";
      return chairs ? "En " + n + (n === 1 ? " boda" : " bodas") : "En " + n + (n === 1 ? " mesa" : " mesas");
    }

    // Sillas: modelo (cómo se dibuja) y color, con la muestra de cómo queda en el plano.
    function chairFields(f) {
      var M = chairModels(), st = chairStyle(f);
      var model = el("select", { "aria-label": "Modelo de " + f.name, "data-prop": "model" }, Object.keys(M).map(function (k) {
        return el("option", { value: k, text: M[k].label });
      }));
      model.value = st.model;
      var color = el("input", { type: "color", value: st.color, "aria-label": "Color de " + f.name, title: "Color en el plano y en 3D", "data-prop": "color" });
      return el("div", { className: "chair-card__style" }, [chairSwatch(f), model, color]);
    }

    function card(f) {
      var name = el("input", { type: "text", maxlength: 60, value: f.name, "aria-label": "Nombre de la " + C.one, "data-field": "name" });
      var notes = el("input", { type: "text", maxlength: 120, value: f.notes, placeholder: C.notes, "aria-label": "Nota de " + f.name, "data-field": "notes" });
      return el("article", { className: "flower-card", "data-item": f.id }, [
        el("div", { className: "flower-card__pic" + (f.cutout ? " is-cutout" : "") }, [el("img", { src: f.image_url, alt: f.name, loading: "lazy" })]),
        el("div", { className: "flower-card__body" }, [
          name, notes,
          chairs ? chairFields(f) : null,
          el("div", { className: "flower-card__foot" }, [
            el("small", { text: usedText(used[f.id] || 0) }),
            el("span", null, [
              !f.cutout && !/\.(svg|gif)$/i.test(f.image_url) ? el("button", { type: "button", className: "plan__link", "data-cut": f.id, title: C.cutTitle, text: "Quitar fondo" }) : null,
              el("button", { type: "button", className: "plan__link", "data-replace": f.id, text: "Cambiar foto" }),
              ui.iconButton("trash", "Eliminar " + f.name, { "data-del": f.id })
            ])
          ])
        ])
      ]);
    }

    function render() {
      var M = chairModels(), q = query.trim().toLowerCase();
      var list = items.filter(function (f) {
        var extra = chairs ? " " + ((M[chairStyle(f).model] || {}).label || "") : "";
        return !q || (f.name + " " + f.notes + extra).toLowerCase().indexOf(q) !== -1;
      });
      grid.textContent = "";
      list.forEach(function (f) { grid.appendChild(card(f)); });
      empty.hidden = !loaded || !!list.length;
      empty.textContent = items.length ? "Ninguna " + C.one + " coincide con la búsqueda." : C.empty;
      if (opts.onCount) opts.onCount(items.length);
    }

    // Uso: flores, en cuántas mesas; sillas, en cuántas bodas (la de la boda o la de alguna mesa).
    function usage() {
      if (!chairs) {
        return sb.from("wedding_tables").select("flowers").neq("flowers", "[]").then(function (r) {
          var out = {};
          ((!r.error && r.data) || []).forEach(function (t) {
            var seen = {}; // la misma flor puede estar varias veces en una mesa: cuenta una
            (Array.isArray(t.flowers) ? t.flowers : []).forEach(function (p) {
              if (!p || seen[p.id]) return;
              seen[p.id] = true;
              out[p.id] = (out[p.id] || 0) + 1;
            });
          });
          return out;
        });
      }
      return Promise.all([
        sb.from("weddings").select("id, chair_id").not("chair_id", "is", null),
        sb.from("wedding_tables").select("wedding_id, chair_id").not("chair_id", "is", null)
      ]).then(function (rs) {
        var seen = {}, out = {};
        var mark = function (cid, wid) {
          if (seen[cid + wid]) return;
          seen[cid + wid] = true;
          out[cid] = (out[cid] || 0) + 1;
        };
        ((!rs[0].error && rs[0].data) || []).forEach(function (w) { mark(w.chair_id, w.id); });
        ((!rs[1].error && rs[1].data) || []).forEach(function (t) { mark(t.chair_id, t.wedding_id); });
        return out;
      });
    }

    function load() {
      return Promise.all([
        sb.from("catalog_items").select("*").eq("category", cat).order("name"),
        usage()
      ]).then(function (res) {
        if (res[0].error) throw res[0].error;
        items = res[0].data;
        used = res[1];
        loaded = true;
        sort();
        render();
      }).catch(function (err) {
        say(/catalog_items/.test(String(err && err.message)) && /exist|schema cache|find/i.test(String(err.message))
          ? "El catálogo aún no está en la base de datos: aplica las migraciones (npm run db:migrate)."
          : auth.friendly(err), false);
      });
    }

    // Una ficha por foto. Las que fallan se cuentan y no paran al resto.
    function addFiles(files) {
      files = Array.prototype.slice.call(files || []).filter(function (f) { return /^image\//.test(f.type); });
      if (!files.length || busy) return;
      clear();
      var done = 0, errors = [], warn = "";
      setBusy(true, "Preparando 1 de " + files.length + "…");
      files.reduce(function (chain, f, i) {
        return chain.then(function () {
          var of = files.length > 1 ? " " + (i + 1) + " de " + files.length : "";
          return add(f, cat, function (what) { setBusy(true, what + of + "…"); }).then(function (row) {
            if (row.warn) { warn = row.warn; delete row.warn; }
            items.push(row);
            done++;
          }).catch(function (err) { errors.push(auth.friendly(err)); });
        });
      }, Promise.resolve()).then(function () {
        setBusy(false);
        sort();
        render();
        var One = C.one.charAt(0).toUpperCase() + C.one.slice(1);
        if (errors.length) say((done ? done + " " + (done === 1 ? C.one + " añadida" : C.many + " añadidas") + ". " : "") + errors[0] + (errors.length > 1 ? " (y " + (errors.length - 1) + " más)" : ""), false);
        else if (warn) say(warn, false);
        else say(done === 1 ? One + " añadida. Corrige su nombre en la tarjeta si hace falta." + (chairs ? " Elige también su modelo y su color." : "")
          : done + " " + C.many + " añadidas. Corrige sus nombres en las tarjetas si hace falta." + (chairs ? " Elige también su modelo y su color." : ""), true);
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
        var f = byId(input.closest("[data-item]").getAttribute("data-item"));
        if (f) input.value = f[input.getAttribute("data-field")];
        input.blur();
      }
    });
    grid.addEventListener("change", function (e) {
      var prop = e.target.closest("[data-prop]");
      if (prop) return saveStyle(prop);
      var input = e.target.closest("input[data-field]");
      if (!input) return;
      var f = byId(input.closest("[data-item]").getAttribute("data-item")), key = input.getAttribute("data-field");
      if (!f) return;
      var v = input.value.trim();
      if (key === "name" && !v) { input.value = f.name; return say("La " + C.one + " necesita un nombre.", false); }
      if (v === f[key]) { input.value = v; return; }
      var patch = {};
      patch[key] = v;
      sb.from("catalog_items").update(patch).eq("id", f.id).then(function (r) {
        if (r.error) { input.value = f[key]; return say(auth.friendly(r.error), false); }
        f[key] = v;
        input.value = v;
        if (key === "name") {
          var img = input.closest("[data-item]").querySelector("img");
          if (img) img.alt = v;
        }
        say("«" + f.name + "» guardada.", true);
      });
    });
    // Silla: al cambiar el modelo, toma su color de siempre (luego se puede cambiar).
    function saveStyle(input) {
      var box = input.closest("[data-item]"), f = byId(box.getAttribute("data-item"));
      if (!f) return;
      var before = chairStyle(f), next = { model: before.model, color: before.color }, key = input.getAttribute("data-prop");
      next[key] = input.value;
      if (key === "model") next.color = (chairModels()[next.model] || {}).color || next.color;
      var props = Object.assign({}, f.props || {}, next);
      var paint = function (st) {
        var sw = box.querySelector(".chair-swatch");
        if (sw) sw.replaceWith(chairSwatch({ props: st }));
        box.querySelector('[data-prop="model"]').value = st.model;
        box.querySelector('[data-prop="color"]').value = st.color;
      };
      paint(next);
      sb.from("catalog_items").update({ props: props }).eq("id", f.id).then(function (r) {
        if (r.error) { paint(before); return say(auth.friendly(r.error), false); }
        f.props = props;
        say("«" + f.name + "» guardada.", true);
      });
    }

    grid.addEventListener("click", function (e) {
      var b;
      if ((b = e.target.closest("[data-replace]"))) {
        replacing = byId(b.getAttribute("data-replace"));
        if (replacing) replace.click();
        return;
      }
      if ((b = e.target.closest("[data-cut]"))) {
        var c = byId(b.getAttribute("data-cut"));
        if (c) cutItem(c);
        return;
      }
      if (!(b = e.target.closest("[data-del]"))) return;
      var f = byId(b.getAttribute("data-del"));
      if (!f) return;
      var n = used[f.id] || 0;
      var what = !n ? "" : chairs
        ? " " + (n === 1 ? "La boda que la lleva vuelve" : "Las " + n + " bodas que la llevan vuelven") + " a la silla de siempre."
        : " Se quitará de " + n + (n === 1 ? " mesa" : " mesas") + " que la llevan.";
      if (!confirm("¿Eliminar «" + f.name + "» del catálogo?" + what)) return;
      sb.from("catalog_items").delete().eq("id", f.id).then(function (r) {
        if (r.error) return say(auth.friendly(r.error), false);
        removeFile(f.image_url);
        items = items.filter(function (x) { return x !== f; });
        render();
        say("«" + f.name + "» eliminada del catálogo.", true);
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

    // Cambia la foto por «picked» (pasa por el recorte del fondo) y borra la anterior.
    function swapImage(f, picked, okMsg) {
      setBusy(true, "Preparando…");
      return upload(picked, cat, function (what) { setBusy(true, what + "…"); }).then(function (up) {
        return sb.from("catalog_items").update({ image_url: up.url, aspect: up.aspect, cutout: up.cutout }).eq("id", f.id).then(function (r) {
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
    function cutItem(f) {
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

  // Vista «Catálogo»: una pestaña por categoría, cada una con su galería (se monta al abrirla).
  // opts: { tab: categoría con la que se abre, onTab(categoría), onCount(total) }.
  function panel(container, opts) {
    opts = opts || {};
    var tab = CATS[opts.tab] ? opts.tab : ORDER[0], mounted = {}, counts = {};
    var buttons = ORDER.map(function (k) {
      return el("button", { type: "button", className: "plan__tab", role: "tab", id: "cat-tab-" + k, "aria-controls": "cat-pane-" + k, "data-cat": k }, [
        CATS[k].tab, soon(k) ? el("span", { className: "catalog__soon-pill", text: "Próximamente" }) : el("span", { className: "catalog__count", "data-count": k })
      ]);
    });
    var panes = ORDER.map(function (k) {
      return el("div", { role: "tabpanel", id: "cat-pane-" + k, "aria-labelledby": "cat-tab-" + k, hidden: true });
    });
    container.textContent = "";
    container.className = "catalog";
    container.appendChild(el("div", { className: "plan__tabs catalog__tabs", role: "tablist", "aria-label": "Categorías del catálogo" }, buttons));
    panes.forEach(function (p) { container.appendChild(p); });

    function setCount(k, n) {
      counts[k] = n;
      var c = container.querySelector('[data-count="' + k + '"]');
      if (c) c.textContent = n ? String(n) : "";
      if (opts.onCount) opts.onCount(ORDER.reduce(function (s, x) { return s + (counts[x] || 0); }, 0));
    }
    function show(k) {
      tab = k;
      ORDER.forEach(function (x, i) {
        var on = x === k;
        buttons[i].setAttribute("aria-selected", String(on));
        buttons[i].classList.toggle("is-active", on);
        panes[i].hidden = !on;
      });
      var i = ORDER.indexOf(k);
      if (soon(k)) {
        if (!panes[i].firstChild) panes[i].appendChild(el("div", { className: "catalog__soon" }, [
          el("p", { className: "section__eyebrow", text: "Próximamente" }),
          el("h2", { text: "Sillas" }),
          el("p", { text: "Muy pronto podréis subir aquí las sillas que ofrecéis (Chiavari, Crossback, Medallón, acrílicas…) y elegir, en el plano de cada boda, la silla de la boda y la de cada mesa. Se verán en el plano, en 3D y en la lista impresa, con el total de cada una para el pedido al proveedor." })
        ]));
        return;
      }
      if (mounted[k]) mounted[k].reload();
      else mounted[k] = gallery(panes[i], { category: k, onCount: function (n) { setCount(k, n); } });
    }
    container.querySelector(".catalog__tabs").addEventListener("click", function (e) {
      var b = e.target.closest("[data-cat]");
      if (!b || b.getAttribute("data-cat") === tab) return;
      show(b.getAttribute("data-cat"));
      if (opts.onTab) opts.onTab(tab);
    });
    // Cuántas hay de cada una, para las pestañas (sin montar las galerías).
    ORDER.filter(function (k) { return !soon(k); }).forEach(function (k) {
      sb.from("catalog_items").select("id", { count: "exact", head: true }).eq("category", k).then(function (r) {
        if (!r.error) setCount(k, r.count || 0);
      });
    });
    show(tab);
    return {
      reload: function () { if (mounted[tab]) mounted[tab].reload(); },
      show: function (k) { if (CATS[k] && k !== tab) show(k); }
    };
  }

  window.LAmore.catalog = {
    panel: panel, gallery: gallery, add: add, chairStyle: chairStyle, chairSwatch: chairSwatch,
    CATS: CATS, IMAGE_TYPES: IMAGE_TYPES
  };
})();
