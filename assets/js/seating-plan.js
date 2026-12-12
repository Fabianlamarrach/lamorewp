/* ==========================================================
   Plan de mesas de una boda (panel de pareja y de superadmin).
   - Salón visto desde arriba (suelo de madera): lienzo lógico de
     1000 x 625 que se escala al ancho disponible. Mesas y elementos
     (pista, barra…) se arrastran para colocarlos; la posición se
     guarda en wedding_tables.
   - Bandeja inferior con dos pestañas: «Invitados» (agrupados por
     familia / grupo, con su color) y «Elementos» (añadir al salón).
   - Invitados: se arrastran a una mesa o a una silla concreta
     (en móvil: tocar invitado y después mesa o silla).
   - Al tocar una mesa o un invitado se abre su ficha flotante.
   - Elementos: además de mesas, pista, barra, música y entrada, decoración para vestir el
     plano (plantas, zona lounge, buffet, mesas de cóctel y photocall), dibujada en el CSS.
   - Girar: tirador redondo encima de la selección (clic = 90°; arrastrando,
     de 15 en 15°), botón «Girar 90°» de la ficha o tecla R. wedding_tables.rot.
   - Varias mesas a la vez: Mayús / Ctrl / ⌘ + clic, un recuadro sobre el
     suelo vacío o el botón «Seleccionar varias» (móvil). Arrastrando una
     (o con las flechas) se mueven todas; su ficha alinea, reparte,
     duplica y elimina. Esc suelta, Ctrl + A todas, Supr elimina.
   - «Editar mesa y sillas» (o doble clic en la mesa): ventana con la mesa en
     grande para cambiar nombre, plazas y reparto, mover cada silla alrededor
     de la mesa (wedding_tables.seat_layout) y cambiar a los invitados de silla.
     Se guarda todo junto al pulsar «Guardar».
   - Flores: en esa misma ventana se ponen flores sobre la mesa (hasta 12; la misma
     puede repetirse) tocando las de la galería del equipo (catalog_items, vista
     «Catálogo» del admin) y se arrastran hasta su sitio. El superadmin puede subir
     ahí mismo fotos nuevas, que entran en la galería ya sin fondo (flowers.js): el
     arreglo sale recortado, tal cual, sobre la mesa. Con uno marcado se cambia su
     tamaño («Pequeño», «Centro», «Camino» o la barra) y se gira. wedding_tables.flowers
     guarda [{ id, x, y, w, r }]: x, y desde el centro, en fracción del ancho y el
     fondo; w = ancho en unidades del plano; r = giro en grados.
     Se ven sobre la mesa en el plano, en su ficha y en la lista impresa.
   - Sillas (catálogo del equipo, categoría «silla»; ver catalog.js): el superadmin elige
     la de la boda con el botón «Sillas» de arriba (weddings.chair_id) y, si una mesa
     lleva otra, la de esa mesa en su ventana (wedding_tables.chair_id; vacío = la de la
     boda). Cada silla del catálogo tiene un modelo (CHAIR_MODELS) y un color con los
     que se dibuja en el plano y en 3D; su foto sale en la ficha de la mesa. La lista
     impresa suma cuántas hacen falta de cada una (para el pedido al proveedor).
   - «Ver en 3D»: abre el mismo salón en volumen (seating-3d.js, que se descarga
     al pulsarlo): lo que se ve es lo que hay colocado en el plano. Con «Mover mesas»
     se arrastran y giran ahí mismo, y se guarda igual que al moverlas en el plano.
   - Solo salen los invitados confirmados (toggle «Confirmado» de la
     lista de invitados); los que se añaden aquí entran confirmados.
   - opts.readOnly + opts.data ({ tables, guests, flowers, chairs }): solo mirar (sin
     bandeja ni edición); lo usa la página del enlace compartido.
   Necesita session.js y wedding-ui.js. Textos de usuario siempre
   con textContent.
   ========================================================== */
(function () {
  var SELF = document.currentScript && document.currentScript.src; // para cargar seating-3d.js desde la misma carpeta
  var auth = window.LAmore.auth;
  var ui = window.LAmore.ui;
  var sb = auth.client;
  var el = ui.el;

  // Medidas del salón en unidades del plano (las de la boda que se está viendo; ver setRoom).
  var ROOM_W = 1000, ROOM_H = 625, ROOM_MIN = 250, ROOM_MAX = 3000;
  var STAGE_W = ROOM_W, STAGE_H = ROOM_H, MARGIN = 8;
  var KINDS = {
    redonda: { label: "Mesa redonda", seats: 10 },
    rectangular: { label: "Mesa rectangular", seats: 12 },
    pista: { label: "Pista de baile", w: 220, h: 150 },
    barra: { label: "Barra", w: 180, h: 44 },
    escenario: { label: "Música / DJ", w: 130, h: 70 },
    entrada: { label: "Entrada", w: 120, h: 28 },
    // Decoración y zonas
    planta: { label: "Planta", w: 46, h: 46 },
    lounge: { label: "Zona lounge", w: 210, h: 140 },
    buffet: { label: "Buffet", w: 240, h: 50 },
    coctel: { label: "Mesa de cóctel", w: 40, h: 40 },
    photocall: { label: "Photocall", w: 150, h: 82 }
  };
  var MENUS = {
    normal: ["Menú normal", ""], vegetariano: ["Vegetariano", "V"], vegano: ["Vegano", "VG"],
    sin_gluten: ["Sin gluten", "SG"], infantil: ["Infantil", "N"], alergias: ["Alergias (ver notas)", "!"]
  };
  // Colores de grupo: oscuros para que las iniciales blancas se lean sobre la madera.
  var PALETTE = ["#8e3b52", "#3f5a7a", "#4f7a5a", "#a0652f", "#6b4f8a", "#2f7880", "#a34b3b", "#5d6b2f", "#7a4f6a", "#4a6b9a"];
  var SIDE_COLORS = { p1: "#a8586a", p2: "#4f6f8a", comun: "#94743a" };

  var GRID = 25, SNAP_PX = 6; // retícula (unidades del lienzo) y distancia de imán (píxeles de pantalla)
  // Escala del plano: 1 unidad = 2 cm (silla ~48 cm, ~68 cm por comensal; salón de 20 x 12,5 m).
  var CM = 2;
  // Sillas encendidas. Con false no se cargan ni se eligen (ni botón «Sillas» ni «Sillas de la mesa»;
  // todas las mesas llevan la de siempre) y en el catálogo la pestaña sale como «Próximamente».
  var CHAIRS_READY = true;
  // Modelos de silla: cómo se dibuja cada una en el plano (CSS .pseat--<modelo>) y en 3D
  // (seating-3d.js). color = el de siempre de ese modelo (en el catálogo se puede cambiar).
  var CHAIR_MODELS = {
    chiavari: { label: "Chiavari / Tiffany", color: "#c9a45c" },
    crossback: { label: "Crossback (madera, respaldo en X)", color: "#8a5a36" },
    thonet: { label: "Bistró / Thonet (madera curvada)", color: "#5b3b27" },
    medallon: { label: "Medallón / Luis XV (tapizada)", color: "#ece3d3" },
    ghost: { label: "Acrílica transparente (Ghost)", color: "#d9e6ee" },
    plegable: { label: "Plegable", color: "#f1f0ec" }
  };
  // { model, color } de una silla del catálogo (props), con lo de por defecto si falta algo.
  function chairStyle(c) {
    var p = (c && c.props) || {}, model = CHAIR_MODELS[p.model] ? p.model : "chiavari";
    return { model: model, color: /^#[0-9a-f]{6}$/i.test(p.color || "") ? p.color : CHAIR_MODELS[model].color };
  }
  var MAX_FLOWERS = 12; // flores por mesa (el mismo tope que el check de wedding_tables.flowers)
  // Ancho de un arreglo sobre la mesa, en unidades del plano (1 = 2 cm): suelto, centro y lo mínimo.
  var FLOWER = { min: 8, small: 14, center: 30 };

  // Sitios donde cae una flor nueva (después se arrastra): a lo largo del centro en la rectangular,
  // en corro alrededor del centro en la redonda.
  function flowerSlots(t) {
    if (t.kind === "rectangular") return [0, -0.25, 0.25, -0.4, 0.4, -0.125, 0.125].map(function (x) { return { x: x, y: 0 }; });
    return [{ x: 0, y: 0 }].concat([0, 3, 1, 4, 2, 5].map(function (k) {
      var a = (k * 60 - 90) * Math.PI / 180;
      return { x: 0.24 * Math.cos(a), y: 0.24 * Math.sin(a) };
    }));
  }
  // Medio ancho y medio alto del arreglo tal como queda en la mesa (w = su ancho; girado 90° se cruzan).
  function flowerHalf(o) {
    var a = o.aspect || 1, hw = o.w / 2, hh = o.w / a / 2;
    return Math.round(o.r / 90) % 2 ? { x: hh, y: hw } : { x: hw, y: hh };
  }
  // El ancho más grande con el que el arreglo cabe entero en el tablero.
  function flowerFit(t, o) {
    var s = size(t), a = o.aspect || 1;
    if (t.kind === "redonda") return Math.max(FLOWER.min, Math.floor(s.w / Math.sqrt(1 + 1 / (a * a))));
    return Math.max(FLOWER.min, Math.floor(Math.round(o.r / 90) % 2 ? Math.min(s.h, s.w * a) : Math.min(s.w, s.h * a)));
  }
  // La flor no se sale del tablero (o: { w, r, aspect }).
  function flowerClamp(t, x, y, o) {
    var s = size(t), h = flowerHalf(o);
    if (t.kind === "redonda") {
      var d = Math.hypot(x * s.w, y * s.h), max = Math.max(0, s.w / 2 - Math.min(h.x, h.y));
      if (d > max) { x *= max / d; y *= max / d; }
    } else {
      var mx = Math.max(0, 0.5 - h.x / s.w), my = Math.max(0, 0.5 - h.y / s.h);
      x = lim(x, -mx, mx); y = lim(y, -my, my);
    }
    return { x: Math.round(x * 1e4) / 1e4, y: Math.round(y * 1e4) / 1e4 };
  }

  function isTable(t) { return t.kind === "redonda" || t.kind === "rectangular"; }
  function lim(v, a, b) { return Math.min(b, Math.max(a, v)); }
  function meters(units) {
    return (units * CM / 100).toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " m";
  }
  // Metros sin ceros de sobra (20 · 12,5 · 18,04), para las medidas del salón.
  function metersShort(units) {
    return (units * CM / 100).toLocaleString("es-ES", { maximumFractionDigits: 2 });
  }
  // Sillas en las cabeceras de una mesa rectangular (hacen falta al menos 3 plazas).
  // Con «ambas» y plazas impares solo cabe una, la izquierda: así los lados largos quedan iguales.
  var HEADS = {
    ninguna: "Sin sillas en las cabeceras", izquierda: "Una silla en la cabecera izquierda",
    derecha: "Una silla en la cabecera derecha", ambas: "Una silla en cada cabecera"
  };
  function heads(t) {
    var hs = t.kind === "rectangular" && t.seats >= 3 ? t.head_side || "ninguna" : "ninguna";
    if (hs === "ambas") return t.seats % 2 ? { l: true, r: false, n: 1 } : { l: true, r: true, n: 2 };
    if (hs === "izquierda") return { l: true, r: false, n: 1 };
    if (hs === "derecha") return { l: false, r: true, n: 1 };
    return { l: false, r: false, n: 0 };
  }
  // Lados largos de una mesa rectangular: repartidas en los dos o todas en uno
  // (p. ej. la mesa de los novios, todos mirando al salón).
  var LONG = {
    ambos: "Repartidas en los dos lados", arriba: "Todas en el lado de arriba", abajo: "Todas en el lado de abajo"
  };
  // Sillas en el lado de arriba y en el de abajo (reparto automático; el resto van en las cabeceras).
  function rows(t) {
    var side = t.seats - heads(t).n, ls = t.kind === "rectangular" ? t.long_side || "ambos" : "ambos";
    if (ls === "arriba") return { top: side, bottom: 0 };
    if (ls === "abajo") return { top: 0, bottom: side };
    return { top: Math.ceil(side / 2), bottom: Math.floor(side / 2) };
  }

  // ---------- Dónde va cada silla ----------
  // Una entrada por silla: lado s y posición f (0..1) a lo largo de ese lado.
  //   redonda: s = "o", f = fracción de la vuelta (0 = arriba, en el sentido de las agujas del reloj)
  //   rectangular: s = "t" | "b" | "l" | "r" (arriba, abajo, izquierda, derecha), f = de izquierda a derecha / de arriba abajo
  // t.seat_layout = sillas colocadas a mano en la ventana de la mesa; si no, repartidas por igual.
  var SIDES = { redonda: "o", rectangular: "tblr" };
  function autoLayout(t) {
    var out = [], i;
    if (t.kind === "redonda") { for (i = 0; i < t.seats; i++) out.push({ s: "o", f: i / t.seats }); return out; }
    if (t.kind !== "rectangular") return out;
    // Primero las de arriba, luego las de abajo y al final las cabeceras (primero la izquierda).
    var r = rows(t), hd = heads(t);
    for (i = 0; i < r.top; i++) out.push({ s: "t", f: (i + .5) / r.top });
    for (i = 0; i < r.bottom; i++) out.push({ s: "b", f: (i + .5) / r.bottom });
    if (hd.l) out.push({ s: "l", f: .5 });
    if (hd.r) out.push({ s: "r", f: .5 });
    return out;
  }
  function customLayout(t) {
    var L = t.seat_layout, sides = SIDES[t.kind];
    return !!sides && Array.isArray(L) && L.length === t.seats && L.every(function (p) {
      return p && typeof p.s === "string" && p.s.length === 1 && sides.indexOf(p.s) !== -1 &&
        typeof p.f === "number" && p.f >= 0 && p.f <= 1;
    });
  }
  function layout(t) { return customLayout(t) ? t.seat_layout : autoLayout(t); }
  // Cuántas sillas hay en cada lado.
  function sideCount(t) {
    var c = { o: 0, t: 0, b: 0, l: 0, r: 0 };
    layout(t).forEach(function (p) { c[p.s]++; });
    return c;
  }
  // Sillas en el lado largo con más sillas (marca el largo de la mesa) y en la cabecera con más (marca el fondo).
  function perRow(t) { var c = sideCount(t); return Math.max(2, c.t, c.b); }
  function perHead(t) { var c = sideCount(t); return Math.max(c.l, c.r); }

  // Tamaño mínimo / máximo de cada elemento (para que quepan sillas y platos).
  function limits(t) {
    if (t.kind === "redonda") {
      var m = Math.min(64 + t.seats * 4, Math.max(56, Math.ceil(t.seats * 16 / Math.PI + 24)));
      return { minW: m, maxW: 320, minH: m, maxH: 320 };
    }
    if (t.kind === "rectangular") return { minW: perRow(t) * 26 + 16, maxW: 640, minH: Math.max(36, perHead(t) * 26 + 10), maxH: 200 };
    return { minW: 24, maxW: STAGE_W - 2 * MARGIN, minH: 20, maxH: STAGE_H - 2 * MARGIN };
  }

  // t.w / t.h guardados por el superadmin; si no hay, el tamaño automático de siempre.
  function size(t) {
    var L = limits(t);
    if (t.kind === "redonda") { var d = t.w ? lim(t.w, L.minW, L.maxW) : 64 + t.seats * 4; return { w: d, h: d }; }
    var auto = t.kind === "rectangular"
      ? { w: perRow(t) * 34 + 16, h: Math.max(54, perHead(t) * 34 + 16) }
      : { w: KINDS[t.kind].w, h: KINDS[t.kind].h };
    return { w: t.w ? lim(t.w, L.minW, L.maxW) : auto.w, h: t.h ? lim(t.h, L.minH, L.maxH) : auto.h };
  }

  // Margen en las esquinas de la mesa rectangular (las sillas no se salen del tablero).
  function edge(s) { return { x: 8, y: Math.min(8, s.h / 4) }; }
  // Silla en la posición p ({ s, f }) respecto al centro de una mesa de tamaño s, girada mirando a la mesa.
  function chairAt(s, p) {
    if (p.s === "o") {
      var a = p.f * Math.PI * 2 - Math.PI / 2, r = s.w / 2 + 15;
      return { x: Math.cos(a) * r, y: Math.sin(a) * r, rot: a * 180 / Math.PI + 90 };
    }
    var m = edge(s);
    if (p.s === "t" || p.s === "b") {
      var x = -s.w / 2 + m.x + (s.w - 2 * m.x) * p.f;
      return p.s === "t" ? { x: x, y: -s.h / 2 - 15, rot: 0 } : { x: x, y: s.h / 2 + 15, rot: 180 };
    }
    var y = -s.h / 2 + m.y + (s.h - 2 * m.y) * p.f;
    return p.s === "l" ? { x: -s.w / 2 - 15, y: y, rot: -90 } : { x: s.w / 2 + 15, y: y, rot: 90 };
  }
  // Lo contrario: el sitio junto a la mesa más cercano al punto x, y (respecto al centro).
  // step: tamaño del salto (0 = libre).
  function spotAt(t, s, x, y, step) {
    var snap = function (f) { return step ? Math.round(f / step) * step : f; };
    if (t.kind === "redonda") {
      var f = (Math.atan2(y, x) + Math.PI / 2) / (Math.PI * 2);
      return { s: "o", f: Math.round(((snap(f) % 1) + 1) % 1 * 1e4) / 1e4 };
    }
    var m = edge(s), dx = Math.abs(x) - s.w / 2, dy = Math.abs(y) - s.h / 2;
    var side = dy >= dx ? (y < 0 ? "t" : "b") : (x < 0 ? "l" : "r");
    var g = side === "t" || side === "b" ? (x + s.w / 2 - m.x) / (s.w - 2 * m.x) : (y + s.h / 2 - m.y) / (s.h - 2 * m.y);
    return { s: side, f: Math.round(lim(snap(lim(g, 0, 1)), 0, 1) * 1e4) / 1e4 };
  }

  // Posición de la silla i respecto al centro de la mesa (y giro para mirar a la mesa).
  function seatPos(t, i) { return chairAt(size(t), layout(t)[i]); }
  // Plato (cubierto) de la silla i, sobre el mantel.
  function platePos(t, i) {
    var s = size(t), p = layout(t)[i], c = chairAt(s, p);
    if (p.s === "o") {
      var a = p.f * Math.PI * 2 - Math.PI / 2, r = s.w / 2 - 12;
      return { x: Math.cos(a) * r, y: Math.sin(a) * r };
    }
    if (p.s === "t" || p.s === "b") return { x: c.x, y: p.s === "t" ? -s.h / 2 + 12 : s.h / 2 - 12 };
    return { x: p.s === "l" ? -s.w / 2 + 12 : s.w / 2 - 12, y: c.y };
  }

  // Espacio que ocupa cada elemento con sus sillas: distancia del centro a cada lado.
  // La silla llega 31 unidades (62 cm, con el respaldo) más allá del tablero.
  var CHAIR = 31;
  // Giro del elemento en grados (0-359), en el sentido de las agujas del reloj.
  function rotOf(t) { return ((Math.round(Number(t.rot) || 0) % 360) + 360) % 360; }
  // Caja que envuelve a un rectángulo (distancias l, r, t, b desde el centro) girado deg grados.
  function turned(f, deg) {
    if (!deg) return f;
    var a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), o = { l: 0, r: 0, t: 0, b: 0 };
    [[-f.l, -f.t], [f.r, -f.t], [f.r, f.b], [-f.l, f.b]].forEach(function (p) {
      var x = p[0] * c - p[1] * s, y = p[0] * s + p[1] * c;
      o.l = Math.max(o.l, -x); o.r = Math.max(o.r, x); o.t = Math.max(o.t, -y); o.b = Math.max(o.b, y);
    });
    return o;
  }
  // Con el giro aplicado (lo que ocupa de verdad en el salón).
  function footprint(t) { return t.kind === "redonda" ? footprint0(t) : turned(footprint0(t), rotOf(t)); }
  // Sin girar (como se dibuja antes de aplicar el giro, y en la ventana de la mesa).
  function footprint0(t) {
    var s = size(t), w = s.w / 2, h = s.h / 2;
    if (t.kind === "redonda") return { l: w + CHAIR, r: w + CHAIR, t: h + CHAIR, b: h + CHAIR };
    if (t.kind === "rectangular") {
      var c = sideCount(t);
      return { l: w + (c.l ? CHAIR : 0), r: w + (c.r ? CHAIR : 0), t: h + (c.t ? CHAIR : 0), b: h + (c.b ? CHAIR : 0) };
    }
    return { l: w, r: w, t: h, b: h };
  }

  // Si no hay vecino en una dirección, la distancia es hasta la pared.
  // Distancia libre de este elemento a su vecino más cercano en cada dirección, contando
  // las sillas (del respaldo de la silla al otro elemento o a sus sillas). Solo si están enfrentados.
  function measureLines(mv, boxes) {
    var out = [];
    Object.keys(AX).forEach(function (ax) {
      var K = AX[ax], before = null, after = null;
      boxes.forEach(function (o) {
        if (!(o[K.fclo] < mv[K.fchi] && o[K.fchi] > mv[K.fclo])) return;
        if (o[K.hi] <= mv[K.lo] && (!before || o[K.fhi] > before[K.fhi])) before = o;
        if (o[K.lo] >= mv[K.hi] && (!after || o[K.flo] < after[K.flo])) after = o;
      });
      // Sin vecino hacia ese lado: distancia hasta la pared del salón (desde el respaldo de la silla).
      var mid = (mv[K.clo] + mv[K.chi]) / 2, end = K.mid * 2;
      if (!before && mv[K.flo] >= 1) out.push({ measure: true, wall: true, v: !K.v, pos: mid, from: 0, to: mv[K.flo], label: meters(mv[K.flo]) });
      if (!after && end - mv[K.fhi] >= 1) out.push({ measure: true, wall: true, v: !K.v, pos: mid, from: mv[K.fhi], to: end, label: meters(end - mv[K.fhi]) });
      [[before, before, mv], [after, mv, after]].forEach(function (m) {
        var o = m[0], A = m[1], B = m[2];
        if (!o) return;
        var lo = Math.max(o[K.fclo], mv[K.fclo]), hi = Math.min(o[K.fchi], mv[K.fchi]), gap = B[K.flo] - A[K.fhi];
        if (gap >= 1) {
          out.push({ measure: true, v: !K.v, pos: (lo + hi) / 2, from: A[K.fhi], to: B[K.flo], label: meters(gap) });
        } else if (B[K.lo] - A[K.hi] >= 1) {
          // Las sillas se tocan o se meten en el otro elemento: no queda paso.
          out.push({ measure: true, tight: true, v: !K.v, pos: (lo + hi) / 2, from: A[K.hi], to: B[K.lo], label: "Sin paso" });
        }
      });
    });
    return out;
  }

  // Que no se salga del salón (con sus sillas).
  function clamp(t, x, y) {
    var f = footprint(t);
    return {
      x: Math.round(Math.min(STAGE_W - f.r - MARGIN, Math.max(f.l + MARGIN, x))),
      y: Math.round(Math.min(STAGE_H - f.b - MARGIN, Math.max(f.t + MARGIN, y)))
    };
  }

  // ---------- Guías inteligentes (como en Photoshop) ----------
  // Caja del elemento (sin sillas) centrada en x, y.
  // fl / fr / ft / fb: bordes contando las sillas (para medir distancias).
  function boxOf(t, x, y) {
    var s = size(t), f = footprint(t);
    var m = { l: s.w / 2, r: s.w / 2, t: s.h / 2, b: s.h / 2 };
    if (t.kind !== "redonda") m = turned(m, rotOf(t));
    return {
      l: x - m.l, r: x + m.r, t: y - m.t, b: y + m.b, cx: x, cy: y,
      fl: x - f.l, fr: x + f.r, ft: y - f.t, fb: y + f.b
    };
  }
  // Para cada eje: borde inferior / superior, centro, y los bordes del eje cruzado (f…: con sillas).
  var AX = {
    x: { lo: "l", hi: "r", c: "cx", clo: "t", chi: "b", flo: "fl", fhi: "fr", fclo: "ft", fchi: "fb", mid: STAGE_W / 2, cross: STAGE_H, v: true },
    y: { lo: "t", hi: "b", c: "cy", clo: "l", chi: "r", flo: "ft", fhi: "fb", fclo: "fl", fchi: "fr", mid: STAGE_H / 2, cross: STAGE_W, v: false }
  };
  // Cambia las medidas del salón con las que trabajan clamp, límites y guías.
  function setRoom(w, h) {
    STAGE_W = w; STAGE_H = h;
    AX.x.mid = w / 2; AX.x.cross = h;
    AX.y.mid = h / 2; AX.y.cross = w;
  }
  function roomSize(v, def) {
    var n = Math.round(Number(v));
    return Number.isFinite(n) && n >= ROOM_MIN && n <= ROOM_MAX ? n : def;
  }

  // Elementos en la misma fila (o columna) que mv, sus vecinos a cada lado y los huecos entre ellos.
  function spacingCtx(mv, boxes, K) {
    var row = boxes.filter(function (o) { return o[K.clo] < mv[K.chi] && o[K.chi] > mv[K.clo]; })
      .sort(function (a, b) { return a[K.lo] - b[K.lo]; });
    var L = null, R = null, gaps = [];
    row.forEach(function (o) {
      if (o[K.c] < mv[K.c] && (!L || o[K.hi] > L[K.hi])) L = o;
      if (o[K.c] > mv[K.c] && (!R || o[K.lo] < R[K.lo])) R = o;
    });
    for (var i = 0; i < row.length - 1; i++) {
      var a = row[i], b = row[i + 1], g = b[K.lo] - a[K.hi];
      if (g > 0 && !(a === L && b === R)) gaps.push({ g: g, a: a, b: b });
    }
    return { L: L, R: R, gaps: gaps };
  }

  // Cuánto mover mv en un eje para que encaje: bordes y centros de los demás, centro del salón
  // y misma separación que otros elementos de la fila.
  function axisDelta(mv, boxes, K, th) {
    var best = null, len = mv[K.hi] - mv[K.lo];
    function consider(d) { if (Math.abs(d) <= th && (best === null || Math.abs(d) < Math.abs(best))) best = d; }
    var targets = [K.mid];
    boxes.forEach(function (o) { targets.push(o[K.lo], o[K.c], o[K.hi]); });
    [mv[K.lo], mv[K.c], mv[K.hi]].forEach(function (m) { targets.forEach(function (tg) { consider(tg - m); }); });
    var sp = spacingCtx(mv, boxes, K);
    sp.gaps.forEach(function (g) {
      if (sp.L) consider(sp.L[K.hi] + g.g - mv[K.lo]);
      if (sp.R) consider(sp.R[K.lo] - g.g - len - mv[K.lo]);
    });
    if (sp.L && sp.R) consider((sp.L[K.hi] + sp.R[K.lo] - len) / 2 - mv[K.lo]);
    return best || 0;
  }

  // Líneas a dibujar para mv en su posición final: alineaciones exactas y separaciones iguales.
  function guideLines(mv, boxes) {
    var out = [];
    Object.keys(AX).forEach(function (ax) {
      var K = AX[ax], mine = [mv[K.lo], mv[K.c], mv[K.hi]];
      function hit(v) { return mine.some(function (m) { return Math.abs(m - v) < 1; }); }
      boxes.forEach(function (o) {
        [o[K.lo], o[K.c], o[K.hi]].forEach(function (tg) {
          if (hit(tg)) out.push({ v: K.v, pos: tg, from: Math.min(o[K.clo], mv[K.clo]) - 10, to: Math.max(o[K.chi], mv[K.chi]) + 10 });
        });
      });
      if (Math.abs(mv[K.c] - K.mid) < 1) out.push({ v: K.v, pos: K.mid, from: 0, to: K.cross, center: true });

      var sp = spacingCtx(mv, boxes, K);
      function seg(A, B) {
        var lo = Math.max(A[K.clo], B[K.clo]), hi = Math.min(A[K.chi], B[K.chi]);
        out.push({ gap: true, v: !K.v, pos: (lo + hi) / 2, from: A[K.hi], to: B[K.lo] });
      }
      function same(g) { return function (x) { return Math.abs(x.g - g) < 1; }; }
      var gl = sp.L ? mv[K.lo] - sp.L[K.hi] : 0, gr = sp.R ? sp.R[K.lo] - mv[K.hi] : 0;
      var both = gl > 0 && gr > 0 && Math.abs(gl - gr) < 1;
      var ml = gl > 0 ? sp.gaps.filter(same(gl)) : [], mr = gr > 0 ? sp.gaps.filter(same(gr)) : [];
      if (both || ml.length) seg(sp.L, mv);
      if (both || mr.length) seg(mv, sp.R);
      ml.concat(mr).forEach(function (g) { seg(g.a, g.b); });
    });
    // Una sola línea por posición (alineada con varios elementos: se alarga hasta abarcarlos).
    var merged = {};
    return out.filter(function (ln) {
      if (ln.gap) return true;
      var k = (ln.v ? "v" : "h") + Math.round(ln.pos * 2), m = merged[k];
      if (!m) { merged[k] = ln; return true; }
      m.from = Math.min(m.from, ln.from);
      m.to = Math.max(m.to, ln.to);
      m.center = m.center || ln.center;
      return false;
    });
  }

  function initials(name) {
    return name.trim().split(/\s+/).map(function (w) { return w[0]; }).join("").slice(0, 2).toUpperCase();
  }
  function firstName(name) { return name.trim().split(/\s+/)[0]; }
  function hash(str) {
    var h = 0;
    for (var i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
    return Math.abs(h);
  }

  // Lo que se ve en el centro de la mesa: el número si se llama «Mesa 7», si no el nombre.
  function badgeText(t) {
    var name = (t.name || "").trim();
    var m = name.match(/^mesa\s*(\d{1,3})$/i) || name.match(/^(\d{1,3})$/);
    return m ? { text: m[1], num: true } : { text: name || "Mesa", num: false };
  }

  function seatingPlan(container, wedding, opts) {
    opts = opts || {};
    var ro = !!opts.readOnly;
    var admin = !!opts.admin && !ro; // superadmin: puede cambiar el tamaño de los elementos
    var grid = false;
    try { grid = !ro && localStorage.getItem("lamore.plan.grid") === "1"; } catch (err) { /* sin almacenamiento */ }
    var tables = [], guests = [];
    var selGuest = null, selTable = null;
    var multi = [];        // varias mesas seleccionadas (2 o más); con una sola se usa selTable
    var selecting = false; // modo «Seleccionar varias»: tocar una mesa la añade o la quita (pensado para el móvil)
    var moving = null;     // mesas que se mueven juntas ahora mismo (no cuentan como vecinas para las guías)
    var filter = "pending", query = "";
    // opts.tab: pestaña de la bandeja con la que se abre; opts.onTab: avisa al cambiar.
    var tab = opts.tab === "elementos" && !ro ? "elementos" : "invitados";
    var hasGroup = false; // la columna group_name existe (migración aplicada)
    var flowerCat = [], hasFlowers = false; // galería de flores del equipo (si la migración está aplicada)
    var chairCat = [], hasChairs = false;   // sillas del catálogo del equipo (ídem)
    // Medidas del salón (plan_w / plan_h de la boda). Desde admin la boda llega sin ellas: se leen en load().
    var roomW = roomSize(wedding.plan_w, ROOM_W), roomH = roomSize(wedding.plan_h, ROOM_H);
    var hasRoom = wedding.plan_w != null; // las columnas existen (migración aplicada)
    function useRoom() { setRoom(roomW, roomH); }
    useRoom();

    function sides() {
      return {
        p1: "Invitados de " + (wedding.partner1_name || "la pareja (1)"),
        p2: "Invitados de " + (wedding.partner2_name || "la pareja (2)"),
        comun: "Comunes"
      };
    }
    function groupOf(g) {
      var name = hasGroup && g.group_name ? g.group_name.trim() : "";
      if (name) return { key: "g:" + name.toLowerCase(), label: name, color: PALETTE[hash(name.toLowerCase()) % PALETTE.length], named: true };
      return { key: "s:" + g.side, label: sides()[g.side] || "Invitados", color: SIDE_COLORS[g.side] || SIDE_COLORS.comun, named: false };
    }
    function groupNames() {
      var seen = {}, out = [];
      guests.forEach(function (g) {
        var n = (g.group_name || "").trim();
        if (n && !seen[n.toLowerCase()]) { seen[n.toLowerCase()] = 1; out.push(n); }
      });
      return out.sort(function (a, b) { return a.localeCompare(b, "es"); });
    }
    function confirmedOnly(list) { return (list || []).filter(function (g) { return g.rsvp === "confirmado"; }); }
    function byId(list, id) { return list.filter(function (x) { return x.id === id; })[0]; }
    function seatedAt(tid) { return guests.filter(function (g) { return g.table_id === tid; }); }
    function guestAt(tid, i) { return guests.filter(function (g) { return g.table_id === tid && g.seat === i; })[0]; }
    function tableName(t) { return t.name || KINDS[t.kind].label; }
    // Flores colocadas en la mesa: { f: flor de la galería, x, y, w, r, aspect } (las que ya no están en la galería no cuentan).
    function flowersOf(t) {
      return (Array.isArray(t.flowers) ? t.flowers : []).map(function (p) {
        var f = p && byId(flowerCat, p.id);
        return f ? { f: f, x: Number(p.x) || 0, y: Number(p.y) || 0, w: Math.max(FLOWER.min, Number(p.w) || FLOWER.center),
          r: ((Math.round(Number(p.r) || 0) % 360) + 360) % 360, aspect: Number(f.aspect) || 1 } : null;
      }).filter(Boolean);
    }
    // Las mismas sin repetir, con cuántas hay de cada una: [{ f, n }].
    function flowerKinds(t) {
      var out = [];
      flowersOf(t).forEach(function (o) {
        var k = out.filter(function (x) { return x.f === o.f; })[0];
        if (k) k.n++; else out.push({ f: o.f, n: 1 });
      });
      return out;
    }
    function flowerText(t) {
      return flowerKinds(t).map(function (k) { return k.f.name + (k.n > 1 ? " × " + k.n : ""); }).join(", ");
    }
    // Foto recortada de una flor o una silla del catálogo.
    function flowerImg(f) { return el("img", { src: f.image_url, alt: "", loading: "lazy", draggable: "false" }); }
    // Silla de la boda (null: la de siempre) y la de una mesa: la suya o, si no tiene, la de la boda.
    function weddingChair() { return (wedding.chair_id && byId(chairCat, wedding.chair_id)) || null; }
    function ownChair(t) { return (t.chair_id && byId(chairCat, t.chair_id)) || null; }
    function chairOf(t) { return isTable(t) ? ownChair(t) || weddingChair() : null; }
    // Cuántas sillas hacen falta de cada una: [{ c: silla o null (sin elegir), n }].
    function chairTotals() {
      var out = [];
      tables.filter(isTable).forEach(function (t) {
        var c = chairOf(t), k = out.filter(function (x) { return x.c === c; })[0];
        if (k) k.n += t.seats; else out.push({ c: c, n: t.seats });
      });
      return out.sort(function (a, b) { return !a.c ? 1 : !b.c ? -1 : b.n - a.n; });
    }
    function chairTotalsText() {
      var list = chairTotals();
      if (!list.some(function (x) { return x.c; })) return "";
      return list.map(function (x) { return (x.c ? x.c.name : "sin elegir") + " × " + x.n; }).join(", ");
    }
    // Muestra de la silla vista desde arriba, como en el plano.
    function chairSwatch(c) {
      var st = c && chairStyle(c);
      var n = el("span", { className: "chair-swatch pseat" + (st ? " pseat--" + st.model : ""), "aria-hidden": "true" }, [el("span", { className: "pseat__chair" })]);
      if (st) n.style.setProperty("--chair", st.color);
      return n;
    }
    function fail(err) { toast(auth.friendly(err), true); load(); }
    function guestsChanged() { if (opts.onGuestChange) opts.onGuestChange(); } // p. ej. refrescar la pestaña «Invitados»

    // ---------- Selección de mesas y elementos (una o varias) ----------
    function selIds() { return multi.length ? multi.slice() : selTable ? [selTable] : []; }
    function selList() { return selIds().map(function (id) { return byId(tables, id); }).filter(Boolean); }
    function isSel(id) { return selTable === id || multi.indexOf(id) !== -1; }
    function setSel(ids) {
      var seen = {};
      ids = ids.filter(function (id) { return id && !seen[id] && (seen[id] = 1) && byId(tables, id); });
      multi = ids.length > 1 ? ids : [];
      selTable = ids.length === 1 ? ids[0] : null;
    }
    function toggleSel(id) {
      var ids = selIds(), k = ids.indexOf(id);
      if (k === -1) ids.push(id); else ids.splice(k, 1);
      setSel(ids);
    }

    // ---------- Estructura ----------
    var stats = el("p", { className: "plan__stats" });
    var printBtn = el("button", { type: "button", className: "btn btn--sm btn--ghost", text: "Imprimir plano" });
    var view3dBtn = el("button", {
      type: "button", className: "btn btn--sm btn--ghost plan__3d-btn", text: "Ver en 3D",
      title: "Ver el salón en 3D, tal como está colocado en el plano"
    });
    var gridBtn = ro ? null : el("button", {
      type: "button", className: "btn btn--sm btn--ghost plan__grid-btn", "aria-pressed": String(grid),
      title: "Mostrar una retícula y encajar los elementos en ella", text: "Retícula"
    });
    var selectBtn = ro ? null : el("button", {
      type: "button", className: "btn btn--sm btn--ghost plan__select-btn", "aria-pressed": "false",
      title: "Tocar las mesas para seleccionar varias y moverlas juntas (con ratón: Mayús + clic, o un recuadro sobre el suelo)",
      text: "Seleccionar varias"
    });
    // Medidas del salón: el superadmin las cambia; el resto solo las ve.
    var roomBtn = el(admin ? "button" : "span", admin
      ? { type: "button", className: "btn btn--sm btn--ghost plan__room-btn", title: "Cambiar las medidas del salón" }
      : { className: "plan__room-size" });
    // Silla de la boda: el superadmin la elige; el resto solo la ve.
    var chairBtn = el(admin ? "button" : "span", admin
      ? { type: "button", className: "btn btn--sm btn--ghost plan__chair-btn", title: "Elegir la silla de esta boda" }
      : { className: "plan__room-size plan__chair-btn" });
    var toolbar = el("div", { className: "plan__toolbar" }, [stats, el("div", { className: "plan__tools" }, [chairBtn, roomBtn, selectBtn, gridBtn, view3dBtn, printBtn])]);

    var stage = el("div", { className: "plan__stage", tabindex: "-1" });
    var marqueeEl = el("div", { className: "plan__marquee", "aria-hidden": "true" });
    var gridLayer = el("div", { className: "plan__grid", "aria-hidden": "true" });
    var guideLayer = el("div", { className: "plan__guides", "aria-hidden": "true" });
    var rulerLayer = el("div", { className: "plan__rulers", "aria-hidden": "true" });
    var floor = el("div", { className: "plan__floor", "aria-label": "Plano del salón" }, [stage]);
    var inspector = el("div", { className: "plan__inspector" });
    var hint = el("p", { className: "plan__hint", role: "status" });
    var room = el("div", { className: "plan__room" }, [floor, hint, inspector]);

    // Bandeja inferior
    var tabGuests = el("button", { type: "button", className: "plan__tab", role: "tab", "data-tab": "invitados", text: "Invitados" });
    var tabElems = el("button", { type: "button", className: "plan__tab", role: "tab", "data-tab": "elementos", text: "Elementos" });
    var search = el("input", { type: "search", placeholder: "Buscar", "aria-label": "Buscar invitado o grupo" });
    var filterSel = el("select", { "aria-label": "Mostrar" }, [
      el("option", { value: "pending", text: "Sin mesa" }), el("option", { value: "all", text: "Todos" })
    ]);
    var trayHead = el("div", { className: "plan__tray-head" }, [
      el("div", { className: "plan__tabs", role: "tablist", "aria-label": "Bandeja" }, [tabGuests, tabElems]),
      el("label", { className: "plan__search" }, [search]),
      filterSel
    ]);
    var list = el("div", { className: "plan__groups", "aria-label": "Invitados" });

    var groupList = el("datalist", { id: "plan-groups-" + Math.random().toString(36).slice(2, 8) });
    var addName = el("input", { type: "text", maxlength: 120, placeholder: "Nombre y apellido", "aria-label": "Nombre del invitado" });
    var addGroup = el("input", { type: "text", maxlength: 60, placeholder: "Grupo / familia (opcional)", "aria-label": "Grupo o familia", list: groupList.id });
    var addSide = el("select", { "aria-label": "Lado" });
    var addMenu = el("select", { "aria-label": "Menú" }, Object.keys(MENUS).map(function (k) { return el("option", { value: k, text: MENUS[k][0] }); }));
    var addForm = el("form", { className: "plan__add", novalidate: true }, [
      addName, addGroup, addSide, addMenu,
      el("button", { type: "submit", className: "btn btn--sm", text: "Añadir" })
    ]);
    var bulkText = el("textarea", { rows: 4, placeholder: "Un invitado por línea", "aria-label": "Lista de invitados" });
    var bulkGroup = el("input", { type: "text", maxlength: 60, placeholder: "Grupo / familia (opcional)", "aria-label": "Grupo de la lista", list: groupList.id });
    var bulkSide = el("select", { "aria-label": "Lado de la lista" });
    var bulk = el("details", { className: "plan__bulk" }, [
      el("summary", { text: "Añadir una lista de golpe" }),
      el("form", { novalidate: true }, [bulkText, el("div", { className: "plan__bulk-row" }, [bulkGroup, bulkSide,
        el("button", { type: "submit", className: "btn btn--sm btn--ghost", text: "Añadir todos" })])])
    ]);
    var paneGuests = el("div", { className: "plan__pane", role: "tabpanel" }, [list, addForm, bulk, groupList]);

    var paneElems = el("div", { className: "plan__pane plan__elements", role: "tabpanel" }, Object.keys(KINDS).map(function (k) {
      return el("button", { type: "button", className: "plan__tile", "data-add": k }, [
        el("span", { className: "plan__tile-pic plan__tile-pic--" + k, "aria-hidden": "true" }),
        el("span", { text: KINDS[k].label })
      ]);
    }));

    var tray = el("div", { className: "plan__tray" }, [trayHead, paneGuests, paneElems]);
    var legend = el("p", { className: "plan__legend" }, [
      ro ? "Toca una mesa o a un invitado para ver los detalles y la distancia a las mesas de alrededor. Letras junto a la silla: "
        : "Arrastra las mesas para colocarlas y a los invitados hasta su silla (en móvil: toca al invitado y después la mesa). " +
          "Doble clic en una mesa (o «Editar mesa y sillas» en su ficha) para cambiarla, mover sus sillas y cambiar a los invitados de silla. " +
          "Para mover varias a la vez: Mayús + clic en cada una, o arrastra un recuadro sobre el suelo (en móvil: botón «Seleccionar varias»), y arrastra cualquiera de ellas. " +
          "Con una o varias seleccionadas, el botón redondo de encima las gira (clic: 90°; arrastrándolo: de 15 en 15°). " +
          "Al mover, las guías rosas alinean con los demás elementos (mantén Alt para moverlo libre) y se ve la distancia en metros a los vecinos, contando las sillas; con la mesa seleccionada, las flechas la mueven de 1 en 1 (Mayús: de 10 en 10). " +
          (admin ? "Tira de las esquinas o lados de un elemento seleccionado para cambiar su tamaño (Mayús: mantener la proporción); con el botón «Salón» de arriba cambias las medidas del salón. " : "") +
          "Letras junto a la silla: ",
      el("b", { text: "V" }), " vegetariano · ", el("b", { text: "VG" }), " vegano · ", el("b", { text: "SG" }), " sin gluten · ",
      el("b", { text: "N" }), " infantil · ", el("b", { text: "!" }), " alergias."
    ]);
    var toastBox = el("div", { className: "plan__toast", role: "status" });
    var printList = el("div", { className: "plan__print" });

    var root = el("div", { className: "plan" + (ro ? " plan--readonly" : "") }, [toolbar, room, ro ? null : tray, legend, toastBox, printList]);
    container.textContent = "";
    container.appendChild(root);

    function fillSideSelects() {
      var s = sides();
      [addSide, bulkSide].forEach(function (sel) {
        var v = sel.value || "comun";
        sel.textContent = "";
        Object.keys(s).forEach(function (k) { sel.appendChild(el("option", { value: k, text: s[k] })); });
        sel.value = v;
      });
    }
    function showGroupInputs() {
      addGroup.hidden = !hasGroup;
      bulkGroup.hidden = !hasGroup;
    }

    // ---------- Medidas y escala del salón ----------
    // Reglas en los bordes de arriba y de la izquierda: una marca por metro y el número cada 5 m.
    function applyRoom() {
      useRoom();
      floor.style.aspectRatio = roomW + " / " + roomH;
      stage.style.width = roomW + "px";
      stage.style.height = roomH + "px";
      var txt = metersShort(roomW) + " × " + metersShort(roomH) + " m";
      roomBtn.textContent = "Salón " + txt;
      roomBtn.hidden = admin && !hasRoom;
      floor.setAttribute("aria-label", "Plano del salón, " + txt.replace("×", "por"));
      rulerLayer.textContent = "";
      var step = 500 / CM; // 5 m
      [["x", roomW], ["y", roomH]].forEach(function (a) {
        var bar = el("div", { className: "plan__ruler plan__ruler--" + a[0] });
        for (var u = step; u < a[1] - step / 4; u += step) {
          var n = el("span", { text: metersShort(u) + " m" });
          n.style[a[0] === "x" ? "left" : "top"] = u + "px";
          bar.appendChild(n);
        }
        rulerLayer.appendChild(bar);
      });
    }
    function rescale() {
      var w = floor.clientWidth;
      if (!w) return;
      stage.style.transform = "scale(" + w / STAGE_W + ")";
      stage.style.setProperty("--inv", String(STAGE_W / w)); // tiradores y guías del mismo grosor a cualquier escala
    }
    function inv() { return floor.clientWidth ? STAGE_W / floor.clientWidth : 1; }

    // Posición a la que salta un elemento al moverlo: retícula, o bordes / centros / separaciones de los demás.
    function others(t) {
      return tables.filter(function (o) { return o !== t && !(moving && moving.indexOf(o) !== -1); })
        .map(function (o) { return boxOf(o, o.x, o.y); });
    }
    function snapPos(t, x, y, free) {
      if (free) return { x: x, y: y };
      if (grid) return { x: Math.round(x / GRID) * GRID, y: Math.round(y / GRID) * GRID };
      var mv = boxOf(t, x, y), boxes = others(t), th = SNAP_PX * inv();
      return { x: x + axisDelta(mv, boxes, AX.x, th), y: y + axisDelta(mv, boxes, AX.y, th) };
    }
    // Un borde que se mueve al redimensionar: encaja con bordes / centros de los demás o con la retícula.
    function snapEdge(v, ax, t, free) {
      if (free) return v;
      if (grid) return Math.round(v / GRID) * GRID;
      var K = AX[ax], th = SNAP_PX * inv(), best = null;
      var targets = [K.mid];
      others(t).forEach(function (o) { targets.push(o[K.lo], o[K.c], o[K.hi]); });
      targets.forEach(function (tg) { if (Math.abs(tg - v) <= th && (best === null || Math.abs(tg - v) < Math.abs(best - v))) best = tg; });
      return best === null ? v : best;
    }
    // Guías de alineación (al mover) y distancias a los vecinos. Sin mover: solo distancias.
    function drawGuides(t, measuresOnly) {
      guideLayer.textContent = "";
      if (!t) return;
      var mv = boxOf(t, t.x, t.y), boxes = others(t);
      (measuresOnly ? [] : guideLines(mv, boxes)).concat(measureLines(mv, boxes)).forEach(function (ln) {
        var n = el("div", {
          className: "plan__guide " + (ln.v ? "is-v" : "is-h") + (ln.gap ? " is-gap" : "") + (ln.center ? " is-center" : "") +
            (ln.measure ? " is-measure" : "") + (ln.tight ? " is-tight" : "")
        }, ln.label ? [el("span", { className: "plan__measure", text: ln.label })] : null);
        n.style[ln.v ? "left" : "top"] = ln.pos + "px";
        n.style[ln.v ? "top" : "left"] = ln.from + "px";
        n.style[ln.v ? "height" : "width"] = Math.max(0, ln.to - ln.from) + "px";
        guideLayer.appendChild(n);
      });
    }
    // En reposo: las distancias del elemento seleccionado.
    function restGuides() { drawGuides(selTable && byId(tables, selTable), true); }
    if (window.ResizeObserver) new ResizeObserver(rescale).observe(floor);
    else window.addEventListener("resize", rescale);

    var toastTimer;
    function toast(msg, bad) {
      toastBox.textContent = msg;
      toastBox.className = "plan__toast is-visible" + (bad ? " is-bad" : "");
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function () { toastBox.className = "plan__toast"; }, 2600);
    }

    // ---------- Pintado ----------
    function avatar(g) {
      var m = MENUS[g.menu] || MENUS.normal, gr = groupOf(g);
      var b = el("button", {
        type: "button",
        className: "gav" + (selGuest === g.id ? " is-selected" : "") + (g.table_id ? " is-seated" : "") + (g.rsvp === "rechazado" ? " is-declined" : ""),
        draggable: "true", "data-guest": g.id,
        title: g.name + (m[1] ? " · " + m[0] : "") + (g.table_id ? " · sentado" : "") + (g.rsvp === "rechazado" ? " · no viene" : "")
      }, [
        el("span", { className: "gav__circle" }, [initials(g.name), m[1] ? el("span", { className: "gav__menu", text: m[1] }) : null]),
        el("span", { className: "gav__name", text: firstName(g.name) })
      ]);
      b.style.setProperty("--c", gr.color);
      return b;
    }

    function renderList() {
      var q = query.toLowerCase();
      var shown = guests.filter(function (g) {
        if (filter === "pending" && (g.table_id || g.rsvp === "rechazado")) return false;
        return !q || g.name.toLowerCase().indexOf(q) !== -1 || (g.group_name || "").toLowerCase().indexOf(q) !== -1;
      });
      var groups = {}, order = [];
      shown.forEach(function (g) {
        var gr = groupOf(g);
        if (!groups[gr.key]) { groups[gr.key] = { info: gr, items: [] }; order.push(gr.key); }
        groups[gr.key].items.push(g);
      });
      var sideOrder = ["s:p1", "s:p2", "s:comun"];
      order.sort(function (a, b) {
        var A = groups[a].info, B = groups[b].info;
        if (A.named !== B.named) return A.named ? -1 : 1;
        if (A.named) return A.label.localeCompare(B.label, "es");
        return sideOrder.indexOf(a) - sideOrder.indexOf(b);
      });

      list.textContent = "";
      order.forEach(function (k) {
        var gr = groups[k];
        var card = el("div", { className: "gcard" }, [
          el("p", { className: "gcard__title" }, [
            el("span", { className: "gcard__icon", "aria-hidden": "true" }),
            el("span", { className: "gcard__label", text: gr.info.label }),
            el("span", { className: "gcard__count", text: " · " + gr.items.length })
          ]),
          el("div", { className: "gcard__people" }, gr.items.map(avatar))
        ]);
        card.style.setProperty("--c", gr.info.color);
        list.appendChild(card);
      });
      if (!shown.length) {
        list.appendChild(el("p", { className: "plan__empty", text: !guests.length
          ? "Aún no hay invitados confirmados. " + (admin ? "Confírmalos en la pestaña «Invitados» o añádelos aquí debajo." : "Añádelos aquí debajo.")
          : filter === "pending" && !q ? "¡Todos tienen mesa! 🥂" : "Nadie coincide." }));
      }

      groupList.textContent = "";
      groupNames().forEach(function (n) { groupList.appendChild(el("option", { value: n })); });
    }

    // Sillas (debajo del mantel) con el invitado sentado encima, mantel, platos y número.
    // who(i): invitado de la silla i. picked(g, i): silla resaltada. editor: en la ventana de la mesa.
    function drawTable(node, t, who, picked, editor) {
      // Con foto, cada silla es su foto recortada (de frente, las patas hacia la mesa), como las flores
      // sobre el mantel; sin foto, el dibujo de su modelo y color.
      var s = size(t), i, p, ch = chairOf(t), st = ch && chairStyle(ch), photo = !!(ch && ch.image_url);
      for (i = 0; i < t.seats; i++) {
        p = seatPos(t, i);
        var g = who(i), gr = g && groupOf(g), m = g && (MENUS[g.menu] || MENUS.normal);
        var seat = el("div", {
          className: "pseat" + (st ? " pseat--" + st.model : "") + (photo ? " pseat--photo" : "") + (g ? " is-taken" + (g.menu !== "normal" ? " has-menu" : "") : "") + (picked(g, i) ? " is-selected" : ""),
          "data-seat": i,
          title: (editor ? "Silla " + (i + 1) + (g ? ": " : " libre") : "") + (g ? g.name + (m[1] ? " · " + m[0] : "") : editor ? "" : "Silla " + (i + 1) + " libre")
        }, [
          el("span", { className: "pseat__chair", "aria-hidden": "true" }, photo ? [flowerImg(ch)] : []),
          g ? el("span", { className: "pseat__av" }, [initials(g.name), m[1] ? el("span", { className: "pseat__menu", text: m[1] }) : null]) : null
        ]);
        if (g) { seat.setAttribute("data-guest", g.id); seat.draggable = !ro && !editor; seat.style.setProperty("--c", gr.color); }
        if (st) seat.style.setProperty("--chair", st.color);
        seat.style.left = s.w / 2 + p.x + "px";
        seat.style.top = s.h / 2 + p.y + "px";
        seat.style.setProperty("--r", p.rot + "deg");
        node.appendChild(seat);
      }
      node.appendChild(el("div", { className: "ptable__cloth", "aria-hidden": "true" }));
      for (i = 0; i < t.seats; i++) {
        p = platePos(t, i);
        var plate = el("span", { className: "pplate" + (who(i) ? " is-set" : ""), "aria-hidden": "true" });
        plate.style.left = s.w / 2 + p.x + "px";
        plate.style.top = s.h / 2 + p.y + "px";
        plate.style.setProperty("--r", seatPos(t, i).rot + "deg"); // cubiertos y copa, de cara a su silla
        node.appendChild(plate);
      }
      // Flores: cada arreglo, recortado, en su sitio sobre el mantel. Si alguno tapa el centro,
      // el número de la mesa se hace pequeño y se aparta (has-mid-flower).
      var mid = false;
      flowersOf(t).forEach(function (o, k) {
        var fn = el("span", { className: "pflower" + (editor && ed && ed.fsel === k ? " is-selected" : ""), "data-pflower": k, title: editor ? o.f.name : null }, [flowerImg(o.f)]);
        var half = flowerHalf(o);
        fn.style.width = o.w + "px";
        fn.style.height = o.w / o.aspect + "px";
        fn.style.left = s.w / 2 + o.x * s.w + "px";
        fn.style.top = s.h / 2 + o.y * s.h + "px";
        if (o.r) fn.style.transform = "translate(-50%, -50%) rotate(" + o.r + "deg)";
        if (Math.abs(o.x * s.w) < half.x + 12 && Math.abs(o.y * s.h) < half.y + 12) mid = true;
        node.appendChild(fn);
      });
      node.classList.toggle("has-mid-flower", mid);
      var b = badgeText(t);
      node.appendChild(el("div", { className: "ptable__badge" + (b.num ? "" : " ptable__badge--name") }, [el("span", { text: b.text })]));
    }

    function tableNode(t) {
      var s = size(t), seated = seatedAt(t.id), full = isTable(t) && seated.length >= t.seats;
      var node = el("div", {
        className: "ptable ptable--" + t.kind + (isSel(t.id) ? " is-selected" : "") + (selGuest && !ro && isTable(t) ? " is-target" : "") +
          (full ? " is-full" : ""),
        "data-table": t.id, tabindex: "0", role: "button",
        "aria-label": tableName(t) + (isTable(t) ? ", " + seated.length + " de " + t.seats + " plazas" : "") +
          (flowerText(t) ? ", flores: " + flowerText(t) : "")
      });
      node.style.left = t.x - s.w / 2 + "px";
      node.style.top = t.y - s.h / 2 + "px";
      node.style.width = s.w + "px";
      node.style.height = s.h + "px";
      // Giro: el nodo entero gira; etiqueta, número e iniciales se quedan derechos (--rot, --lift en el CSS).
      var rot = rotOf(t);
      if (rot) node.style.transform = "rotate(" + rot + "deg)";
      node.style.setProperty("--rot", rot + "deg");
      // Seleccionada: la etiqueta sube un poco para dejar sitio al tirador de girar, pegado a las sillas.
      var room4rot = !ro && selTable === t.id && !selGuest && canRotate() ? 28 * inv() + 6 : 0;
      node.style.setProperty("--lift", t.y - boxOf(t, t.x, t.y).t + 34 + room4rot + "px");

      if (isTable(t)) {
        drawTable(node, t, function (i) { return guestAt(t.id, i); }, function (g) { return !!g && selGuest === g.id; });
        node.appendChild(el("div", { className: "ptable__label" }, [
          el("strong", { text: tableName(t) }), el("span", { text: seated.length + "/" + t.seats })
        ]));
      } else {
        node.appendChild(el("div", { className: "ptable__top" }, [el("strong", { text: tableName(t) })]));
      }
      // Marco con tiradores para cambiar el tamaño (solo superadmin, elemento seleccionado).
      // (Girado no: los tiradores trabajan con los lados rectos; las medidas se cambian en su ventana.)
      if (admin && selTable === t.id && !rot) {
        node.appendChild(el("span", { className: "ptable__frame", "aria-hidden": "true" }));
        (t.kind === "redonda" ? ["nw", "ne", "sw", "se"] : ["nw", "n", "ne", "e", "se", "s", "sw", "w"]).forEach(function (d) {
          node.appendChild(el("span", { className: "ptable__handle ptable__handle--" + d, "data-handle": d, "aria-hidden": "true" }));
        });
      }
      return node;
    }
    function redrawNode(t, node) {
      var fresh = tableNode(t);
      if (node.classList.contains("is-dragging")) fresh.classList.add("is-dragging");
      node.replaceWith(fresh);
      return fresh;
    }

    // ---------- Girar ----------
    // Tirador redondo encima de la selección (como al girar una imagen): un clic gira 90°;
    // arrastrándolo, una sola mesa gira de 15 en 15° (Alt: de grado en grado).
    var rotEl = el("button", { type: "button", className: "plan__rotate", "data-rotate": "1", title: "Girar: clic = 90°, o arrástralo", "aria-label": "Girar 90 grados" });
    // Con el teclado (Intro / espacio sobre el tirador); con el puntero ya lo hace el arrastre.
    rotEl.addEventListener("click", function (e) { if (e.detail === 0) { rotateSel(90); rotEl.focus(); } });
    function canRotate() { return !ro && (!tables.length || "rot" in tables[0]); } // la columna existe (migración aplicada)
    // La ficha flotante se aparta: va al lado contrario de lo seleccionado para no taparlo
    // (también mientras se arrastra). Con un margen en el centro para que no baile de lado a lado.
    var cardLeft = false;
    function dodgeCard() {
      var list = selList(), g = selGuest && byId(guests, selGuest);
      if (g && g.table_id && byId(tables, g.table_id)) list = [byId(tables, g.table_id)];
      if (list.length) {
        var bs = list.map(function (o) { return boxOf(o, o.x, o.y); });
        var cx = (Math.min.apply(null, bs.map(function (b) { return b.fl; })) + Math.max.apply(null, bs.map(function (b) { return b.fr; }))) / 2;
        if (cx > STAGE_W * .56) cardLeft = true;
        else if (cx < STAGE_W * .44) cardLeft = false;
      }
      room.classList.toggle("card-left", cardLeft);
    }
    function placeRotate() {
      dodgeCard();
      var list = selGuest || !canRotate() ? [] : selList();
      if (!list.length) return rotEl.remove();
      var x, y, pad = 10;
      var inside = function (px, py) { return px >= pad && px <= STAGE_W - pad && py >= pad && py <= STAGE_H - pad; };
      if (list.length === 1) {
        // Justo encima de la mesa (según su giro), pegado a las sillas; si no cabe, por debajo.
        var t = list[0], s = size(t), a = rotOf(t) * Math.PI / 180, ux = Math.sin(a), uy = -Math.cos(a);
        var chairs = isTable(t) ? CHAIR : 0, gap = 5 + 14 * inv(), far = s.h / 2 + chairs + gap, near = far;
        x = t.x + ux * far; y = t.y + uy * far;
        if (!inside(x, y)) { x = t.x - ux * near; y = t.y - uy * near; }
      } else {
        var bs = list.map(function (o) { return boxOf(o, o.x, o.y); });
        var top = Math.min.apply(null, bs.map(function (b) { return b.ft; })), bot = Math.max.apply(null, bs.map(function (b) { return b.fb; }));
        x = (Math.min.apply(null, bs.map(function (b) { return b.fl; })) + Math.max.apply(null, bs.map(function (b) { return b.fr; }))) / 2;
        y = top - (5 + 14 * inv());
        if (!inside(x, y)) y = bot + 5 + 14 * inv();
      }
      rotEl.style.left = lim(x, pad, STAGE_W - pad) + "px";
      rotEl.style.top = lim(y, pad, STAGE_H - pad) + "px";
      if (!drag || !drag.rotate) { rotEl.textContent = ""; rotEl.classList.remove("is-turning"); }
      if (rotEl.parentNode !== stage) stage.appendChild(rotEl);
    }
    // Girar la selección deg grados: una mesa, sobre su centro; varias, todas juntas alrededor del centro del grupo.
    function rotateSel(deg) {
      var list = selList();
      if (!list.length || !canRotate()) return;
      useRoom();
      var bs = list.map(function (t) { return boxOf(t, t.x, t.y); });
      var cx = (Math.min.apply(null, bs.map(function (b) { return b.l; })) + Math.max.apply(null, bs.map(function (b) { return b.r; }))) / 2;
      var cy = (Math.min.apply(null, bs.map(function (b) { return b.t; })) + Math.max.apply(null, bs.map(function (b) { return b.b; }))) / 2;
      var a = deg * Math.PI / 180, co = Math.cos(a), si = Math.sin(a);
      var patches = list.map(function (t) {
        var dx = t.x - cx, dy = t.y - cy;
        t.rot = rotOf({ rot: rotOf(t) + deg });
        var c = clamp(t, cx + dx * co - dy * si, cy + dx * si + dy * co);
        t.x = c.x; t.y = c.y;
        return { id: t.id, patch: { rot: t.rot, x: t.x, y: t.y } };
      });
      render();
      Promise.all(patches.map(function (o) { return sb.from("wedding_tables").update(o.patch).eq("id", o.id); })).then(function (rs) {
        var bad = rs.filter(function (r) { return r.error; })[0];
        if (bad) fail(bad.error);
      });
    }

    function renderFloor() {
      stage.textContent = "";
      applyRoom();
      if (grid) stage.appendChild(gridLayer);
      stage.appendChild(rulerLayer);
      tables.forEach(function (t) { stage.appendChild(tableNode(t)); });
      stage.appendChild(guideLayer);
      restGuides();
      placeRotate();
      if (!tables.length) {
        stage.appendChild(el("p", { className: "plan__floor-empty" }, [
          el("span", { text: "El salón está vacío" }),
          el("small", { text: "Añade mesas desde la pestaña «Elementos» de abajo." })
        ]));
      }
      floor.classList.toggle("is-picking", !!selGuest && !ro);
      floor.classList.toggle("is-selecting", selecting);
      rescale();
    }

    function renderStats() {
      var coming = guests; // ya son solo los confirmados
      var seated = coming.filter(function (g) { return g.table_id; }).length;
      var tablesOnly = tables.filter(isTable);
      var places = tablesOnly.reduce(function (s, t) { return s + t.seats; }, 0);
      var special = coming.filter(function (g) { return g.menu !== "normal"; }).length;
      stats.textContent = "";
      [
        [coming.length, coming.length === 1 ? "invitado confirmado" : "invitados confirmados"],
        [seated, "sentados"],
        [coming.length - seated, "sin mesa"],
        [tablesOnly.length, tablesOnly.length === 1 ? "mesa" : "mesas"],
        [Math.max(0, places - seated), "plazas libres"],
        [special, "menús especiales"]
      ].forEach(function (s) { stats.appendChild(el("span", null, [el("strong", { text: String(s[0]) }), " " + s[1]])); });

      var g = !ro && selGuest && byId(guests, selGuest);
      hint.textContent = g ? "Toca una mesa o una silla libre para sentar a " + g.name + "."
        : selecting ? "Toca las mesas para añadirlas o quitarlas de la selección, o arrastra un recuadro sobre el suelo." : "";
      hint.classList.toggle("is-visible", !!hint.textContent);
    }

    function renderTabs() {
      [tabGuests, tabElems].forEach(function (b) {
        var on = b.getAttribute("data-tab") === tab;
        b.setAttribute("aria-selected", on ? "true" : "false");
        b.classList.toggle("is-active", on);
      });
      paneGuests.hidden = tab !== "invitados";
      paneElems.hidden = tab !== "elementos";
      search.parentNode.hidden = tab !== "invitados";
      filterSel.hidden = tab !== "invitados";
    }

    function renderPrint() {
      printList.textContent = "";
      printList.appendChild(el("h3", { text: "Mesas · " + ui.coupleName(wedding) }));
      var totals = chairTotalsText();
      if (totals) printList.appendChild(el("p", { className: "plan__print-chairs", text: "Sillas: " + totals }));
      tables.filter(isTable).forEach(function (t) {
        var seated = seatedAt(t.id).sort(function (a, b) { return a.seat - b.seat; });
        var fl = flowerText(t), own = ownChair(t);
        printList.appendChild(el("div", { className: "plan__print-table" }, [
          el("h4", { text: tableName(t) + " (" + seated.length + "/" + t.seats + ")" }),
          own && own !== weddingChair() ? el("p", { className: "plan__print-flowers", text: "Sillas: " + own.name }) : null,
          fl ? el("p", { className: "plan__print-flowers", text: "Flores: " + fl }) : null,
          el("ol", null, seated.map(function (g) {
            return el("li", { text: g.name + (g.menu !== "normal" ? " — " + MENUS[g.menu][0] : "") + (g.notes ? " (" + g.notes + ")" : "") });
          }))
        ]));
      });
    }

    function field(label, input) { return el("label", { className: "plan__field" }, [el("span", { text: label }), input]); }
    function select(options, value) {
      var s = el("select", null, Object.keys(options).map(function (k) {
        return el("option", { value: k, text: Array.isArray(options[k]) ? options[k][0] : options[k] });
      }));
      s.value = value;
      return s;
    }
    function cardHead(title, sub, color) {
      var dot = color ? el("span", { className: "plan__card-dot", "aria-hidden": "true" }) : null;
      if (dot) dot.style.background = color;
      return [
        el("div", { className: "plan__card-head" }, [
          el("h3", null, [dot, title]),
          el("button", { type: "button", className: "plan__close", "data-close": "1", "aria-label": "Cerrar", text: "×" })
        ]),
        el("p", { className: "plan__card-sub", text: sub })
      ];
    }

    function seatedList(t, editable) {
      var seated = seatedAt(t.id).sort(function (a, b) { return a.seat - b.seat; });
      if (!seated.length) return isTable(t) ? el("p", { className: "plan__card-sub", text: editable ? "Mesa vacía: arrastra invitados hasta ella." : "Mesa vacía." }) : null;
      return el("ol", { className: "plan__seated" }, seated.map(function (x) {
        var dot = el("span", { className: "plan__card-dot", "aria-hidden": "true" });
        dot.style.background = groupOf(x).color;
        return el("li", null, [
          dot,
          el("button", { type: "button", className: "plan__link", "data-pick": x.id, text: x.name }),
          x.menu !== "normal" ? el("small", { text: MENUS[x.menu][0] }) : null,
          editable ? el("button", { type: "button", className: "plan__close", "data-unseat": x.id, "aria-label": "Quitar a " + x.name, text: "×" }) : null
        ]);
      }));
    }

    // Flores de la mesa en su ficha: miniatura y nombre.
    function flowerChips(t) {
      var list = isTable(t) ? flowerKinds(t) : [];
      if (!list.length) return null;
      return el("div", { className: "plan__card-flowers" }, [
        el("p", { className: "plan__dlg-label", text: "Flores" }),
        el("ul", { className: "plan__chips" }, list.map(function (k) {
          return el("li", { className: "plan__chip", title: k.f.notes || null }, [flowerImg(k.f), el("span", { text: k.f.name + (k.n > 1 ? " × " + k.n : "") })]);
        }))
      ]);
    }

    // Silla de la mesa en su ficha: foto, nombre y si es solo de esta mesa.
    function chairChip(t) {
      var c = chairOf(t);
      if (!c) return null;
      return el("div", { className: "plan__card-flowers" }, [
        el("p", { className: "plan__dlg-label", text: "Sillas" }),
        el("ul", { className: "plan__chips" }, [
          el("li", { className: "plan__chip", title: c.notes || null }, [flowerImg(c), el("span", { text: c.name + (ownChair(t) && wedding.chair_id !== c.id ? " · solo esta mesa" : "") })])
        ])
      ]);
    }

    // Ficha de solo lectura (enlace compartido).
    function renderReadOnlyCard(t, g) {
      var info = function (label, value) {
        return value ? el("p", { className: "plan__card-info" }, [el("span", { text: label }), el("strong", { text: value })]) : null;
      };
      if (g) {
        var at = g.table_id && byId(tables, g.table_id), gr = groupOf(g);
        inspector.appendChild(el("div", { className: "plan__card" }, cardHead(g.name,
          at ? "Sentado en " + tableName(at) + ", silla " + (g.seat + 1) : "Sin mesa todavía", gr.color).concat([
          info("Grupo", gr.label),
          g.menu !== "normal" ? info("Menú", MENUS[g.menu][0]) : null
        ])));
        return;
      }
      var n = seatedAt(t.id).length;
      inspector.appendChild(el("div", { className: "plan__card" }, cardHead(tableName(t),
        KINDS[t.kind].label + (isTable(t) ? " · " + n + " de " + t.seats + " plazas" : "")).concat([seatedList(t, false), chairChip(t), flowerChips(t)])));
    }

    function renderInspector() {
      inspector.textContent = "";
      var t = selTable && byId(tables, selTable);
      var g = selGuest && byId(guests, selGuest);
      var many = !ro && !g && multi.length ? selList() : null;
      room.classList.toggle("has-card", !!(t || g || many));
      if (ro) { if (t || g) renderReadOnlyCard(t, g); return; }
      if (many) return renderMultiCard(many);

      if (g) {
        var name = el("input", { type: "text", maxlength: 120, value: g.name });
        var group = hasGroup ? el("input", { type: "text", maxlength: 60, value: g.group_name || "", placeholder: "Familia, amigos de…", list: groupList.id }) : null;
        var sideSel = select(sides(), g.side), menu = select(MENUS, g.menu);
        var confirmed = el("input", { type: "checkbox", checked: true });
        var notes = el("input", { type: "text", maxlength: 300, value: g.notes, placeholder: "Alergias, silla de bebé, movilidad…" });
        var at = g.table_id && byId(tables, g.table_id);
        inspector.appendChild(el("form", { className: "plan__card", novalidate: true }, cardHead(g.name,
          at ? "Sentado en " + tableName(at) + ", silla " + (g.seat + 1) : "Sin mesa todavía", groupOf(g).color).concat([
          field("Nombre", name),
          group ? field("Grupo / familia", group) : null,
          el("div", { className: "plan__card-row" }, [field("Lado", sideSel),
            el("label", { className: "check plan__confirmed", title: "Al quitarlo sale de «Mesas» y de su silla" }, [confirmed, el("span", { text: "Confirmado" })])]),
          field("Menú", menu),
          field("Notas", notes),
          el("div", { className: "plan__card-actions" }, [
            el("button", { type: "submit", className: "btn btn--sm", text: "Guardar" }),
            at ? el("button", { type: "button", className: "btn btn--sm btn--ghost", "data-unseat": g.id, text: "Quitar de la mesa" }) : null,
            el("button", { type: "button", className: "btn btn--sm btn--danger", "data-delguest": g.id, text: "Eliminar" })
          ])
        ])));
        inspector.lastChild.addEventListener("submit", function (e) {
          e.preventDefault();
          if (!name.value.trim()) return name.focus();
          var patch = { name: name.value.trim(), side: sideSel.value, menu: menu.value, notes: notes.value.trim() };
          if (group) patch.group_name = group.value.trim();
          if (confirmed.checked) return update("wedding_guests", g, patch, "Invitado guardado.");
          // Deja de estar confirmado: sale del plan (y de su silla).
          patch.rsvp = "pendiente";
          patch.table_id = null;
          guests = guests.filter(function (x) { return x !== g; });
          selGuest = null;
          render();
          sb.from("wedding_guests").update(patch).eq("id", g.id).then(function (r) {
            if (r.error) return fail(r.error);
            toast(patch.name + " ya no está confirmado: sale de «Mesas».");
            guestsChanged();
          });
        });
        return;
      }

      if (t) {
        var n = seatedAt(t.id).length;
        inspector.appendChild(el("div", { className: "plan__card" }, cardHead(tableName(t),
          KINDS[t.kind].label + (isTable(t) ? " · " + n + " de " + t.seats + " plazas" + (customLayout(t) ? " · sillas colocadas a mano" : "") : "")).concat([
          seatedList(t, true),
          chairChip(t),
          flowerChips(t),
          el("div", { className: "plan__card-actions" }, [
            el("button", { type: "button", className: "btn btn--sm", "data-edit": t.id, text: isTable(t) ? "Editar mesa y sillas" : "Editar" }),
            canRotate() ? el("button", { type: "button", className: "btn btn--sm btn--ghost", "data-multi": "rotate", title: "Girar un cuarto de vuelta (tecla R)", text: "Girar 90°" }) : null,
            el("button", { type: "button", className: "btn btn--sm btn--ghost", "data-multi": "duplicate", title: "Añadir otra igual", text: "Duplicar" }),
            el("button", { type: "button", className: "btn btn--sm btn--danger", "data-deltable": t.id, text: "Eliminar" })
          ]),
          el("p", { className: "plan__card-sub", text: "También con doble clic sobre " + (isTable(t) ? "la mesa." : "el elemento.") })
        ])));
      }
    }

    // Ficha de una selección de varias mesas / elementos: alinear, repartir, duplicar y eliminar.
    function renderMultiCard(list) {
      var onlyTables = list.every(isTable);
      var seats = list.filter(isTable).reduce(function (n, t) { return n + t.seats; }, 0);
      var seated = list.reduce(function (n, t) { return n + seatedAt(t.id).length; }, 0);
      var btn = function (act, text, title, off) {
        return el("button", { type: "button", className: "btn btn--sm btn--ghost", "data-multi": act, title: title, disabled: off, text: text });
      };
      inspector.appendChild(el("div", { className: "plan__card plan__card--multi" }, cardHead(
        list.length + (onlyTables ? " mesas seleccionadas" : " elementos seleccionados"),
        seats ? seated + " de " + seats + " plazas ocupadas" : "Sin plazas").concat([
        el("p", { className: "plan__multi-names", text: list.map(tableName).join(" · ") }),
        el("p", { className: "plan__card-sub", text: "Arrastra cualquiera de ellas (o usa las flechas) para moverlas juntas. Mayús + clic añade o quita una." }),
        el("p", { className: "plan__dlg-label", text: "Alinear" }),
        el("div", { className: "plan__align" }, [
          btn("left", "Izquierda", "Alinear por el borde izquierdo"), btn("hcenter", "Centro", "Centrarlas en la misma vertical"),
          btn("right", "Derecha", "Alinear por el borde derecho"), btn("top", "Arriba", "Alinear por el borde de arriba"),
          btn("vcenter", "Medio", "Centrarlas en la misma horizontal"), btn("bottom", "Abajo", "Alinear por el borde de abajo")
        ]),
        el("p", { className: "plan__dlg-label", text: "Repartir con la misma separación" }),
        el("div", { className: "plan__align plan__align--two" }, [
          btn("hspread", "En horizontal", list.length < 3 ? "Hacen falta al menos 3" : "Misma distancia entre ellas, de izquierda a derecha (contando las sillas)", list.length < 3),
          btn("vspread", "En vertical", list.length < 3 ? "Hacen falta al menos 3" : "Misma distancia entre ellas, de arriba abajo (contando las sillas)", list.length < 3)
        ]),
        el("div", { className: "plan__card-actions" }, [
          canRotate() ? btn("rotate", "Girar 90°", "Girarlas juntas un cuarto de vuelta (tecla R)") : null,
          btn("duplicate", "Duplicar", "Añadir una copia de cada una"),
          el("button", { type: "button", className: "btn btn--sm btn--danger", "data-multi": "delete", text: "Eliminar las " + list.length })
        ])
      ])));
    }

    function renderChairBtn() {
      var c = weddingChair();
      chairBtn.textContent = "";
      if (c) chairBtn.appendChild(chairSwatch(c));
      chairBtn.appendChild(document.createTextNode(c ? c.name : "Sillas"));
      chairBtn.title = admin ? (c ? "Silla de la boda: " + c.name + ". Clic para cambiarla" : "Elegir la silla de esta boda") : "Silla de la boda";
      chairBtn.hidden = admin ? !hasChairs : !c;
    }

    function render() {
      renderChairBtn();
      renderStats();
      renderTabs();
      renderList();
      renderFloor();
      renderInspector();
      renderPrint();
    }

    // ---------- Datos ----------
    function load() {
      if (opts.data) {
        tables = opts.data.tables || [];
        guests = confirmedOnly(opts.data.guests);
        flowerCat = opts.data.flowers || [];
        chairCat = CHAIRS_READY ? opts.data.chairs || [] : [];
        hasGroup = true;
        render();
        return Promise.resolve();
      }
      return Promise.all([
        sb.from("wedding_tables").select("*").eq("wedding_id", wedding.id).order("created_at"),
        sb.from("wedding_guests").select("*").eq("wedding_id", wedding.id).order("created_at"),
        // ¿Está ya la columna de grupo? (si la migración aún no se ha aplicado, el plan funciona sin grupos)
        sb.from("wedding_guests").select("group_name").limit(1),
        // Medidas del salón (si la migración aún no se ha aplicado, el de siempre: 20 x 12,5 m)
        sb.from("weddings").select("plan_w, plan_h").eq("id", wedding.id).maybeSingle(),
        // Flores y sillas del catálogo (si la migración aún no se ha aplicado, las mesas van sin ellas)
        sb.from("catalog_items").select("id, category, name, notes, image_url, aspect, props").in("category", ["flor", "silla"]).order("name"),
        // Silla de la boda (desde admin la boda llega sin ella)
        sb.from("weddings").select("chair_id").eq("id", wedding.id).maybeSingle()
      ]).then(function (res) {
        if (res[0].error || res[1].error) return toast(auth.friendly(res[0].error || res[1].error), true);
        hasRoom = !res[3].error && !!res[3].data;
        if (hasRoom) {
          roomW = roomSize(res[3].data.plan_w, ROOM_W);
          roomH = roomSize(res[3].data.plan_h, ROOM_H);
        }
        tables = res[0].data;
        guests = confirmedOnly(res[1].data);
        hasGroup = !res[2].error;
        hasFlowers = !res[4].error;
        hasChairs = CHAIRS_READY && hasFlowers;
        var items = hasFlowers ? res[4].data : [];
        flowerCat = items.filter(function (x) { return x.category === "flor"; });
        chairCat = hasChairs ? items.filter(function (x) { return x.category === "silla"; }) : [];
        if (!res[5].error && res[5].data) wedding.chair_id = res[5].data.chair_id;
        showGroupInputs();
        if (selGuest && !byId(guests, selGuest)) selGuest = null;
        setSel(selIds()); // fuera las que ya no existen
        render();
      });
    }

    function update(table, row, patch, okMsg) {
      Object.assign(row, patch);
      render();
      return sb.from(table).update(patch).eq("id", row.id).then(function (r) {
        if (r.error) return fail(r.error);
        if (table === "wedding_guests") guestsChanged();
        if (okMsg) toast(okMsg);
      });
    }

    function seatGuest(gid, tid, seatIdx) {
      var g = byId(guests, gid), t = byId(tables, tid);
      if (ro || !g || !t) return;
      if (!isTable(t)) return toast("En «" + tableName(t) + "» no se sienta nadie.", true);
      if (seatIdx == null || guestAt(tid, seatIdx)) {
        if (g.table_id === tid && seatIdx == null) return;
        seatIdx = null;
        for (var i = 0; i < t.seats; i++) if (!guestAt(tid, i)) { seatIdx = i; break; }
        if (seatIdx == null) return toast("«" + (t.name || "La mesa") + "» ya está completa (" + t.seats + " plazas).", true);
      }
      selGuest = null;
      update("wedding_guests", g, { table_id: tid, seat: seatIdx });
    }

    function unseat(gid) {
      var g = byId(guests, gid);
      if (g) update("wedding_guests", g, { table_id: null, seat: null });
    }

    function addElement(kind) {
      var k = KINDS[kind];
      var count = tables.filter(function (t) { return t.kind === kind; }).length;
      var n = tables.length;
      var row = {
        wedding_id: wedding.id, kind: kind, seats: k.seats || 0,
        name: kind === "redonda" || kind === "rectangular"
          ? "Mesa " + (tables.filter(isTable).length + 1)
          : count ? k.label + " " + (count + 1) : k.label
      };
      useRoom();
      var c = clamp(row, 140 + (n % 5) * 180, 130 + (Math.floor(n / 5) % 3) * 180);
      row.x = c.x; row.y = c.y;
      sb.from("wedding_tables").insert(row).select().single().then(function (r) {
        if (r.error) return fail(r.error);
        tables.push(r.data);
        selGuest = null;
        setSel([r.data.id]);
        render();
        toast(row.name + " añadida. Arrástrala a su sitio.");
      });
    }

    // Guarda la nueva posición de varios elementos. list: [{ t, x0, y0 }] (dónde estaban antes de moverlos).
    function saveMoves(list, okMsg) {
      var moved = list.filter(function (o) { return o.t.x !== o.x0 || o.t.y !== o.y0; });
      if (!moved.length) return;
      render();
      Promise.all(moved.map(function (o) {
        return sb.from("wedding_tables").update({ x: o.t.x, y: o.t.y }).eq("id", o.t.id);
      })).then(function (rs) {
        var bad = rs.filter(function (r) { return r.error; })[0];
        if (bad) return fail(bad.error);
        if (okMsg) toast(okMsg);
      });
    }
    // Cuánto se puede mover un grupo sin que ninguno se salga del salón.
    function groupDelta(list, dx, dy) {
      list.forEach(function (o) {
        var lo = clamp(o.t, -1e6, -1e6), hi = clamp(o.t, 1e6, 1e6);
        dx = lim(dx, Math.min(0, lo.x - o.x0), Math.max(0, hi.x - o.x0));
        dy = lim(dy, Math.min(0, lo.y - o.y0), Math.max(0, hi.y - o.y0));
      });
      return { x: Math.round(dx), y: Math.round(dy) };
    }

    function deleteTables(list) {
      if (!list.length) return false;
      if (list.length === 1) return deleteTable(list[0]);
      var ids = list.map(function (t) { return t.id; });
      var n = guests.filter(function (g) { return ids.indexOf(g.table_id) !== -1; }).length;
      if (!confirm("¿Eliminar estos " + list.length + " elementos?" + (n ? " Sus " + n + " invitados volverán a la lista." : ""))) return false;
      tables = tables.filter(function (t) { return ids.indexOf(t.id) === -1; });
      guests.forEach(function (g) { if (ids.indexOf(g.table_id) !== -1) { g.table_id = null; g.seat = null; } });
      setSel([]);
      render();
      sb.from("wedding_tables").delete().in("id", ids).then(function (r) {
        if (r.error) return fail(r.error);
        guestsChanged();
        toast(list.length + " elementos eliminados.");
      });
      return true;
    }

    // Copia de cada elemento (misma forma, plazas y sillas; sin invitados), un poco más abajo y a la derecha.
    function duplicateTables(list) {
      if (!list.length) return;
      useRoom();
      var num = tables.filter(isTable).length;
      tables.forEach(function (t) { var b = badgeText(t); if (isTable(t) && b.num) num = Math.max(num, Number(b.text)); });
      var rows = list.map(function (t) {
        var numbered = isTable(t) && (badgeText(t).num || !(t.name || "").trim());
        var row = { wedding_id: wedding.id, name: numbered ? "Mesa " + (++num) : ((t.name || KINDS[t.kind].label).slice(0, 52) + " (copia)") };
        ["kind", "seats", "w", "h", "head_side", "long_side", "seat_layout", "rot", "flowers", "chair_id"].forEach(function (k) { if (k in t) row[k] = t[k]; });
        var c = clamp(t, t.x + 40, t.y + 40);
        row.x = c.x; row.y = c.y;
        return row;
      });
      sb.from("wedding_tables").insert(rows).select().then(function (r) {
        if (r.error) return fail(r.error);
        tables = tables.concat(r.data);
        selGuest = null;
        setSel(r.data.map(function (t) { return t.id; }));
        render();
        toast(rows.length === 1 ? rows[0].name + " añadida. Arrástrala a su sitio." : rows.length + " copias añadidas. Arrástralas a su sitio.");
      });
    }

    // Alinear o repartir la selección.
    function arrange(act) {
      var list = selList();
      if (list.length < 2) return;
      useRoom();
      var items = list.map(function (t) { return { t: t, x0: t.x, y0: t.y, b: boxOf(t, t.x, t.y) }; });
      var ext = function (k, fn) { return fn.apply(null, items.map(function (o) { return o.b[k]; })); };
      var L = ext("l", Math.min), R = ext("r", Math.max), T = ext("t", Math.min), B = ext("b", Math.max);
      var spread = act === "hspread" ? AX.x : act === "vspread" ? AX.y : null;
      if (spread) {
        // Primero y último se quedan; los de en medio, con el mismo hueco entre sillas.
        var K = spread, ax = K === AX.x ? "x" : "y";
        items.sort(function (a, b) { return a.b[K.c] - b.b[K.c]; });
        var first = items[0], last = items[items.length - 1];
        var used = items.reduce(function (n, o) { return n + o.b[K.fhi] - o.b[K.flo]; }, 0);
        var gap = (last.b[K.fhi] - first.b[K.flo] - used) / (items.length - 1), at = first.b[K.fhi] + gap;
        items.slice(1, -1).forEach(function (o) {
          o.t[ax] = at + (o.b[K.c] - o.b[K.flo]);
          at += o.b[K.fhi] - o.b[K.flo] + gap;
        });
      } else {
        items.forEach(function (o) {
          if (act === "left") o.t.x = L + (o.b.cx - o.b.l);
          if (act === "right") o.t.x = R - (o.b.r - o.b.cx);
          if (act === "hcenter") o.t.x = (L + R) / 2;
          if (act === "top") o.t.y = T + (o.b.cy - o.b.t);
          if (act === "bottom") o.t.y = B - (o.b.b - o.b.cy);
          if (act === "vcenter") o.t.y = (T + B) / 2;
        });
      }
      items.forEach(function (o) { var c = clamp(o.t, o.t.x, o.t.y); o.t.x = c.x; o.t.y = c.y; });
      saveMoves(items, spread ? "Repartidas con la misma separación." : "Alineadas.");
    }
    function multiAction(act) {
      if (act === "delete") return deleteTables(selList());
      if (act === "duplicate") return duplicateTables(selList());
      if (act === "rotate") return rotateSel(90);
      arrange(act);
    }

    function addGuests(names, sideKey, menu, group) {
      var rows = names.map(function (n) {
        var r = { wedding_id: wedding.id, name: n.slice(0, 120), side: sideKey, menu: menu || "normal", rsvp: "confirmado" };
        if (hasGroup && group) r.group_name = group.slice(0, 60);
        return r;
      });
      return sb.from("wedding_guests").insert(rows).select().then(function (r) {
        if (r.error) return fail(r.error), false;
        guests = guests.concat(r.data);
        render();
        guestsChanged();
        toast(rows.length === 1 ? rows[0].name + " añadido." : rows.length + " invitados añadidos.");
        return true;
      });
    }

    // ---------- Eventos ----------
    trayHead.addEventListener("click", function (e) {
      var b = e.target.closest("[data-tab]");
      if (b) { tab = b.getAttribute("data-tab"); renderTabs(); if (opts.onTab) opts.onTab(tab); }
    });
    paneElems.addEventListener("click", function (e) {
      var b = e.target.closest("[data-add]");
      if (b) addElement(b.getAttribute("data-add"));
    });
    if (selectBtn) selectBtn.addEventListener("click", function () {
      selecting = !selecting;
      selectBtn.setAttribute("aria-pressed", String(selecting));
      if (selecting) selGuest = null;
      render();
    });
    if (gridBtn) gridBtn.addEventListener("click", function () {
      grid = !grid;
      gridBtn.setAttribute("aria-pressed", String(grid));
      try { localStorage.setItem("lamore.plan.grid", grid ? "1" : "0"); } catch (err) { /* sin almacenamiento */ }
      renderFloor();
    });
    // Lo que hay en el salón, ya medido, para la vista en 3D (seating-3d.js).
    function scene3d() {
      return {
        roomW: roomW, roomH: roomH, unit: CM / 100,
        sizeText: metersShort(roomW) + " × " + metersShort(roomH) + " m",
        names: [wedding && wedding.partner1_name, wedding && wedding.partner2_name].filter(Boolean),
        // «Mover mesas» en 3D: mismos límites y mismo guardado que al arrastrar en el plano.
        edit: ro ? null : {
          clamp: function (id, x, y) { var t = byId(tables, id); useRoom(); return t ? clamp(t, x, y) : { x: x, y: y }; },
          move: function (id, x, y) {
            var t = byId(tables, id);
            if (!t) return;
            useRoom();
            update("wedding_tables", t, clamp(t, x, y));
          },
          rotate: function (id) {
            var t = byId(tables, id);
            if (!t || !canRotate()) return null;
            useRoom();
            t.rot = rotOf({ rot: rotOf(t) + 90 });
            var c = clamp(t, t.x, t.y), patch = { rot: t.rot, x: c.x, y: c.y };
            update("wedding_tables", t, patch);
            return patch;
          }
        },
        items: tables.map(function (t) {
          var s = size(t), table = isTable(t), seats = table ? layout(t) : [];
          return {
            id: t.id, kind: t.kind, name: tableName(t), x: t.x, y: t.y, w: s.w, h: s.h, rot: rotOf(t), foot: footprint0(t),
            chairs: seats.map(function (p) { return chairAt(s, p); }),
            chair: chairOf(t) ? chairStyle(chairOf(t)) : null, // { model, color }; null: la de siempre
            plates: seats.map(function (p, i) { var c = platePos(t, i); return { x: c.x, y: c.y, rot: chairAt(s, p).rot }; }),
            flowers: table ? flowersOf(t).map(function (o) { return { url: o.f.image_url, x: o.x * s.w, y: o.y * s.h, w: o.w, aspect: o.aspect }; }) : []
          };
        })
      };
    }
    var loading3d = null;
    view3dBtn.addEventListener("click", function () {
      if (!loading3d) {
        loading3d = window.LAmore.seating3d ? Promise.resolve() : new Promise(function (ok, ko) {
          var sc = document.createElement("script");
          sc.src = new URL("seating-3d.js?v=20261223", SELF || location.href).href;
          sc.onload = ok;
          sc.onerror = function () { sc.remove(); ko(); };
          document.head.appendChild(sc);
        });
      }
      loading3d.then(function () { window.LAmore.seating3d.open(scene3d()); }, function () {
        loading3d = null;
        toast("No se ha podido cargar la vista en 3D. Revisa la conexión.", true);
      });
    });
    printBtn.addEventListener("click", function () {
      document.body.classList.add("printing-plan");
      window.print();
      setTimeout(function () { document.body.classList.remove("printing-plan"); }, 500);
    });

    search.addEventListener("input", function () { query = search.value.trim(); renderList(); });
    filterSel.addEventListener("change", function () { filter = filterSel.value; renderList(); });

    addForm.addEventListener("submit", function (e) {
      e.preventDefault();
      var n = addName.value.trim();
      if (!n) return addName.focus();
      addGuests([n], addSide.value, addMenu.value, addGroup.value.trim()).then(function (ok) {
        if (ok) { addName.value = ""; addMenu.value = "normal"; addName.focus(); } // el grupo se mantiene para añadir a toda la familia
      });
    });
    bulk.querySelector("form").addEventListener("submit", function (e) {
      e.preventDefault();
      var names = bulkText.value.split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
      if (!names.length) return bulkText.focus();
      if (names.length > 300) return toast("Como mucho 300 de una vez.", true);
      addGuests(names, bulkSide.value, null, bulkGroup.value.trim()).then(function (ok) { if (ok) bulkText.value = ""; });
    });

    // Tocar un invitado de la bandeja: seleccionarlo (para sentarle y ver su ficha).
    list.addEventListener("click", function (e) {
      var c = e.target.closest("[data-guest]");
      if (!c) return;
      var id = c.getAttribute("data-guest");
      selGuest = selGuest === id ? null : id;
      setSel([]);
      render();
    });

    inspector.addEventListener("click", function (e) {
      var b;
      if (e.target.closest("[data-close]")) { selGuest = null; setSel([]); return render(); }
      if ((b = e.target.closest("[data-unseat]"))) return unseat(b.getAttribute("data-unseat"));
      if ((b = e.target.closest("[data-pick]"))) { selGuest = b.getAttribute("data-pick"); setSel([]); return render(); }
      if ((b = e.target.closest("[data-edit]"))) return openEditor(b.getAttribute("data-edit"));
      if ((b = e.target.closest("[data-multi]"))) {
        multiAction(b.getAttribute("data-multi"));
        return stage.focus({ preventScroll: true }); // el botón se vuelve a pintar: que sigan valiendo flechas, Supr y Esc
      }
      if ((b = e.target.closest("[data-delguest]"))) {
        var g = byId(guests, b.getAttribute("data-delguest"));
        if (!g || !confirm("¿Eliminar a " + g.name + " de la lista de invitados?")) return;
        guests = guests.filter(function (x) { return x !== g; });
        selGuest = null;
        render();
        sb.from("wedding_guests").delete().eq("id", g.id).then(function (r) { if (r.error) fail(r.error); else guestsChanged(); });
      }
      if ((b = e.target.closest("[data-deltable]"))) deleteTable(byId(tables, b.getAttribute("data-deltable")));
    });

    function deleteTable(t) {
      var n = t ? seatedAt(t.id).length : 0;
      if (!t || !confirm("¿Eliminar «" + tableName(t) + "»?" + (n ? " Sus " + n + " invitados volverán a la lista." : ""))) return false;
      tables = tables.filter(function (x) { return x !== t; });
      guests.forEach(function (x) { if (x.table_id === t.id) { x.table_id = null; x.seat = null; } });
      setSel([]);
      render();
      sb.from("wedding_tables").delete().eq("id", t.id).then(function (r) { if (r.error) fail(r.error); else guestsChanged(); });
      return true;
    }

    // ---------- Ventana «Editar mesa y sillas» ----------
    // Todo se prueba sobre un borrador (ed.d, ed.occ) y solo se guarda al pulsar «Guardar».
    //   ed.d: copia de la mesa con seat_layout siempre relleno.
    //   ed.occ: id del invitado de cada silla (puede ser más largo que las plazas si se han quitado).
    //   ed.picked: silla tocada (al tocar otra, se cambian los invitados de sitio).
    var dlg = ro ? null : el("dialog", { className: "plan__dialog", "aria-label": "Editar mesa" });
    if (dlg) root.appendChild(dlg);
    var ed = null;
    var SEAT_STEP = { redonda: 1 / 72, rectangular: 1 / 24 }; // saltos al mover una silla (5° en la redonda); Alt: libre

    function sameAsAuto(d) {
      var a = autoLayout(d), L = d.seat_layout;
      return L.length === a.length && L.every(function (p, i) { return p.s === a[i].s && Math.abs(p.f - a[i].f) < 1e-3; });
    }
    // Invitado de cada silla y los que se quedan sin silla (si se han quitado plazas).
    function occView() {
      var n = ed.d.seats, seats = ed.occ.slice(0, n), out = [];
      while (seats.length < n) seats.push(null);
      ed.occ.slice(n).forEach(function (id) {
        if (!id) return;
        var k = seats.indexOf(null);
        if (k === -1) out.push(id); else seats[k] = id;
      });
      return { seats: seats, out: out };
    }
    function setOcc(v) { ed.occ = v.seats.concat(v.out); }
    function swapSeats(i, j) {
      var v = occView(), x = v.seats[i];
      v.seats[i] = v.seats[j];
      v.seats[j] = x;
      setOcc(v);
    }
    function relayout() { ed.d.seat_layout = autoLayout(ed.d); }

    function openEditor(id) {
      var t = byId(tables, id);
      if (!dlg || !t) return;
      closeRoom();
      var d = Object.assign({}, t);
      var occ = [];
      if (isTable(t)) {
        d.seat_layout = layout(t).map(function (p) { return { s: p.s, f: p.f }; });
        d.flowers = flowersOf(t).map(function (o) { return { id: o.f.id, x: o.x, y: o.y, w: o.w, r: o.r }; });
        for (var i = 0; i < t.seats; i++) { var g = guestAt(t.id, i); occ.push(g ? g.id : null); }
      }
      ed = { t: t, d: d, occ: occ, picked: null, drag: null, fsel: null, busy: false };
      buildEditor();
      dlg.showModal();
      renderEditor();
    }
    function closeEditor() {
      if (!ed) return;
      ed = null;
      if (editorRO) editorRO.disconnect();
      if (dlg.open) dlg.close();
      dlg.textContent = "";
    }

    function buildEditor() {
      var t = ed.t, d = ed.d, table = isTable(t), round = t.kind === "redonda";
      var f = ed.f = {};
      dlg.textContent = "";
      dlg.className = "plan__dialog" + (table ? "" : " plan__dialog--small");

      f.title = el("h3", { id: "plan-dlg-title-" + t.id });
      f.sub = el("p", { className: "plan__card-sub" });
      dlg.setAttribute("aria-labelledby", f.title.id);
      f.name = el("input", { type: "text", maxlength: 60, value: d.name, placeholder: KINDS[t.kind].label });
      f.seats = table ? el("input", { type: "number", min: 2, max: 30, step: 1, value: d.seats }) : null;
      f.long = t.kind === "rectangular" ? select(LONG, d.long_side || "ambos") : null;
      f.head = t.kind === "rectangular" ? select(HEADS, d.head_side || "ninguna") : null;
      f.headNote = el("p", { className: "plan__card-sub" });
      var L = limits(d), sz = size(d);
      // Las medidas se muestran en centímetros (1 unidad del plano = CM cm). Solo el superadmin.
      f.w = admin ? el("input", { type: "number", min: L.minW * CM, max: L.maxW * CM, step: CM, value: Math.round(sz.w) * CM }) : null;
      f.h = admin && !round ? el("input", { type: "number", min: L.minH * CM, max: L.maxH * CM, step: CM, value: Math.round(sz.h) * CM }) : null;
      f.autosize = admin ? el("button", { type: "button", className: "plan__link", text: "Tamaño automático" }) : null;
      f.reset = table ? el("button", { type: "button", className: "btn btn--sm btn--ghost", text: "Repartirlas por igual" }) : null;
      f.list = el("div", { className: "plan__dlg-seated" });
      f.add = table ? el("select", { "aria-label": "Sentar a un invitado en esta mesa" }) : null;
      f.out = el("p", { className: "plan__dlg-warn", role: "status" });
      // Sillas de la mesa (superadmin): la de la boda u otra del catálogo solo para esta mesa.
      f.chairs = table && admin && hasChairs && chairCat.length ? el("div") : null;
      // Flores: galería para ponerlas en la mesa, las ya puestas (con su ×) y, el superadmin, subir fotos.
      var canFlowers = table && hasFlowers, canUpload = canFlowers && admin && !!window.LAmore.catalog;
      f.flowers = canFlowers ? el("div", { className: "plan__flowers", role: "group", "aria-label": "Flores de la galería: toca una para ponerla en la mesa" }) : null;
      f.placed = el("ul", { className: "plan__chips plan__chips--placed", "aria-label": "Flores puestas en la mesa" });
      f.flowersNote = el("p", { className: "plan__card-sub", role: "status" });
      // Con un arreglo marcado: su tamaño y su giro.
      f.fsize = el("input", { type: "range", min: FLOWER.min, max: 100, step: 1, "aria-label": "Tamaño del arreglo" });
      f.fctl = el("div", { className: "plan__flower-ctl" }, [
        el("span", { className: "plan__dlg-label", text: "Tamaño" }), f.fsize,
        el("div", { className: "plan__editor-tools" }, [
          el("button", { type: "button", className: "btn btn--sm btn--ghost", "data-fsize": "small", title: "Jarroncito o detalle entre los platos", text: "Pequeño" }),
          el("button", { type: "button", className: "btn btn--sm btn--ghost", "data-fsize": "center", title: "Centro de mesa", text: "Centro" }),
          el("button", { type: "button", className: "btn btn--sm btn--ghost", "data-fsize": "runner", title: "Lo más grande que cabe: camino o guirnalda a lo largo de la mesa", text: "Camino" }),
          el("button", { type: "button", className: "btn btn--sm btn--ghost", "data-fturn": "1", title: "Girar un cuarto de vuelta", text: "Girar 90°" })
        ])
      ]);
      f.upload = canUpload ? el("button", { type: "button", className: "btn btn--sm btn--ghost", text: "Subir fotos de flores" }) : null;
      f.file = canUpload ? el("input", { type: "file", accept: window.LAmore.catalog.IMAGE_TYPES.join(","), multiple: true, hidden: true }) : null;

      if (table) {
        f.floor = el("div", { className: "plan__editor-floor" });
        f.stage = el("div", { className: "plan__editor-stage" });
        f.floor.appendChild(f.stage);
      }

      var form = el("form", { className: "plan__dlg", novalidate: true }, [
        el("div", { className: "plan__dlg-head" }, [
          el("div", null, [f.title, f.sub]),
          el("button", { type: "button", className: "plan__close", "data-dlg-close": "1", "aria-label": "Cerrar sin guardar", text: "×" })
        ]),
        el("div", { className: "plan__dlg-body" }, [
          table ? el("div", { className: "plan__editor" }, [
            f.floor,
            el("p", { className: "plan__card-sub plan__editor-help", text:
              "Arrastra una silla para moverla alrededor de la mesa (Alt: sin saltos). Suéltala sobre otra silla, o toca una y luego otra, para cambiar a los invitados de sitio." }),
            el("div", { className: "plan__editor-tools" }, [f.reset])
          ]) : null,
          el("div", { className: "plan__dlg-fields" }, [
            el("div", { className: "plan__card-row" + (f.seats ? " plan__card-row--table" : " plan__card-row--one") }, [
              field("Nombre", f.name), f.seats ? field("Plazas", f.seats) : null
            ]),
            f.long ? el("fieldset", { className: "plan__dlg-set" }, [
              el("legend", { text: "Organización de las sillas" }),
              field("Lados largos", f.long),
              field("Cabeceras", f.head),
              f.headNote
            ]) : null,
            admin ? el("div", { className: "plan__size" }, [
              el("div", { className: "plan__card-row" + (f.h ? "" : " plan__card-row--one") }, [
                field(round ? "Diámetro (cm)" : "Ancho (cm)", f.w), f.h ? field("Fondo (cm)", f.h) : null
              ]),
              el("p", { className: "plan__card-sub" }, ["También puedes tirar de los bordes en el plano. ", f.autosize])
            ]) : null,
            f.chairs ? el("fieldset", { className: "plan__dlg-set" }, [
              el("legend", { text: "Sillas de la mesa" }), f.chairs
            ]) : null,
            f.flowers ? el("fieldset", { className: "plan__dlg-set" }, [
              el("legend", { text: "Flores de la mesa" }), f.flowers, f.placed, f.fctl, f.flowersNote,
              f.upload ? el("div", { className: "plan__editor-tools" }, [f.upload, f.file]) : null
            ]) : null,
            table ? el("div", { className: "plan__dlg-guests" }, [
              el("p", { className: "plan__dlg-label", text: "En la mesa" }),
              f.list,
              f.add,
              f.out
            ]) : null
          ])
        ]),
        el("div", { className: "plan__dlg-actions" }, [
          el("button", { type: "button", className: "btn btn--sm btn--danger", "data-dlg-delete": "1", text: "Eliminar" }),
          el("span", { className: "plan__dlg-spacer" }),
          el("button", { type: "button", className: "btn btn--sm btn--ghost", "data-dlg-close": "1", text: "Cancelar" }),
          el("button", { type: "submit", className: "btn btn--sm", text: "Guardar" })
        ])
      ]);
      dlg.appendChild(form);

      // Cambios en el borrador: se ven al momento en la mesa de la ventana.
      f.name.addEventListener("input", function () { d.name = f.name.value; renderEditor(); });
      if (f.seats) f.seats.addEventListener("input", function () {
        var n = Number(f.seats.value);
        if (!Number.isInteger(n) || n < 2 || n > 30 || n === d.seats) return renderEditor();
        d.seats = n;
        ed.picked = null;
        relayout();
        renderEditor();
      });
      [f.long, f.head].forEach(function (sel) {
        if (sel) sel.addEventListener("change", function () {
          d.long_side = f.long.value;
          d.head_side = f.head.value;
          relayout();
          renderEditor();
        });
      });
      [[f.w, "w"], [f.h, "h"]].forEach(function (o) {
        if (o[0]) o[0].addEventListener("input", function () {
          var v = Math.round(Number(o[0].value) / CM);
          if (v > 0) { d[o[1]] = v; renderEditor(); }
        });
      });
      if (f.autosize) f.autosize.addEventListener("click", function () { d.w = null; d.h = null; renderEditor(true); });
      if (f.reset) f.reset.addEventListener("click", function () { relayout(); renderEditor(); });
      // Tocar una flor de la galería la pone en la mesa (en el primer sitio libre); después se arrastra.
      function putFlower(id) {
        if (d.flowers.length >= MAX_FLOWERS) return false;
        var sz = size(d), x = byId(flowerCat, id), o = { w: FLOWER.center, r: 0, aspect: (x && Number(x.aspect)) || 1 };
        o.w = Math.min(o.w, flowerFit(d, o));
        var spot = flowerSlots(d).filter(function (sl) {
          return !d.flowers.some(function (p) { return Math.hypot((p.x - sl.x) * sz.w, (p.y - sl.y) * sz.h) < 14; });
        })[0] || { x: 0, y: 0 };
        var c = flowerClamp(d, spot.x, spot.y, o);
        d.flowers.push({ id: id, x: c.x, y: c.y, w: o.w, r: 0 });
        ed.fsel = d.flowers.length - 1;
        ed.picked = null;
        return true;
      }
      // Cambia el tamaño o el giro del arreglo marcado y lo deja dentro de la mesa.
      function shapeFlower(change) {
        var o = ed.fsel != null && flowersOf(d)[ed.fsel], p = o && d.flowers[ed.fsel];
        if (!o) return;
        change(o);
        o.w = Math.round(lim(o.w, FLOWER.min, flowerFit(d, o)));
        var c = flowerClamp(d, o.x, o.y, o);
        p.w = o.w; p.r = o.r; p.x = c.x; p.y = c.y;
      }
      f.fsize.addEventListener("input", function () {
        shapeFlower(function (o) { o.w = Number(f.fsize.value); });
        drawEditorTable(occView());
      });
      f.fctl.addEventListener("click", function (e) {
        var b = e.target.closest("[data-fsize]"), turn = e.target.closest("[data-fturn]");
        if (!b && !turn) return;
        shapeFlower(function (o) {
          if (turn) { o.r = (o.r + 90) % 360; return; }
          var k = b.getAttribute("data-fsize");
          if (k === "runner") { o.w = flowerFit(d, o) * 0.94; o.x = 0; o.y = 0; }
          else o.w = FLOWER[k];
        });
        renderEditor();
      });
      if (f.chairs) f.chairs.addEventListener("click", function (e) {
        var b = e.target.closest("[data-chair]");
        if (!b) return;
        d.chair_id = b.getAttribute("data-chair") || null;
        renderEditor();
        var again = f.chairs.querySelector('[data-chair="' + (d.chair_id || "") + '"]');
        if (again) again.focus();
      });
      if (f.flowers) {
        f.flowers.addEventListener("click", function (e) {
          var b = e.target.closest("[data-flower]");
          if (b && putFlower(b.getAttribute("data-flower"))) renderEditor();
        });
        f.placed.addEventListener("click", function (e) {
          var b = e.target.closest("[data-flower-del]"), c = e.target.closest("[data-flower-at]");
          if (b) { d.flowers.splice(Number(b.getAttribute("data-flower-del")), 1); ed.fsel = null; }
          else if (c) ed.fsel = Number(c.getAttribute("data-flower-at"));
          else return;
          renderEditor();
        });
      }
      // Subir fotos desde aquí: cada una entra en la galería y se pone en la mesa.
      if (f.upload) {
        f.upload.addEventListener("click", function () { f.file.click(); });
        f.file.addEventListener("change", function () {
          var files = Array.prototype.slice.call(f.file.files), mine = ed, errors = [];
          f.file.value = "";
          if (!files.length || mine.busy) return;
          mine.busy = true;
          renderEditor();
          files.reduce(function (chain, file) {
            return chain.then(function () {
              return window.LAmore.catalog.add(file, "flor").then(function (row) {
                flowerCat.push(row);
                flowerCat.sort(function (a, b) { return a.name.localeCompare(b.name, "es"); });
                if (row.warn) { errors.push(row.warn); delete row.warn; }
                if (ed === mine) putFlower(row.id);
              }).catch(function (err) { errors.push(auth.friendly(err)); });
            });
          }, Promise.resolve()).then(function () {
            mine.busy = false;
            mine.error = errors.length ? errors[0] + (errors.length > 1 ? " (y " + (errors.length - 1) + " más)" : "") : "";
            if (ed === mine) renderEditor(); else render();
          });
        });
      }
      if (f.add) f.add.addEventListener("change", function () {
        var id = f.add.value, v = occView();
        f.add.value = "";
        if (!id) return;
        var k = ed.picked != null && !v.seats[ed.picked] ? ed.picked : v.seats.indexOf(null);
        if (k === -1) return toast("La mesa está completa: añade plazas o quita a alguien.", true);
        v.out = v.out.filter(function (x) { return x !== id; });
        v.seats[k] = id;
        setOcc(v);
        ed.picked = null;
        renderEditor();
      });
      f.list.addEventListener("click", function (e) {
        var b = e.target.closest("[data-dlg-unseat]");
        if (!b) return;
        var id = b.getAttribute("data-dlg-unseat"), v = occView(), k = v.seats.indexOf(id);
        if (k !== -1) v.seats[k] = null;
        v.out = v.out.filter(function (x) { return x !== id; });
        setOcc(v);
        renderEditor();
      });
      form.addEventListener("click", function (e) {
        if (e.target.closest("[data-dlg-close]")) return closeEditor();
        if (e.target.closest("[data-dlg-delete]") && deleteTable(ed.t)) closeEditor();
      });
      form.addEventListener("submit", function (e) { e.preventDefault(); saveEditor(); });
      if (f.floor) {
        bindEditorFloor(f.floor);
        if (editorRO) editorRO.observe(f.floor);
      }
    }

    // Pinta la mesa del borrador, la lista de la mesa y los avisos. syncSize: rellenar también las medidas.
    function renderEditor(syncSize) {
      if (!ed) return;
      var d = ed.d, f = ed.f, table = isTable(d);
      f.title.textContent = d.name.trim() || KINDS[d.kind].label;
      var v = table ? occView() : null, taken = v ? v.seats.filter(Boolean).length : 0;
      f.sub.textContent = KINDS[d.kind].label + (table ? " · " + taken + " de " + d.seats + " plazas" : "");

      if (f.w) {
        var sz = size(d), L = limits(d);
        [[f.w, sz.w, L.minW, L.maxW], [f.h, sz.h, L.minH, L.maxH]].forEach(function (o) {
          if (!o[0]) return;
          o[0].min = o[2] * CM;
          o[0].max = o[3] * CM;
          if (syncSize || document.activeElement !== o[0]) o[0].value = Math.round(o[1]) * CM;
        });
        f.autosize.hidden = !d.w && !d.h;
      }
      if (!table) return;

      if (f.head) {
        var n = d.seats;
        f.headNote.textContent = f.head.value === "ambas" && n % 2
          ? "Con " + n + " plazas (impar) solo cabe una cabecera, la izquierda, para que los lados queden iguales. Elige «derecha» si la quieres al otro lado."
          : f.head.value !== "ninguna" && n < 3 ? "Con cabeceras hacen falta al menos 3 plazas." : "";
        f.headNote.hidden = !f.headNote.textContent;
      }
      f.reset.disabled = sameAsAuto(d);
      f.reset.title = f.reset.disabled ? "Las sillas ya están repartidas por igual" : "Deshacer los cambios de sitio de las sillas";

      // Lista: quién se sienta en cada silla.
      f.list.textContent = "";
      var rows = [];
      v.seats.forEach(function (id, i) {
        var g = id && byId(guests, id);
        if (!g) return;
        var dot = el("span", { className: "plan__card-dot", "aria-hidden": "true" });
        dot.style.background = groupOf(g).color;
        rows.push(el("li", { className: ed.picked === i ? "is-picked" : null }, [
          el("span", { className: "plan__dlg-num", text: String(i + 1) }),
          dot,
          el("span", { className: "plan__dlg-name", text: g.name }),
          g.menu !== "normal" ? el("small", { text: MENUS[g.menu][0] }) : null,
          el("button", { type: "button", className: "plan__close", "data-dlg-unseat": g.id, "aria-label": "Quitar a " + g.name + " de la mesa", text: "×" })
        ]));
      });
      f.list.appendChild(rows.length ? el("ol", { className: "plan__seated" }, rows)
        : el("p", { className: "plan__card-sub", text: "Nadie sentado todavía." }));

      // Sentar desde la ventana a quien no tiene mesa.
      var free = guests.filter(function (g) {
        return (!g.table_id || g.table_id === ed.t.id) && v.seats.indexOf(g.id) === -1 && v.out.indexOf(g.id) === -1;
      }).sort(function (a, b) { return a.name.localeCompare(b.name, "es"); });
      f.add.textContent = "";
      f.add.appendChild(el("option", { value: "", text: free.length
        ? (ed.picked != null && !v.seats[ed.picked] ? "Sentar en la silla " + (ed.picked + 1) + "…" : "Sentar a alguien sin mesa…")
        : "No queda nadie sin mesa" }));
      free.forEach(function (g) { f.add.appendChild(el("option", { value: g.id, text: g.name })); });
      f.add.disabled = !free.length;

      if (f.chairs) {
        var wc = weddingChair();
        f.chairs.textContent = "";
        f.chairs.appendChild(chairPicker({ name: "Las de la boda", sub: wc ? wc.name : "La de siempre", item: wc }, ownChair(d) ? d.chair_id : ""));
      }
      if (f.flowers) {
        var placed = flowersOf(d), maxed = placed.length >= MAX_FLOWERS, kinds = flowerKinds(d);
        if (ed.fsel != null && ed.fsel >= placed.length) ed.fsel = null;
        f.flowers.textContent = "";
        flowerCat.forEach(function (x) {
          var k = kinds.filter(function (o) { return o.f === x; })[0];
          var b = el("button", { type: "button", className: "plan__flower" + (k ? " is-used" : ""), "data-flower": x.id,
            title: (maxed ? "Máximo " + MAX_FLOWERS + " flores por mesa" : "Poner en la mesa") + ": " + x.name + (x.notes ? " · " + x.notes : ""),
            "aria-label": "Poner " + x.name + " en la mesa" + (k ? " (ya hay " + k.n + ")" : "") }, [
            flowerImg(x), el("span", { text: x.name }), k ? el("b", { text: String(k.n) }) : null
          ]);
          b.disabled = maxed;
          f.flowers.appendChild(b);
        });
        f.flowers.hidden = !flowerCat.length;
        f.placed.textContent = "";
        placed.forEach(function (o, i) {
          f.placed.appendChild(el("li", { className: "plan__chip" + (ed.fsel === i ? " is-picked" : "") }, [
            el("button", { type: "button", className: "plan__chip-pick", "data-flower-at": i, title: "Marcarla en la mesa" }, [flowerImg(o.f), el("span", { text: o.f.name })]),
            el("button", { type: "button", className: "plan__close", "data-flower-del": i, "aria-label": "Quitar " + o.f.name + " de la mesa", text: "×" })
          ]));
        });
        f.placed.hidden = !placed.length;
        var sel = ed.fsel != null && placed[ed.fsel];
        f.fctl.hidden = !sel;
        if (sel) {
          f.fsize.max = flowerFit(d, sel);
          f.fsize.value = sel.w;
        }
        if (f.upload) {
          f.upload.disabled = ed.busy || maxed;
          f.upload.textContent = ed.busy ? "Subiendo…" : "Subir fotos de flores";
        }
        f.flowersNote.textContent = ed.error ? ed.error
          : !flowerCat.length ? (admin ? "Aún no hay flores en el catálogo: sube aquí sus fotos (también en el menú «Catálogo»)." : "Vuestra wedding planner aún no ha subido flores a la galería.")
          : ed.busy ? "Quitando el fondo de la foto y subiéndola… La primera vez tarda un poco más."
          : !placed.length ? "Toca un arreglo para ponerlo en la mesa; después arrástralo hasta su sitio. Puedes repetir el mismo."
          : "Arrastra cada arreglo sobre la mesa (o con las flechas; Supr lo quita). Márcalo para cambiar su tamaño o girarlo. " + placed.length + " de " + MAX_FLOWERS + ".";
        f.flowersNote.classList.toggle("plan__dlg-warn", !!ed.error);
        ed.error = "";
      }

      var out = v.out.map(function (id) { var g = byId(guests, id); return g ? g.name : ""; }).filter(Boolean);
      f.out.textContent = out.length ? "Sin silla con " + d.seats + " plazas: " + out.join(", ") + ". Volverán a la lista al guardar." : "";
      f.out.hidden = !out.length;

      drawEditorTable(v);
    }

    // Mesa grande en la ventana, escalada para llenar el recuadro.
    function drawEditorTable(v) {
      var d = ed.d, f = ed.f, s = size(d), fp = footprint0(d), pad = 16;
      var box = ed.drag ? ed.drag.box : null;
      if (!box) {
        var hw = Math.max(fp.l, fp.r) + pad, hh = Math.max(fp.t, fp.b) + pad;
        var bw = f.floor.clientWidth || 420, bh = f.floor.clientHeight || 320;
        var sc = Math.min(bw / (2 * hw), bh / (2 * hh), 3.2);
        box = { hw: hw, hh: hh, sc: sc, left: (bw - 2 * hw * sc) / 2, top: (bh - 2 * hh * sc) / 2 };
      }
      ed.box = box;
      f.stage.style.width = 2 * box.hw + "px";
      f.stage.style.height = 2 * box.hh + "px";
      f.stage.style.left = box.left + "px";
      f.stage.style.top = box.top + "px";
      f.stage.style.transform = "scale(" + box.sc + ")";
      f.stage.textContent = "";
      var node = el("div", { className: "ptable ptable--" + d.kind + " ptable--editor" });
      node.style.left = box.hw - s.w / 2 + "px";
      node.style.top = box.hh - s.h / 2 + "px";
      node.style.width = s.w + "px";
      node.style.height = s.h + "px";
      drawTable(node, d, function (i) { return v.seats[i] && byId(guests, v.seats[i]); }, function (g, i) {
        return ed.picked === i || (!!ed.drag && ed.drag.over === i);
      }, true);
      node.querySelectorAll(".pseat").forEach(function (n) {
        var i = Number(n.getAttribute("data-seat"));
        n.tabIndex = 0;
        n.setAttribute("role", "button");
        n.setAttribute("aria-label", n.title);
        if (ed.drag && ed.drag.i === i && ed.drag.moved) n.classList.add("is-dragging");
        if (ed.drag && ed.drag.over === i) n.classList.add("is-swap");
      });
      node.querySelectorAll(".pflower").forEach(function (n) {
        n.tabIndex = 0;
        n.setAttribute("role", "button");
        n.setAttribute("aria-label", n.title + ": arrástrala o muévela con las flechas; Supr la quita");
        if (ed.drag && ed.drag.flower === Number(n.getAttribute("data-pflower")) && ed.drag.moved) n.classList.add("is-dragging");
      });
      f.stage.appendChild(node);
    }

    // Punto de la pantalla -> posición respecto al centro de la mesa del borrador.
    function editorPoint(e) {
      var r = ed.f.floor.getBoundingClientRect(), b = ed.box;
      return { x: (e.clientX - r.left - b.left) / b.sc - b.hw, y: (e.clientY - r.top - b.top) / b.sc - b.hh };
    }
    // Silla (que no sea la i) bajo el punto p, para cambiar de sitio a los invitados.
    function seatUnder(p, i) {
      var best = null, bd = 15;
      for (var j = 0; j < ed.d.seats; j++) {
        if (j === i) continue;
        var c = seatPos(ed.d, j), dd = Math.hypot(c.x - p.x, c.y - p.y);
        if (dd < bd) { bd = dd; best = j; }
      }
      return best;
    }
    function tapSeat(i) {
      if (ed.picked == null) ed.picked = i;
      else if (ed.picked === i) ed.picked = null;
      else { swapSeats(ed.picked, i); ed.picked = null; }
      renderEditor();
    }

    function bindEditorFloor(floorEl) {
      floorEl.addEventListener("pointerdown", function (e) {
        if (e.button !== 0 || !ed) return;
        var fl = e.target.closest(".pflower");
        if (fl) {
          // Una flor: se arrastra por el tablero (sin salirse).
          e.preventDefault();
          var k = Number(fl.getAttribute("data-pflower")), fp = ed.d.flowers[k], sz = size(ed.d), at = editorPoint(e);
          ed.picked = null;
          ed.fsel = k;
          ed.drag = { flower: k, sx: e.clientX, sy: e.clientY, moved: false, box: ed.box, start: { x: fp.x, y: fp.y }, dx: at.x - fp.x * sz.w, dy: at.y - fp.y * sz.h };
          try { floorEl.setPointerCapture(e.pointerId); } catch (err) { /* sin captura también funciona */ }
          return renderEditor();
        }
        var n = e.target.closest(".pseat");
        if (!n) {
          if (ed.picked != null || ed.fsel != null) { ed.picked = null; ed.fsel = null; renderEditor(); }
          return;
        }
        e.preventDefault();
        var i = Number(n.getAttribute("data-seat"));
        ed.drag = { i: i, sx: e.clientX, sy: e.clientY, moved: false, over: null, box: ed.box, start: { s: ed.d.seat_layout[i].s, f: ed.d.seat_layout[i].f } };
        try { floorEl.setPointerCapture(e.pointerId); } catch (err) { /* sin captura también funciona */ }
      });
      floorEl.addEventListener("pointermove", function (e) {
        var g = ed && ed.drag;
        if (!g) return;
        if (!g.moved && Math.abs(e.clientX - g.sx) + Math.abs(e.clientY - g.sy) < 5) return;
        g.moved = true;
        if (g.flower != null) {
          var q = editorPoint(e), sz = size(ed.d), c = flowerClamp(ed.d, (q.x - g.dx) / sz.w, (q.y - g.dy) / sz.h, flowersOf(ed.d)[g.flower]);
          ed.d.flowers[g.flower].x = c.x;
          ed.d.flowers[g.flower].y = c.y;
          return drawEditorTable(occView());
        }
        var p = editorPoint(e), over = seatUnder(p, g.i);
        g.over = over;
        // Encima de otra silla: se cambiarán los invitados; la silla arrastrada se queda en su sitio.
        ed.d.seat_layout[g.i] = over != null ? { s: g.start.s, f: g.start.f }
          : spotAt(ed.d, size(ed.d), p.x, p.y, e.altKey ? 0 : SEAT_STEP[ed.d.kind]);
        drawEditorTable(occView());
      });
      function end(cancel) {
        var g = ed && ed.drag;
        if (!g) return;
        ed.drag = null;
        if (g.flower != null) {
          if (cancel) { ed.d.flowers[g.flower].x = g.start.x; ed.d.flowers[g.flower].y = g.start.y; }
          return renderEditor();
        }
        if (cancel) ed.d.seat_layout[g.i] = g.start;
        else if (!g.moved) return tapSeat(g.i);
        else if (g.over != null) { swapSeats(g.i, g.over); ed.picked = null; }
        renderEditor();
      }
      floorEl.addEventListener("pointerup", function () { end(false); });
      floorEl.addEventListener("pointercancel", function () { end(true); });
      // Teclado: Intro / espacio = tocar la silla; flechas = moverla alrededor de la mesa.
      floorEl.addEventListener("keydown", function (e) {
        var fl = ed && e.target.closest(".pflower");
        if (fl) {
          // Flor con el foco: flechas = moverla (Mayús: más deprisa); Supr = quitarla; Intro = marcarla.
          var k = Number(fl.getAttribute("data-pflower")), fp = ed.d.flowers[k];
          if (e.key === "Delete" || e.key === "Backspace") { ed.d.flowers.splice(k, 1); ed.fsel = null; e.preventDefault(); return renderEditor(); }
          if (e.key === "Enter" || e.key === " ") ed.fsel = k;
          else if (ARROWS[e.key]) {
            var sz = size(ed.d), st = e.shiftKey ? 10 : 2, c = flowerClamp(ed.d, fp.x + ARROWS[e.key][0] * st / sz.w, fp.y + ARROWS[e.key][1] * st / sz.h, flowersOf(ed.d)[k]);
            fp.x = c.x; fp.y = c.y;
            ed.fsel = k;
          } else return;
          e.preventDefault();
          renderEditor();
          var same = ed.f.stage.querySelector('[data-pflower="' + k + '"]');
          if (same) same.focus();
          return;
        }
        var n = e.target.closest(".pseat");
        if (!n || !ed) return;
        var i = Number(n.getAttribute("data-seat"));
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); tapSeat(i); }
        else if (ARROWS[e.key]) {
          var p = ed.d.seat_layout[i], a = ARROWS[e.key];
          var dir = p.s === "o" ? a[0] + a[1] : p.s === "t" || p.s === "b" ? a[0] : a[1];
          if (!dir) return;
          e.preventDefault();
          var step = SEAT_STEP[ed.d.kind] * (e.shiftKey ? 4 : 1), nf = p.f + dir * step;
          ed.d.seat_layout[i] = { s: p.s, f: Math.round((p.s === "o" ? (nf % 1 + 1) % 1 : lim(nf, 0, 1)) * 1e4) / 1e4 };
          renderEditor();
        } else return;
        var again = ed && ed.f.stage.querySelector('[data-seat="' + i + '"]');
        if (again) again.focus();
      });
    }

    function saveEditor() {
      var t = ed.t, d = ed.d, f = ed.f, table = isTable(t);
      var patch = { name: f.name.value.trim() };
      if (table) {
        var n = Number(f.seats.value);
        if (!Number.isInteger(n) || n < 2 || n > 30) { toast("Entre 2 y 30 plazas.", true); return f.seats.focus(); }
        if (f.head && f.head.value !== "ninguna" && n < 3) { toast("Con cabeceras hacen falta al menos 3 plazas.", true); return f.seats.focus(); }
        patch.seats = d.seats;
        if (f.head) { patch.head_side = d.head_side || "ninguna"; patch.long_side = d.long_side || "ambos"; }
        if (f.flowers) {
          var fl = flowersOf(d).map(function (o) {
            o.w = Math.round(lim(o.w, FLOWER.min, flowerFit(d, o)));
            var c = flowerClamp(d, o.x, o.y, o);
            return { id: o.f.id, x: c.x, y: c.y, w: o.w, r: o.r };
          });
          if (JSON.stringify(fl) !== JSON.stringify(t.flowers || [])) patch.flowers = fl;
        }
        if (f.chairs && (d.chair_id || null) !== (t.chair_id || null)) patch.chair_id = d.chair_id || null;
        patch.seat_layout = sameAsAuto(d) ? null : d.seat_layout.map(function (p) { return { s: p.s, f: Math.round(p.f * 1e4) / 1e4 }; });
      }
      if (admin) {
        var L = limits(d);
        if (d.w !== t.w) patch.w = d.w ? lim(d.w, L.minW, L.maxW) : null;
        if (f.h && d.h !== t.h) patch.h = d.h ? lim(d.h, L.minH, L.maxH) : null;
      }
      useRoom();
      var c = clamp(Object.assign({}, t, patch), t.x, t.y);
      if (c.x !== t.x || c.y !== t.y) { patch.x = c.x; patch.y = c.y; }

      // Invitados que cambian de silla, se sientan o se levantan.
      var moves = {}, moved = 0;
      if (table) {
        var v = occView();
        if (v.out.length && !confirm(v.out.length + " invitado(s) se quedarán sin silla. ¿Continuar?")) return;
        v.seats.forEach(function (id, i) {
          var g = id && byId(guests, id);
          if (g && (g.table_id !== t.id || g.seat !== i)) { moves[id] = i; moved++; }
        });
        seatedAt(t.id).forEach(function (g) { if (v.seats.indexOf(g.id) === -1) { moves[g.id] = null; moved++; } });
      }

      Object.assign(t, patch);
      Object.keys(moves).forEach(function (id) {
        var g = byId(guests, id);
        g.table_id = moves[id] == null ? null : t.id;
        g.seat = moves[id];
      });
      closeEditor();
      render();
      sb.from("wedding_tables").update(patch).eq("id", t.id).then(function (r) {
        if (r.error) return fail(r.error);
        if (!moved) return toast("Mesa guardada.");
        return sb.rpc("set_table_seats", { p_table: t.id, p_seats: moves }).then(function (r2) {
          if (r2.error) return fail(r2.error);
          guestsChanged();
          toast("Mesa guardada.");
        });
      });
    }

    if (dlg) {
      // Esc o clic fuera de la ventana (pulsado y soltado fuera): cerrar sin guardar.
      var downOutside = false;
      dlg.addEventListener("cancel", function (e) { e.preventDefault(); closeEditor(); closeRoom(); });
      dlg.addEventListener("pointerdown", function (e) { downOutside = e.target === dlg; });
      dlg.addEventListener("click", function (e) { if (e.target === dlg && downOutside) { closeEditor(); closeRoom(); } });
    }
    // La mesa de la ventana se vuelve a encajar si cambia el tamaño del recuadro.
    var editorRO = window.ResizeObserver ? new ResizeObserver(function () {
      if (ed && !ed.drag && ed.f.floor) drawEditorTable(occView());
    }) : null;

    // ---------- Ventana «Sillas de la boda» (superadmin) ----------
    // Una silla del catálogo para todas las mesas (o la de siempre). Las mesas que llevan otra
    // la conservan, salvo que se marque ponerles también esta.
    // Botones para elegir una silla: el primero (value "") es la opción sin silla propia.
    function chairPicker(first, value) {
      var box = el("div", { className: "plan__flowers plan__chairs", role: "radiogroup", "aria-label": "Sillas del catálogo" });
      [{ id: "", name: first.name, sub: first.sub, item: first.item }].concat(chairCat.map(function (c) {
        return { id: c.id, name: c.name, sub: (CHAIR_MODELS[chairStyle(c).model] || {}).label, item: c };
      })).forEach(function (o) {
        var on = (value || "") === o.id;
        box.appendChild(el("button", {
          type: "button", className: "plan__flower plan__chair" + (on ? " is-used" : ""), role: "radio", "aria-checked": String(on),
          "data-chair": o.id, title: o.name + (o.item && o.item.notes ? " · " + o.item.notes : "")
        }, [
          o.item && o.item.image_url ? flowerImg(o.item) : el("span", { className: "plan__chair-none" }, [chairSwatch(o.item)]),
          el("span", { text: o.name }),
          o.sub ? el("small", { text: o.sub }) : null
        ]));
      });
      return box;
    }
    function openChairs() {
      if (!dlg || !admin) return;
      closeEditor();
      var pick = wedding.chair_id && byId(chairCat, wedding.chair_id) ? wedding.chair_id : "";
      var others = tables.filter(function (t) { return isTable(t) && ownChair(t); });
      var picker = el("div");
      var all = el("input", { type: "checkbox" });
      var allRow = others.length ? el("label", { className: "check" }, [all, el("span", {
        text: "Ponerla también en " + (others.length === 1 ? "la mesa que lleva otra (" + tableName(others[0]) + ")" : "las " + others.length + " mesas que llevan otra")
      })]) : null;
      function draw() {
        picker.textContent = "";
        picker.appendChild(chairPicker({ name: "La de siempre", sub: "Sin elegir" }, pick));
      }
      var form = el("form", { className: "plan__dlg", novalidate: true }, [
        el("div", { className: "plan__dlg-head" }, [
          el("div", null, [el("h3", { id: "plan-chairs-title", text: "Sillas de la boda" }),
            el("p", { className: "plan__card-sub", text: "La que llevan todas las mesas. Si una mesa necesita otra, se cambia en su ventana («Editar mesa y sillas»)." })]),
          el("button", { type: "button", className: "plan__close", "data-dlg-close": "1", "aria-label": "Cerrar sin guardar", text: "×" })
        ]),
        el("div", { className: "plan__dlg-body" }, [
          el("div", { className: "plan__dlg-fields" }, [
            chairCat.length ? picker : el("p", { className: "plan__dlg-warn", text: "Aún no hay sillas en el catálogo: añádelas en el menú «Catálogo», pestaña «Sillas»." }),
            allRow
          ])
        ]),
        el("div", { className: "plan__dlg-actions" }, [
          el("span", { className: "plan__dlg-spacer" }),
          el("button", { type: "button", className: "btn btn--sm btn--ghost", "data-dlg-close": "1", text: "Cancelar" }),
          el("button", { type: "submit", className: "btn btn--sm", text: "Guardar" })
        ])
      ]);
      form.addEventListener("click", function (e) {
        if (e.target.closest("[data-dlg-close]")) return closeRoom();
        var b = e.target.closest("[data-chair]");
        if (b) { pick = b.getAttribute("data-chair"); draw(); var again = picker.querySelector('[data-chair="' + pick + '"]'); if (again) again.focus(); }
      });
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        closeRoom();
        saveChairs(pick || null, all.checked ? others : []);
      });
      draw();
      dlg.className = "plan__dialog plan__dialog--small";
      dlg.setAttribute("aria-labelledby", "plan-chairs-title");
      dlg.textContent = "";
      dlg.appendChild(form);
      roomOpen = true; // se cierra igual que la de medidas (closeRoom)
      dlg.showModal();
    }
    function saveChairs(id, clear) {
      if (id === (wedding.chair_id || null) && !clear.length) return;
      wedding.chair_id = id;
      clear.forEach(function (t) { t.chair_id = null; });
      render();
      var c = weddingChair();
      sb.from("weddings").update({ chair_id: id }).eq("id", wedding.id).then(function (r) {
        if (r.error) return fail(r.error);
        return Promise.all(clear.map(function (t) {
          return sb.from("wedding_tables").update({ chair_id: null }).eq("id", t.id);
        })).then(function (rs) {
          var bad = rs.filter(function (x) { return x.error; })[0];
          if (bad) return fail(bad.error);
          toast(c ? "Silla de la boda: " + c.name + "." : "Las mesas llevan la silla de siempre.");
        });
      });
    }
    if (admin) chairBtn.addEventListener("click", openChairs);

    // ---------- Ventana «Medidas del salón» (superadmin) ----------
    // Ancho y largo en metros. El salón no puede quedar más pequeño que el elemento más grande
    // (con sus sillas); al achicarlo, los elementos que se salen se meten dentro.
    function roomMinimum() {
      useRoom();
      var w = ROOM_MIN, h = ROOM_MIN;
      tables.forEach(function (t) {
        var f = footprint(t);
        w = Math.max(w, Math.ceil(f.l + f.r + 2 * MARGIN));
        h = Math.max(h, Math.ceil(f.t + f.b + 2 * MARGIN));
      });
      return { w: w, h: h };
    }
    function openRoom() {
      if (!dlg || !admin) return;
      closeEditor();
      var min = roomMinimum();
      var toM = function (u) { return Math.round(u * CM) / 100; };
      var mk = function (v, lo) { return el("input", { type: "number", min: toM(lo), max: toM(ROOM_MAX), step: 0.1, value: toM(v), inputmode: "decimal" }); };
      var iw = mk(roomW, min.w), ih = mk(roomH, min.h);
      var note = el("p", { className: "plan__card-sub", text:
        "Ancho: de izquierda a derecha en el plano. Largo: de arriba abajo. Entre 5 y 60 m" +
        (min.w > ROOM_MIN || min.h > ROOM_MIN ? "; con las mesas actuales, al menos " + metersShort(min.w) + " × " + metersShort(min.h) + " m." : ".") });
      var preview = el("p", { className: "plan__dlg-warn", role: "status" });
      var form = el("form", { className: "plan__dlg", novalidate: true }, [
        el("div", { className: "plan__dlg-head" }, [
          el("div", null, [el("h3", { id: "plan-room-title", text: "Medidas del salón" }),
            el("p", { className: "plan__card-sub", text: "El suelo de madera del plano, a escala." })]),
          el("button", { type: "button", className: "plan__close", "data-dlg-close": "1", "aria-label": "Cerrar sin guardar", text: "×" })
        ]),
        el("div", { className: "plan__dlg-body" }, [
          el("div", { className: "plan__dlg-fields" }, [
            el("div", { className: "plan__card-row" }, [field("Ancho (m)", iw), field("Largo (m)", ih)]),
            note,
            preview
          ])
        ]),
        el("div", { className: "plan__dlg-actions" }, [
          el("button", { type: "button", className: "plan__link", "data-room-default": "1", text: "Volver a 20 × 12,5 m" }),
          el("span", { className: "plan__dlg-spacer" }),
          el("button", { type: "button", className: "btn btn--sm btn--ghost", "data-dlg-close": "1", text: "Cancelar" }),
          el("button", { type: "submit", className: "btn btn--sm", text: "Guardar" })
        ])
      ]);
      function units(input) { return Math.round(Number(String(input.value).replace(",", ".")) * 100 / CM); }
      function check() {
        var w = units(iw), h = units(ih), msg = "";
        if (!(w >= min.w) || !(h >= min.h)) msg = "Como mínimo " + metersShort(min.w) + " × " + metersShort(min.h) + " m.";
        else if (w > ROOM_MAX || h > ROOM_MAX) msg = "Como máximo 60 × 60 m.";
        else if (w < roomW || h < roomH) {
          var out = tables.filter(function (t) {
            var f = footprint(t);
            return t.x + f.r + MARGIN > w || t.y + f.b + MARGIN > h;
          }).length;
          if (out) msg = out + (out === 1 ? " elemento queda fuera y se moverá" : " elementos quedan fuera y se moverán") + " hacia dentro.";
        }
        preview.textContent = msg;
        preview.hidden = !msg;
        return { w: w, h: h, ok: w >= min.w && h >= min.h && w <= ROOM_MAX && h <= ROOM_MAX };
      }
      [iw, ih].forEach(function (i) { i.addEventListener("input", check); });
      form.addEventListener("click", function (e) {
        if (e.target.closest("[data-dlg-close]")) return closeRoom();
        if (e.target.closest("[data-room-default]")) { iw.value = toM(ROOM_W); ih.value = toM(ROOM_H); check(); }
      });
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        var v = check();
        if (!v.ok) return (v.w >= min.w && v.w <= ROOM_MAX ? ih : iw).focus();
        closeRoom();
        saveRoom(v.w, v.h);
      });
      dlg.className = "plan__dialog plan__dialog--small";
      dlg.setAttribute("aria-labelledby", "plan-room-title");
      dlg.textContent = "";
      dlg.appendChild(form);
      roomOpen = true;
      check();
      dlg.showModal();
      iw.select();
    }
    var roomOpen = false;
    function closeRoom() {
      if (!roomOpen) return;
      roomOpen = false;
      if (dlg.open) dlg.close();
      dlg.textContent = "";
    }
    function saveRoom(w, h) {
      if (w === roomW && h === roomH) return;
      roomW = w; roomH = h;
      wedding.plan_w = w; wedding.plan_h = h;
      useRoom();
      // Lo que se sale del salón nuevo, hacia dentro.
      var moved = tables.filter(function (t) {
        var c = clamp(t, t.x, t.y);
        if (c.x === t.x && c.y === t.y) return false;
        t.x = c.x; t.y = c.y;
        return true;
      });
      render();
      sb.from("weddings").update({ plan_w: w, plan_h: h }).eq("id", wedding.id).then(function (r) {
        if (r.error) return fail(r.error);
        return Promise.all(moved.map(function (t) {
          return sb.from("wedding_tables").update({ x: t.x, y: t.y }).eq("id", t.id);
        })).then(function (rs) {
          var bad = rs.filter(function (x) { return x.error; })[0];
          if (bad) return fail(bad.error);
          toast("Salón de " + metersShort(w) + " × " + metersShort(h) + " m guardado." +
            (moved.length ? " " + moved.length + (moved.length === 1 ? " elemento movido" : " elementos movidos") + " hacia dentro." : ""));
        });
      });
    }
    if (admin) roomBtn.addEventListener("click", openRoom);

    // Arrastrar invitados (escritorio): desde la bandeja o desde una silla ocupada.
    root.addEventListener("dragstart", function (e) {
      var c = e.target.closest && e.target.closest("[data-guest]");
      if (ro || !c) return;
      e.dataTransfer.setData("text/plain", c.getAttribute("data-guest"));
      e.dataTransfer.effectAllowed = "move";
      floor.classList.add("is-picking");
    });
    root.addEventListener("dragend", function () { floor.classList.toggle("is-picking", !!selGuest); });
    stage.addEventListener("dragover", function (e) {
      var t = e.target.closest("[data-table]");
      stage.querySelectorAll(".is-over").forEach(function (n) { if (n !== t) n.classList.remove("is-over"); });
      if (t) { e.preventDefault(); t.classList.add("is-over"); }
    });
    stage.addEventListener("dragleave", function (e) {
      var t = e.target.closest("[data-table]");
      if (t && !t.contains(e.relatedTarget)) t.classList.remove("is-over");
    });
    stage.addEventListener("drop", function (e) {
      var t = e.target.closest("[data-table]");
      if (!t) return;
      e.preventDefault();
      var s = e.target.closest("[data-seat]");
      seatGuest(e.dataTransfer.getData("text/plain"), t.getAttribute("data-table"), s && !s.classList.contains("is-taken") ? Number(s.getAttribute("data-seat")) : null);
    });
    tray.addEventListener("dragover", function (e) { e.preventDefault(); tray.classList.add("is-over"); });
    tray.addEventListener("dragleave", function (e) { if (!tray.contains(e.relatedTarget)) tray.classList.remove("is-over"); });
    tray.addEventListener("drop", function (e) {
      e.preventDefault();
      tray.classList.remove("is-over");
      var g = byId(guests, e.dataTransfer.getData("text/plain"));
      if (g && g.table_id) unseat(g.id);
    });

    // Mover mesas con el puntero (ratón y táctil) y tocar mesas/sillas.
    // Con los tiradores (superadmin): cambiar el tamaño dejando fijo el lado / la esquina contraria.
    function resizeStep(d, dx, dy, free, keep) {
      var t = d.t, b = d.box0, L = limits(t);
      var hx = /e/.test(d.dir) ? "e" : /w/.test(d.dir) ? "w" : "", hy = /s/.test(d.dir) ? "s" : /n/.test(d.dir) ? "n" : "";
      var l = b.l, r = b.r, tp = b.t, bt = b.b, w0 = b.r - b.l, h0 = b.b - b.t;
      if (hx === "e") r = snapEdge(b.r + dx, "x", t, free);
      if (hx === "w") l = snapEdge(b.l + dx, "x", t, free);
      if (hy === "s") bt = snapEdge(b.b + dy, "y", t, free);
      if (hy === "n") tp = snapEdge(b.t + dy, "y", t, free);
      var w = r - l, h = bt - tp;
      if (t.kind === "redonda") {
        w = h = lim(hx && hy ? Math.max(w, h) : hx ? w : h, L.minW, L.maxW);
      } else {
        if (keep && hx && hy) { var f = Math.max(w / w0, h / h0); w = w0 * f; h = h0 * f; }
        w = lim(w, L.minW, L.maxW);
        h = lim(h, L.minH, L.maxH);
      }
      w = Math.round(w); h = Math.round(h);
      var cx = hx === "w" ? b.r - w / 2 : hx === "e" ? b.l + w / 2 : b.cx;
      var cy = hy === "n" ? b.b - h / 2 : hy === "s" ? b.t + h / 2 : b.cy;
      t.w = w;
      t.h = t.kind === "redonda" ? null : h;
      var c = clamp(t, cx, cy);
      t.x = c.x; t.y = c.y;
    }

    var drag = null;
    // Punto de la pantalla -> coordenadas del salón.
    function stagePoint(e) {
      var r = floor.getBoundingClientRect(), k = inv();
      return { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k };
    }
    // Sobre el suelo vacío: recuadro para seleccionar varias (con el dedo solo en modo «Seleccionar varias»,
    // para no impedir el desplazamiento de la página). Un toque sin arrastrar quita la selección.
    function startMarquee(e) {
      if (ro) return;
      var add = e.shiftKey || e.ctrlKey || e.metaKey || selecting;
      drag = {
        marquee: true, active: e.pointerType !== "touch" || selecting, sx: e.clientX, sy: e.clientY, p0: stagePoint(e),
        add: add, base: add ? selIds() : [], hits: [], moved: false
      };
      if (!drag.active) return;
      e.preventDefault();
      try { stage.setPointerCapture(e.pointerId); } catch (err) { /* sin captura también funciona */ }
    }
    function marqueeStep(e) {
      var a = drag.p0, p = stagePoint(e);
      var l = Math.min(a.x, p.x), r = Math.max(a.x, p.x), t = Math.min(a.y, p.y), b = Math.max(a.y, p.y);
      marqueeEl.style.left = l + "px";
      marqueeEl.style.top = t + "px";
      marqueeEl.style.width = r - l + "px";
      marqueeEl.style.height = b - t + "px";
      if (!marqueeEl.parentNode) stage.appendChild(marqueeEl);
      // Entra todo lo que el recuadro toque (contando las sillas).
      drag.hits = tables.filter(function (o) {
        var bx = boxOf(o, o.x, o.y);
        return bx.fr > l && bx.fl < r && bx.fb > t && bx.ft < b;
      }).map(function (o) { return o.id; });
      var on = drag.base.concat(drag.hits);
      stage.querySelectorAll("[data-table]").forEach(function (n) {
        n.classList.toggle("is-selected", on.indexOf(n.getAttribute("data-table")) !== -1);
      });
    }

    stage.addEventListener("pointerdown", function (e) {
      if (e.button !== 0) return;
      if (e.target.closest("[data-rotate]")) {
        // Tirador de girar. Con una sola mesa se puede arrastrar: el ángulo sigue al puntero.
        var one = selTable && byId(tables, selTable), sp = stagePoint(e);
        useRoom();
        drag = {
          rotate: true, sx: e.clientX, sy: e.clientY, moved: false, one: one || null,
          x: one ? one.x : 0, y: one ? one.y : 0, r0: one ? rotOf(one) : 0,
          a0: one ? Math.atan2(sp.y - one.y, sp.x - one.x) * 180 / Math.PI : 0
        };
        e.preventDefault();
        try { stage.setPointerCapture(e.pointerId); } catch (err) { /* sin captura también funciona */ }
        return;
      }
      var node = e.target.closest("[data-table]");
      if (!node) return startMarquee(e);
      if (e.target.closest(".pseat.is-taken")) return;
      var t = byId(tables, node.getAttribute("data-table"));
      useRoom();
      var scale = floor.clientWidth / STAGE_W;
      var handle = admin && e.target.closest("[data-handle]");
      drag = {
        t: t, node: node, sx: e.clientX, sy: e.clientY, x: t.x, y: t.y, w: t.w, h: t.h, scale: scale, moved: false, target: e.target,
        toggle: e.shiftKey || e.ctrlKey || e.metaKey || selecting
      };
      if (handle) {
        // El nodo se vuelve a pintar en cada paso: la captura va en el salón.
        drag.dir = handle.getAttribute("data-handle");
        drag.box0 = boxOf(t, t.x, t.y);
        e.preventDefault();
        try { stage.setPointerCapture(e.pointerId); } catch (err) { /* sin captura también funciona */ }
        return;
      }
      // Es una de varias seleccionadas: se mueven todas juntas.
      if (!ro && multi.length && isSel(t.id)) {
        drag.group = selList().map(function (o) {
          return { t: o, x0: o.x, y0: o.y, node: stage.querySelector('[data-table="' + o.id + '"]') };
        });
      }
      try { node.setPointerCapture(e.pointerId); } catch (err) { /* sin captura también funciona */ }
    });
    stage.addEventListener("pointermove", function (e) {
      if (!drag || ro) return;
      if (drag.marquee) {
        if (!drag.moved && Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) < 5) return;
        drag.moved = true;
        if (drag.active) marqueeStep(e);
        return;
      }
      if (drag.rotate) {
        if (!drag.moved && Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) < 5) return;
        var rt = drag.one;
        if (!rt) return; // varias: solo el clic (90°)
        drag.moved = true;
        var rp = stagePoint(e), step = e.altKey ? 1 : 15;
        var turn = Math.atan2(rp.y - drag.y, rp.x - drag.x) * 180 / Math.PI - drag.a0;
        rt.rot = rotOf({ rot: Math.round((drag.r0 + turn) / step) * step });
        var rc = clamp(rt, drag.x, drag.y);
        rt.x = rc.x; rt.y = rc.y;
        var rn = stage.querySelector('[data-table="' + rt.id + '"]');
        if (rn) redrawNode(rt, rn);
        rotEl.textContent = rt.rot + "°";
        rotEl.classList.add("is-turning");
        placeRotate();
        drawGuides(rt, true);
        return;
      }
      var dx = (e.clientX - drag.sx) / drag.scale, dy = (e.clientY - drag.sy) / drag.scale;
      if (!drag.moved && Math.abs(dx) + Math.abs(dy) < (drag.dir ? 1 : 5)) return;
      drag.moved = true;
      if (drag.dir) {
        resizeStep(drag, dx, dy, e.altKey, e.shiftKey);
        drag.node = redrawNode(drag.t, drag.node);
        drawGuides(drag.t);
        return;
      }
      if (drag.group) {
        // La que se arrastra encaja con las que no se mueven; las demás la siguen.
        moving = drag.group.map(function (o) { return o.t; });
        var gp = snapPos(drag.t, drag.x + dx, drag.y + dy, e.altKey);
        var gd = groupDelta(drag.group, gp.x - drag.x, gp.y - drag.y);
        drag.group.forEach(function (o) {
          var gs = size(o.t);
          o.t.x = o.x0 + gd.x; o.t.y = o.y0 + gd.y;
          if (!o.node) return;
          o.node.classList.add("is-dragging");
          o.node.style.left = o.t.x - gs.w / 2 + "px";
          o.node.style.top = o.t.y - gs.h / 2 + "px";
        });
        drawGuides(drag.t);
        placeRotate();
        return;
      }
      drag.node.classList.add("is-dragging");
      var p = snapPos(drag.t, drag.x + dx, drag.y + dy, e.altKey);
      var c = clamp(drag.t, p.x, p.y), s = size(drag.t);
      drag.t.x = c.x; drag.t.y = c.y;
      drag.node.style.left = c.x - s.w / 2 + "px";
      drag.node.style.top = c.y - s.h / 2 + "px";
      drawGuides(drag.t);
      placeRotate();
    });
    function endDrag() {
      if (!drag) return;
      var d = drag;
      drag = null;
      moving = null;
      if (d.marquee) {
        marqueeEl.remove();
        if (d.moved && !d.active) return; // era un desplazamiento de la página con el dedo
        var before = selIds().join();
        if (d.moved) setSel(d.base.concat(d.hits));
        else if (!d.add) setSel([]);
        if (d.moved) selGuest = null;
        if (d.moved || selIds().join() !== before) render();
        if (d.active) stage.focus({ preventScroll: true }); // para Supr, Esc y Ctrl + A
        return;
      }
      if (d.rotate) {
        stage.focus({ preventScroll: true });
        if (!d.moved) return rotateSel(90);
        if (d.one.rot !== d.r0 || d.one.x !== d.x || d.one.y !== d.y) return update("wedding_tables", d.one, { rot: d.one.rot, x: d.one.x, y: d.one.y });
        return placeRotate();
      }
      d.node.classList.remove("is-dragging");
      restGuides();
      if (d.dir) {
        if (d.moved && (d.t.w !== d.w || d.t.h !== d.h || d.t.x !== d.x || d.t.y !== d.y)) {
          update("wedding_tables", d.t, { w: d.t.w, h: d.t.h, x: d.t.x, y: d.t.y }, "Tamaño guardado.");
        }
        return;
      }
      if (d.moved) {
        if (d.group) {
          d.group.forEach(function (o) { if (o.node) o.node.classList.remove("is-dragging"); });
          return saveMoves(d.group);
        }
        if (d.t.x !== d.x || d.t.y !== d.y) update("wedding_tables", d.t, { x: d.t.x, y: d.t.y });
        return;
      }
      // Ha sido un toque, no un arrastre.
      var s = d.target.closest("[data-seat]");
      if (selGuest && !ro) return seatGuest(selGuest, d.t.id, s ? Number(s.getAttribute("data-seat")) : null);
      selGuest = null;
      // Mayús / Ctrl / ⌘ + clic (o el modo «Seleccionar varias»): añadir a la selección o quitar de ella.
      if (!ro && d.toggle) {
        lastTap = null;
        toggleSel(d.t.id);
        return render();
      }
      // Doble clic / doble toque: abrir la ventana para editarlo y colocar sus sillas.
      // (A mano: el primer toque vuelve a pintar la mesa y el navegador no ve el doble clic.)
      var now = Date.now();
      if (!ro && lastTap && lastTap.id === d.t.id && now - lastTap.at < 450) {
        lastTap = null;
        setSel([d.t.id]);
        render();
        return openEditor(d.t.id);
      }
      lastTap = { id: d.t.id, at: now };
      // Con varias seleccionadas, un toque se queda solo con esa; si no, la selecciona o la suelta.
      setSel(multi.length || selTable !== d.t.id ? [d.t.id] : []);
      render();
    }
    var lastTap = null;
    // Tras soltar, el foco vuelve a la mesa (se ha vuelto a pintar) para que sigan valiendo flechas, Supr y Esc.
    stage.addEventListener("pointerup", function () {
      var id = drag && drag.t && drag.t.id;
      endDrag();
      var again = id && !(dlg && dlg.open) && stage.querySelector('[data-table="' + id + '"]');
      if (again) again.focus({ preventScroll: true });
    });
    stage.addEventListener("pointercancel", function () {
      if (!drag) return;
      var d = drag;
      drag = null;
      moving = null;
      marqueeEl.remove();
      if (d.group) d.group.forEach(function (o) { o.t.x = o.x0; o.t.y = o.y0; });
      else if (d.rotate) { if (d.one) Object.assign(d.one, { x: d.x, y: d.y, rot: d.r0 }); }
      else if (d.t) Object.assign(d.t, { x: d.x, y: d.y, w: d.w, h: d.h });
      renderFloor();
    });

    // Tocar a un invitado ya sentado: abrir su ficha.
    stage.addEventListener("click", function (e) {
      var s = e.target.closest(".pseat.is-taken");
      if (!s) return;
      var id = s.getAttribute("data-guest");
      // Con otra persona seleccionada: sentarla en esa mesa (en la primera silla libre).
      if (selGuest && selGuest !== id && !ro) return seatGuest(selGuest, s.closest("[data-table]").getAttribute("data-table"), null);
      selGuest = selGuest === id ? null : id;
      setSel([]);
      render();
    });
    // Flechas: mover el elemento con foco de 1 en 1 (Mayús: 10; con retícula, de casilla en casilla).
    var ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    var nudgeTimer = null, nudged = null;
    function saveNudge() {
      clearTimeout(nudgeTimer);
      var n = nudged;
      nudged = null;
      restGuides();
      if (!n) return;
      var fid = stage.contains(document.activeElement) && document.activeElement.getAttribute("data-table");
      saveMoves(n.list);
      var again = fid && stage.querySelector('[data-table="' + fid + '"]');
      if (again) again.focus();
    }
    stage.addEventListener("keydown", function (e) {
      var node = e.target.closest("[data-table]");
      // Atajos de la selección: Esc la suelta, Ctrl / ⌘ + A las coge todas, Supr las elimina.
      if (!ro && e.key === "Escape" && selIds().length) { setSel([]); return render(); }
      if (!ro && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a" && tables.length) {
        e.preventDefault();
        selGuest = null;
        setSel(tables.map(function (o) { return o.id; }));
        render();
        return stage.focus({ preventScroll: true });
      }
      if (!ro && (e.key === "Delete" || e.key === "Backspace") && selIds().length) {
        e.preventDefault();
        return void deleteTables(selList());
      }
      if (!ro && e.key.toLowerCase() === "r" && !e.ctrlKey && !e.metaKey && !e.altKey && selIds().length) {
        e.preventDefault();
        rotateSel(e.shiftKey ? -90 : 90); // R gira; Mayús + R, al revés
        return stage.focus({ preventScroll: true });
      }
      if (node && !ro && ARROWS[e.key]) {
        e.preventDefault();
        var t = byId(tables, node.getAttribute("data-table")), a = ARROWS[e.key];
        if (!t) return;
        useRoom();
        // Si es una de varias seleccionadas, se mueven todas.
        var group = multi.length && isSel(t.id) ? selList() : [t];
        var key = group.map(function (o) { return o.id; }).join();
        if (!nudged || nudged.key !== key) {
          saveNudge();
          nudged = { key: key, list: group.map(function (o) { return { t: o, x0: o.x, y0: o.y }; }) };
        }
        var nx = t.x, ny = t.y;
        if (grid && !e.shiftKey) {
          nx = a[0] ? (Math.round(t.x / GRID) + a[0]) * GRID : t.x;
          ny = a[1] ? (Math.round(t.y / GRID) + a[1]) * GRID : t.y;
        } else {
          var step = e.shiftKey ? 10 : 1;
          nx += a[0] * step; ny += a[1] * step;
        }
        // Cada una se mueve lo mismo, sin que ninguna se salga del salón.
        var now = group.map(function (o) { return { t: o, x0: o.x, y0: o.y }; });
        var gd = groupDelta(now, nx - t.x, ny - t.y);
        var focus = null;
        group.forEach(function (o) {
          o.x += gd.x; o.y += gd.y;
          var n = o === t ? node : stage.querySelector('[data-table="' + o.id + '"]');
          if (n) n = redrawNode(o, n);
          if (o === t) focus = n;
        });
        if (focus) focus.focus();
        moving = group.length > 1 ? group : null;
        drawGuides(t);
        moving = null;
        placeRotate();
        clearTimeout(nudgeTimer);
        nudgeTimer = setTimeout(saveNudge, 600);
        return;
      }
      if (!node || (e.key !== "Enter" && e.key !== " ")) return;
      e.preventDefault();
      var id = node.getAttribute("data-table");
      if (selGuest && !ro) return seatGuest(selGuest, id, null);
      selGuest = null;
      if (!ro && (e.shiftKey || e.ctrlKey || e.metaKey || selecting)) toggleSel(id);
      else setSel(multi.length || selTable !== id ? [id] : []);
      render();
    });

    fillSideSelects();
    showGroupInputs();
    render();
    load();

    return {
      setWedding: function (w) {
        if (!("chair_id" in w)) w.chair_id = wedding.chair_id; // desde admin llega sin ella
        wedding = w;
        if (w.plan_w != null) { roomW = roomSize(w.plan_w, roomW); roomH = roomSize(w.plan_h, roomH); }
        fillSideSelects();
        render();
      },
      reload: load
    };
  }

  window.LAmore.seating = { plan: seatingPlan, CHAIR_MODELS: CHAIR_MODELS, CHAIRS_READY: CHAIRS_READY, chairStyle: chairStyle };
})();
