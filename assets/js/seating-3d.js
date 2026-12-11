/* ==========================================================
   Salón en 3D: el mismo plano de mesas, levantado en volumen.
   - Lo abre el botón «Ver en 3D» del plan de mesas (seating-plan.js), que le pasa
     lo que hay en el salón ya medido: { roomW, roomH, unit, names, items, edit }.
     Cada item: { id, kind, name, x, y, w, h, rot, foot, chairs, chair, plates, flowers } en
     unidades del plano (unit = metros por unidad; foot = lo que ocupa con sus sillas).
     chair = { model, color } de la silla de esa mesa (modelos: CHAIR_MODELS de
     seating-plan.js) o null: la de siempre, una Chiavari dorada.
   - Se gira arrastrando, se acerca con la rueda o el pellizco y se desplaza con el
     botón derecho o dos dedos. Vistas: general, desde arriba y a pie. Luz de noche o de día.
   - «Mover mesas» (solo si llega data.edit, es decir, donde el plano se puede editar):
     se arrastra cada mesa o elemento por el suelo y «Girar 90°» (o la tecla R) gira el
     que está marcado. Los límites y el guardado son los del plano: data.edit.clamp,
     .move y .rotate. Aquí no se lee ni se guarda nada más.
   - three.js se descarga la primera vez que se abre (no pesa en el resto del panel).
   - Los muebles son cajas, cilindros y esferas repetidos (una sola malla por forma y
     material), y los manteles una falda con pliegues: aguanta cientos de sillas.
   - Las flores de cada mesa son su foto recortada, de pie y siempre de cara a la cámara.
   ========================================================== */
(function () {
  var NS = window.LAmore = window.LAmore || {};
  var CDN = "https://cdn.jsdelivr.net/npm/three@0.170.0/";
  var libs = null;
  function loadLibs() {
    if (!libs) {
      libs = Promise.all([
        import(CDN + "+esm"),
        import(CDN + "examples/jsm/controls/OrbitControls.js/+esm"),
        import(CDN + "examples/jsm/environments/RoomEnvironment.js/+esm")
      ]).catch(function (err) { libs = null; throw err; });
    }
    return libs;
  }

  function h(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") n.textContent = attrs[k];
      else if (k === "className") n.className = attrs[k];
      else n.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }

  var WALL = 4.2, TABLE = 0.75; // alto de las paredes y de las mesas, en metros
  var C = {
    cloth: 0xfbf9f5, wood: 0xc9a45c, cushion: 0xf3ecdf, plate: 0xffffff, navy: 0x24365e, navyDark: 0x1a2747,
    ivory: 0xf1ebe1, dark: 0x2b2a30, bar: 0x4b3527, stone: 0xe9e3d9, pot: 0xc9ccd2, green: 0x4d7a48, green2: 0x6a9a55,
    green3: 0x3b6540, blush: 0xe6c7c9, gold: 0xc9a96e, white: 0xffffff, trunk: 0x6b4a32, steel: 0xd9dbe0,
    warm: 0xffd9a0, flame: 0xffe9b8, accent: 0xb5838d
  };
  // Alto de la caja con la que se «coge» cada elemento al moverlo.
  var GRAB = { redonda: 1, rectangular: 1, coctel: 1.25, buffet: 1.2, barra: 1.4, pista: 0.12, escenario: 3.6, entrada: 2.7, planta: 2.2, lounge: 0.9, photocall: 2.3 };

  function buildScene(T, OrbitControls, RoomEnvironment, canvas, view, data, onSelect) {
    var U = data.unit, W = data.roomW * U, D = data.roomH * U, span = Math.max(W, D);
    var Y = new T.Vector3(0, 1, 0), tmpM = new T.Matrix4();
    var names = data.names.join(" & ") || "L'Amore";
    var disposables = [];
    function keep(x) { disposables.push(x); return x; }

    var renderer = new T.WebGLRenderer({ canvas: canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    renderer.toneMapping = T.ACESFilmicToneMapping;

    var scene = new T.Scene();
    var farR = span * 3 + 20;
    var camera = new T.PerspectiveCamera(40, 1, 0.1, farR * 3);
    // Reflejos suaves (copas, dorados, suelo): un entorno neutro de estudio.
    var pmrem = new T.PMREMGenerator(renderer), envScene = new RoomEnvironment();
    scene.environment = keep(pmrem.fromScene(envScene, 0.04).texture);
    pmrem.dispose();
    envScene.traverse(function (n) { if (n.geometry) n.geometry.dispose(); if (n.material) n.material.dispose(); });

    // ---------- Texturas dibujadas aquí mismo ----------
    function canvasTex(w, hh, draw) {
      var c = document.createElement("canvas");
      c.width = w; c.height = hh;
      draw(c.getContext("2d"), w, hh);
      var t = keep(new T.CanvasTexture(c));
      t.colorSpace = T.SRGBColorSpace;
      t.anisotropy = renderer.capabilities.getMaxAnisotropy();
      return t;
    }
    function rng(seed) { return function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; }
    // Suelo de madera: tablas de 20 cm, con las juntas a tresbolillo (la textura cubre 4 x 4 m).
    var woodTex = canvasTex(1024, 1024, function (g, w, hh) {
      var rows = 20, rh = hh / rows, rnd = rng(7);
      for (var r = 0; r < rows; r++) {
        var x = -rnd() * 300;
        while (x < w) {
          var len = 260 + rnd() * 240, l = 50 + rnd() * 10;
          g.fillStyle = "hsl(29, 38%, " + l + "%)";
          g.fillRect(x, r * rh, len, rh);
          g.fillStyle = "rgba(70, 40, 15, .06)";
          for (var k = 0; k < 5; k++) g.fillRect(x, r * rh + rnd() * rh, len, 1);
          g.fillStyle = "rgba(60, 35, 15, .35)";
          g.fillRect(x + len - 1.5, r * rh, 1.5, rh);
          x += len;
        }
        g.fillStyle = "rgba(60, 35, 15, .3)";
        g.fillRect(0, r * rh, w, 1.5);
      }
    });
    woodTex.wrapS = woodTex.wrapT = T.RepeatWrapping;
    woodTex.repeat.set(W / 4, D / 4);
    // Pista de baile: damero de 50 cm.
    var checkTex = canvasTex(64, 64, function (g) {
      g.fillStyle = "#f7f2e9"; g.fillRect(0, 0, 64, 64);
      g.fillStyle = "#d8cbb6"; g.fillRect(0, 0, 32, 32); g.fillRect(32, 32, 32, 32);
    });
    checkTex.wrapS = checkTex.wrapT = T.RepeatWrapping;
    checkTex.magFilter = T.NearestFilter;
    // Resplandor redondo (velas, bombillas) y columna de luz (focos de pared).
    var glowTex = canvasTex(64, 64, function (g) {
      var r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.25, "rgba(255,255,255,.45)"); r.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    });
    var beamTex = canvasTex(64, 256, function (g, w, hh) {
      var v = g.createLinearGradient(0, hh, 0, 0);
      v.addColorStop(0, "rgba(255,255,255,.95)"); v.addColorStop(0.35, "rgba(255,255,255,.35)"); v.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = v; g.fillRect(0, 0, w, hh);
      var side = g.createLinearGradient(0, 0, w, 0);
      side.addColorStop(0, "rgba(0,0,0,1)"); side.addColorStop(0.5, "rgba(0,0,0,0)"); side.addColorStop(1, "rgba(0,0,0,1)");
      g.globalCompositeOperation = "destination-out";
      g.fillStyle = side; g.fillRect(0, 0, w, hh);
    });

    function std(color, rough, extra) {
      return keep(new T.MeshStandardMaterial(Object.assign({ color: color, roughness: rough == null ? 0.85 : rough }, extra || {})));
    }

    // ---------- Formas repetidas: una malla por forma y material, con el color de cada pieza ----------
    function mat4(px, py, pz, ry, sx, sy, sz) {
      return new T.Matrix4().compose(new T.Vector3(px, py, pz), new T.Quaternion().setFromAxisAngle(Y, ry || 0), new T.Vector3(sx, sy, sz));
    }
    // Cada pieza guarda de quién es (o) y dónde va respecto a su dueño (m): al mover el dueño se recoloca.
    function batch(geo, material, shadows) {
      var list = [], mesh = null;
      keep(geo);
      var api = {
        add: function (o, m, color) { list.push({ o: o, m: m, c: color }); },
        build: function () {
          if (!list.length) return;
          mesh = new T.InstancedMesh(geo, material, list.length);
          var col = new T.Color();
          list.forEach(function (it, i) {
            mesh.setMatrixAt(i, tmpM.multiplyMatrices(it.o.P, it.m));
            mesh.setColorAt(i, col.set(it.c));
            it.o.inst.push([api, i, it.m]);
          });
          mesh.castShadow = mesh.receiveShadow = shadows !== false;
          mesh.frustumCulled = false;
          scene.add(mesh);
        },
        set: function (i, m) { mesh.setMatrixAt(i, m); mesh.instanceMatrix.needsUpdate = true; }
      };
      return api;
    }
    var unitBox = new T.BoxGeometry(1, 1, 1), unitCyl = new T.CylinderGeometry(1, 1, 1, 24), unitBall = new T.IcosahedronGeometry(1, 2);
    var boxes = batch(unitBox, std(0xffffff, 0.8));
    var gilt = batch(unitBox.clone(), std(0xffffff, 0.38, { metalness: 0.55 }));                 // sillas y remates dorados
    var cyls = batch(unitCyl, std(0xffffff, 0.6));
    var mcyls = batch(unitCyl.clone(), std(0xffffff, 0.3, { metalness: 0.7 }));                   // bajoplatos, macetas, pies de copa
    var balls = batch(unitBall, std(0xffffff, 0.9));
    var glass = batch(new T.CylinderGeometry(1, 0.7, 1, 14), std(0xffffff, 0.05, { transparent: true, opacity: 0.32, depthWrite: false }), false);
    var litMat = keep(new T.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
    var lit = batch(unitBox.clone(), litMat, false);                                                // tiras de luz
    var bulbs = batch(new T.IcosahedronGeometry(1, 1), litMat, false);                              // bombillas y llamas
    var clear = batch(unitBox.clone(), std(0xffffff, 0.05, { transparent: true, opacity: 0.5, depthWrite: false }), false); // sillas acrílicas

    // F = { o: dueño, M: sitio dentro de su dueño }. sub() entra en una pieza (una silla, un sofá).
    function sub(F, px, py, pz, ry) { return { o: F.o, M: F.M.clone().multiply(mat4(px, py, pz, ry, 1, 1, 1)) }; }
    function put(b, F, m, color) { b.add(F.o, F.M.clone().multiply(m), color); }
    function box(F, sx, sy, sz, px, y0, pz, color, ry, b) { put(b || boxes, F, mat4(px, y0 + sy / 2, pz, ry, sx, sy, sz), color); }
    function cyl(F, r, hh, px, y0, pz, color, b) { put(b || cyls, F, mat4(px, y0 + hh / 2, pz, 0, r, hh, r), color); }
    function ball(F, r, px, py, pz, color, squash, b) { put(b || balls, F, mat4(px, py, pz, 0, r, r * (squash || 1), r), color); }

    // Resplandores: solo se ven de noche.
    var glows = [], glowMats = {};
    function glow(o, x, y, z, size, color) {
      var m = glowMats[color] || (glowMats[color] = keep(new T.SpriteMaterial({
        map: glowTex, color: color, opacity: 0.7, blending: T.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false
      })));
      var sp = new T.Sprite(m);
      sp.scale.set(size, size, 1);
      sp.position.set(x, y, z);
      o.group.add(sp);
      glows.push(sp);
    }

    // ---------- Manteles: tablero y falda con pliegues hasta el suelo ----------
    function circlePts(r) {
      var out = [], n = Math.max(48, Math.round(r * 90));
      for (var i = 0; i < n; i++) {
        var a = i / n * Math.PI * 2;
        out.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, nx: Math.cos(a), nz: Math.sin(a) });
      }
      return out;
    }
    function rectPts(w, d) {
      var c = Math.min(0.05, w / 4, d / 4), out = [], step = 0.07;
      var corners = [[w / 2 - c, d / 2 - c, 0], [-w / 2 + c, d / 2 - c, 1], [-w / 2 + c, -d / 2 + c, 2], [w / 2 - c, -d / 2 + c, 3]];
      corners.forEach(function (k, i) {
        for (var j = 0; j <= 4; j++) {
          var a = (k[2] + j / 4) * Math.PI / 2;
          out.push({ x: k[0] + Math.cos(a) * c, z: k[1] + Math.sin(a) * c, nx: Math.cos(a), nz: Math.sin(a) });
        }
        var p = out[out.length - 1], nk = corners[(i + 1) % 4], a2 = (k[2] + 1) * Math.PI / 2;
        var q = { x: nk[0] + Math.cos(a2) * c, z: nk[1] + Math.sin(a2) * c };
        var len = Math.hypot(q.x - p.x, q.z - p.z), n = Math.floor(len / step);
        for (j = 1; j < n; j++) out.push({ x: p.x + (q.x - p.x) * j / n, z: p.z + (q.z - p.z) * j / n, nx: p.nx, nz: p.nz });
      });
      return out;
    }
    function cloth(o, pts, height, material, flare) {
      var n = pts.length, rows = 6, pos = [], idx = [], per = 0, s = [], i, j;
      for (i = 0; i < n; i++) { s.push(per); var q = pts[(i + 1) % n]; per += Math.hypot(q.x - pts[i].x, q.z - pts[i].z); }
      var freq = Math.PI * 2 * Math.max(6, Math.round(per / 0.3)) / per;
      // Tablero (abanico desde el centro)
      pos.push(0, height, 0);
      for (i = 0; i < n; i++) pos.push(pts[i].x, height, pts[i].z);
      for (i = 0; i < n; i++) idx.push(0, 1 + (i + 1) % n, 1 + i);
      // Falda: cae abriéndose un poco y ondulando cada vez más hacia el suelo
      var base = n + 1;
      for (j = 0; j <= rows; j++) {
        var t = j / rows;
        for (i = 0; i < n; i++) {
          var off = flare * t + 0.022 * t * (1 + Math.sin(s[i] * freq)) + 0.008 * t * Math.sin(s[i] * freq * 2.3 + 1);
          pos.push(pts[i].x + pts[i].nx * off, height * (1 - t), pts[i].z + pts[i].nz * off);
        }
      }
      for (j = 0; j < rows; j++) for (i = 0; i < n; i++) {
        var a = base + j * n + i, b = base + j * n + (i + 1) % n, c = a + n, d = b + n;
        idx.push(a, b, c, b, d, c);
      }
      var geo = keep(new T.BufferGeometry());
      geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      var mesh = new T.Mesh(geo, material);
      mesh.castShadow = mesh.receiveShadow = true;
      o.group.add(mesh);
    }
    var clothMat = std(C.cloth, 0.95, { side: T.DoubleSide });
    var navyMat = std(C.navy, 0.9, { side: T.DoubleSide });

    // ---------- Muebles ----------
    // Pieza girada sobre el eje X o Z (respaldos en X, medallones): b, eje, ángulo, medidas, centro.
    var AX_X = new T.Vector3(1, 0, 0), AX_Z = new T.Vector3(0, 0, 1);
    function turned(F, b, axis, ang, sx, sy, sz, px, py, pz, color) {
      put(b, F, new T.Matrix4().compose(new T.Vector3(px, py, pz), new T.Quaternion().setFromAxisAngle(axis, ang), new T.Vector3(sx, sy, sz)), color);
    }
    // Óvalo de pie, de cara a la mesa (un cilindro aplanado): ancho w, alto h, grosor g.
    function oval(F, b, w, h, g, px, py, pz, color) { turned(F, b, AX_X, Math.PI / 2, w / 2, g, h / 2, px, py, pz, color); }
    function legs(F, b, t, hh, k, color) { // cuatro patas cuadradas de grosor t
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (q) { box(F, t, hh, t, q[0] * k, 0, q[1] * k, color, 0, b); });
    }

    // Sillas, mirando a su mesa (el respaldo, hacia -z). Una por modelo (CHAIR_MODELS de seating-plan.js).
    var CHAIRS = {
      // Chiavari / Tiffany: dorada (o del color elegido, con brillo), cojín y respaldo de travesaños.
      chiavari: function (M, col) {
        box(M, 0.40, 0.03, 0.40, 0, 0.43, 0, col, 0, gilt);
        box(M, 0.37, 0.045, 0.37, 0, 0.46, 0, C.cushion);
        legs(M, gilt, 0.028, 0.43, 0.178, col);
        [-1, 1].forEach(function (k) { // travesaños entre las patas
          box(M, 0.012, 0.012, 0.34, k * 0.178, 0.2, 0, col, 0, gilt);
          box(M, 0.34, 0.012, 0.012, 0, 0.2, k * 0.178, col, 0, gilt);
        });
        [-1, 1].forEach(function (k) { box(M, 0.028, 0.47, 0.028, k * 0.178, 0.46, -0.185, col, 0, gilt); });
        box(M, 0.41, 0.05, 0.03, 0, 0.90, -0.185, col, 0, gilt);
        box(M, 0.34, 0.022, 0.02, 0, 0.80, -0.185, col, 0, gilt);
        box(M, 0.34, 0.022, 0.02, 0, 0.60, -0.185, col, 0, gilt);
        [-0.12, -0.06, 0, 0.06, 0.12].forEach(function (x) { box(M, 0.014, 0.18, 0.014, x, 0.62, -0.185, col, 0, gilt); });
      },
      // Crossback: madera mate, asiento de lino y respaldo con una X.
      crossback: function (M, col) {
        box(M, 0.43, 0.04, 0.42, 0, 0.41, 0, col);
        box(M, 0.38, 0.03, 0.37, 0, 0.45, 0.01, C.ivory);
        legs(M, boxes, 0.036, 0.41, 0.19, col);
        box(M, 0.36, 0.02, 0.02, 0, 0.15, 0.19, col);
        box(M, 0.36, 0.02, 0.02, 0, 0.15, -0.19, col);
        [-1, 1].forEach(function (k) { box(M, 0.036, 0.46, 0.036, k * 0.19, 0.45, -0.19, col); });
        box(M, 0.42, 0.06, 0.03, 0, 0.84, -0.19, col);
        box(M, 0.36, 0.025, 0.025, 0, 0.50, -0.19, col);
        [-1, 1].forEach(function (k) { turned(M, boxes, AX_Z, k * Math.atan2(0.34, 0.31), 0.024, 0.44, 0.022, 0, 0.67, -0.19, col); });
      },
      // Bistró / Thonet: asiento redondo y madera curvada.
      thonet: function (M, col) {
        cyl(M, 0.215, 0.035, 0, 0.43, 0.01, col);
        cyl(M, 0.2, 0.012, 0, 0.465, 0.01, C.bar);
        [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (q) { cyl(M, 0.014, 0.43, q[0] * 0.14, 0, q[1] * 0.14 + 0.01, col); });
        [-1, 1].forEach(function (k) { // aro entre las patas
          box(M, 0.012, 0.012, 0.28, k * 0.14, 0.2, 0.01, col);
          box(M, 0.28, 0.012, 0.012, 0, 0.2, k * 0.14 + 0.01, col);
        });
        [-1, 1].forEach(function (k) { cyl(M, 0.014, 0.42, k * 0.15, 0.46, -0.17, col); });
        oval(M, boxes, 0.36, 0.08, 0.02, 0, 0.85, -0.17, col);
        oval(M, boxes, 0.30, 0.05, 0.016, 0, 0.68, -0.17, col);
      },
      // Medallón / Luis XV: marco claro, asiento tapizado y respaldo ovalado (el color es la tapicería).
      medallon: function (M, col) {
        var frame = 0xf4efe6;
        box(M, 0.46, 0.05, 0.44, 0, 0.38, 0, frame, 0, gilt);
        box(M, 0.44, 0.07, 0.42, 0, 0.43, 0.005, col);
        legs(M, gilt, 0.032, 0.38, 0.2, frame);
        [-1, 1].forEach(function (k) { box(M, 0.032, 0.30, 0.032, k * 0.19, 0.43, -0.2, frame, 0, gilt); });
        oval(M, cyls, 0.40, 0.50, 0.035, 0, 0.78, -0.205, frame);
        oval(M, cyls, 0.34, 0.43, 0.05, 0, 0.78, -0.2, col);
      },
      // Acrílica transparente (Ghost): todo de metacrilato, del tono elegido.
      ghost: function (M, col) {
        box(M, 0.42, 0.035, 0.40, 0, 0.43, 0, col, 0, clear);
        legs(M, clear, 0.04, 0.43, 0.18, col);
        box(M, 0.42, 0.40, 0.03, 0, 0.465, -0.19, col, 0, clear);
        oval(M, clear, 0.30, 0.16, 0.031, 0, 0.865, -0.19, col);
      },
      // Plegable: asiento y respaldo planos sobre tubos finos.
      plegable: function (M, col) {
        box(M, 0.42, 0.03, 0.40, 0, 0.44, 0.01, col);
        legs(M, gilt, 0.02, 0.44, 0.19, 0xb9bcc2);
        [-1, 1].forEach(function (k) { box(M, 0.02, 0.40, 0.02, k * 0.19, 0.44, -0.19, 0xb9bcc2, 0, gilt); });
        box(M, 0.40, 0.17, 0.025, 0, 0.66, -0.19, col);
        box(M, 0.36, 0.015, 0.015, 0, 0.12, 0.19, 0xb9bcc2, 0, gilt);
        box(M, 0.36, 0.015, 0.015, 0, 0.12, -0.19, 0xb9bcc2, 0, gilt);
      }
    };
    function chair(F, c, style) {
      var M = sub(F, c.x * U, 0, c.y * U, -c.rot * Math.PI / 180);
      var model = style && CHAIRS[style.model] ? style.model : "chiavari";
      CHAIRS[model](M, style && style.color ? new T.Color(style.color).getHex() : C.wood);
    }
    // Cubierto: bajoplato dorado, plato, servilleta, tenedor, cuchillo y copa, de cara a su silla.
    function setting(F, p) {
      var M = sub(F, p.x * U, TABLE, p.y * U, -p.rot * Math.PI / 180);
      cyl(M, 0.15, 0.008, 0, 0.002, 0, C.gold, mcyls);
      cyl(M, 0.12, 0.012, 0, 0.01, 0, C.plate);
      box(M, 0.07, 0.014, 0.15, 0, 0.022, 0, C.blush);
      box(M, 0.014, 0.004, 0.17, 0.19, 0.002, 0, C.steel, 0, gilt);
      box(M, 0.016, 0.004, 0.19, -0.19, 0.002, 0, C.steel, 0, gilt);
      cyl(M, 0.03, 0.004, -0.15, 0.002, 0.16, C.steel, mcyls);
      cyl(M, 0.004, 0.08, -0.15, 0.004, 0.16, C.steel, mcyls);
      put(glass, M, mat4(-0.15, 0.13, 0.16, 0, 0.036, 0.09, 0.036), C.white);
    }
    function candle(F, x, z) {
      put(glass, F, mat4(x, TABLE + 0.045, z, 0, 0.04, 0.09, 0.04), C.white);
      cyl(F, 0.022, 0.05, x, TABLE + 0.002, z, C.ivory);
      ball(F, 0.011, x, TABLE + 0.068, z, C.flame, 1.6, bulbs);
      glow(F.o, x, TABLE + 0.08, z, 0.3, 0xffb45e);
    }
    function bouquet(F, x, y0, z, r) {
      ball(F, r, x, y0 + r * 0.9, z, C.green, 0.85);
      [[0.5, 0.5, 0.3], [-0.5, 0.6, 0.2], [0, 0.75, -0.5], [0.1, 0.9, 0.2], [-0.3, 0.45, -0.4], [0.45, 0.6, -0.35], [-0.1, 0.5, 0.55], [-0.55, 0.3, -0.1]].forEach(function (k, i) {
        ball(F, r * 0.42, x + k[0] * r, y0 + r * 0.9 + k[1] * r * 0.8, z + k[2] * r, i % 3 ? C.white : C.blush);
      });
    }
    function plant(F, r) {
      cyl(F, r * 0.44, r * 1.1, 0, 0, 0, C.pot, mcyls);
      cyl(F, r * 0.4, r * 0.04, 0, r * 1.1, 0, 0x3a2c22);
      cyl(F, r * 0.05, r * 1.0, 0, r * 1.1, 0, C.trunk);
      var rnd = rng(Math.round(Math.abs(F.o.P.elements[12] * 31 + F.o.P.elements[14] * 17)) + 3);
      for (var i = 0; i < 16; i++) {
        var a = i * 2.4, lvl = i / 16, rad = (0.2 + 0.5 * Math.sin(lvl * Math.PI)) * r;
        ball(F, r * (0.26 + rnd() * 0.16), Math.cos(a) * rad, r * (1.75 + lvl * 1.7), Math.sin(a) * rad, [C.green, C.green2, C.green3][i % 3], 1.25);
      }
      glow(F.o, 0, r * 1.3, 0, r * 3.4, 0x6f8fff);
    }
    // Sofá de largo len mirando hacia +z (ry lo gira), con cojines.
    function sofa(F, len, x, z, ry) {
      var M = sub(F, x, 0, z, ry);
      box(M, len - 0.1, 0.07, 0.7, 0, 0, 0, C.wood, 0, gilt);
      box(M, len, 0.32, 0.8, 0, 0.07, 0, C.ivory);
      box(M, len, 0.42, 0.2, 0, 0.39, -0.3, C.ivory);
      [-1, 1].forEach(function (k) { box(M, 0.16, 0.5, 0.8, k * (len / 2 - 0.08), 0.07, 0, C.ivory); });
      var n = Math.max(1, Math.round((len - 0.4) / 0.7));
      for (var i = 0; i < n; i++) {
        var sx = (i + 0.5) / n * (len - 0.5) - (len - 0.5) / 2;
        box(M, (len - 0.36) / n - 0.02, 0.1, 0.56, sx, 0.39, 0.08, 0xf7f2ea);
        box(M, 0.36, 0.3, 0.12, sx, 0.47, -0.14, C.navy, 0.12 * (i % 2 ? 1 : -1));
      }
    }
    var labels = [];
    function label(o, text, y) {
      var tex = canvasTex(512, 128, function (g, w, hh) {
        g.font = "600 54px Georgia, serif";
        var tw = Math.min(w - 40, g.measureText(text).width + 56);
        g.fillStyle = "rgba(43, 37, 35, .82)";
        g.beginPath();
        if (g.roundRect) g.roundRect((w - tw) / 2, 22, tw, 84, 42); else g.rect((w - tw) / 2, 22, tw, 84);
        g.fill();
        g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "middle";
        g.fillText(text, w / 2, 66, w - 70);
      });
      // Tamaño fijo en pantalla: se lee igual de lejos que de cerca.
      var sp = new T.Sprite(keep(new T.SpriteMaterial({ map: tex, transparent: true, sizeAttenuation: false, toneMapped: false })));
      sp.scale.set(0.1, 0.025, 1);
      sp.position.set(0, y, 0);
      sp.renderOrder = 10;
      o.group.add(sp);
      labels.push(sp);
    }
    // Cartel con los nombres (pantalla del escenario y photocall).
    function namesTex(screen) {
      return canvasTex(1024, screen ? 512 : 768, function (g, cw, ch) {
        if (screen) {
          var bg = g.createLinearGradient(0, 0, cw, ch);
          bg.addColorStop(0, "#1b2a55"); bg.addColorStop(0.55, "#2c478f"); bg.addColorStop(1, "#16224a");
          g.fillStyle = bg; g.fillRect(0, 0, cw, ch);
          g.fillStyle = "rgba(255,255,255,.07)";
          for (var i = -2; i < 8; i++) { g.beginPath(); g.moveTo(i * 190, ch); g.lineTo(i * 190 + 90, ch); g.lineTo(i * 190 + 420, 0); g.lineTo(i * 190 + 330, 0); g.fill(); }
          g.fillStyle = "#e7cf9c"; g.textAlign = "center";
          g.font = "500 38px Helvetica, Arial, sans-serif";
          g.fillText("N U E S T R A   B O D A", cw / 2, ch * 0.27);
          g.fillStyle = "#fff";
          g.font = "600 120px Georgia, serif";
          g.fillText(names, cw / 2, ch * 0.62, cw - 140);
          return;
        }
        g.fillStyle = "#fbf8f4"; g.fillRect(0, 0, cw, ch);
        g.fillStyle = "#24365e";
        g.beginPath(); g.moveTo(cw, ch * 0.62); g.lineTo(cw, ch); g.lineTo(cw * 0.45, ch); g.fill();
        g.fillStyle = "#c9a96e";
        g.beginPath(); g.moveTo(cw, ch * 0.56); g.lineTo(cw, ch * 0.62); g.lineTo(cw * 0.45, ch); g.lineTo(cw * 0.37, ch); g.fill();
        g.fillStyle = "#2b2523"; g.textAlign = "center";
        g.font = "600 104px Georgia, serif";
        g.fillText(names, cw / 2, ch * 0.4, cw - 120);
        g.font = "500 40px Helvetica, Arial, sans-serif";
        g.fillStyle = "#8e5d68";
        g.fillText("P H O T O C A L L", cw / 2, ch * 0.18);
      });
    }

    var flowerMats = [], screens = [], proxies = [], owners = [];
    var texLoader = new T.TextureLoader();
    var proxyMat = keep(new T.MeshBasicMaterial({ visible: false }));
    function place(o, x, y, rot) {
      var cx = x * U - W / 2, cz = y * U - D / 2, ry = -rot * Math.PI / 180;
      o.item.x = x; o.item.y = y; o.item.rot = rot;
      o.P.copy(mat4(cx, 0, cz, ry, 1, 1, 1));
      o.group.position.set(cx, 0, cz);
      o.group.rotation.y = ry;
      o.inst.forEach(function (k) { k[0].set(k[1], tmpM.multiplyMatrices(o.P, k[2])); });
    }

    data.items.forEach(function (it) {
      var w = it.w * U, d = it.h * U, i, n;
      var o = { item: it, P: new T.Matrix4(), group: new T.Group(), inst: [] };
      var F = { o: o, M: new T.Matrix4() };
      scene.add(o.group);
      place(o, it.x, it.y, it.rot);
      owners.push(o);
      if (it.kind === "redonda" || it.kind === "rectangular") {
        var round = it.kind === "redonda";
        cloth(o, round ? circlePts(w / 2) : rectPts(w, d), TABLE, clothMat, 0.03);
        it.chairs.forEach(function (c) { chair(F, c, it.chair); });
        it.plates.forEach(function (p) { setting(F, p); });
        if (round) [0.4, 2.5, 4.6].forEach(function (a) { candle(F, Math.cos(a) * w * 0.17, Math.sin(a) * w * 0.17); });
        else [-0.36, -0.14, 0.14, 0.36].forEach(function (k, j) { candle(F, w * k, (j % 2 ? 1 : -1) * Math.min(0.06, d * 0.08)); });
        it.flowers.forEach(function (f) {
          var fw = f.w * U, fh = fw / (f.aspect || 1);
          var sm = keep(new T.SpriteMaterial({ transparent: true, alphaTest: 0.05, opacity: 0 }));
          texLoader.load(f.url, function (tex) {
            tex.colorSpace = T.SRGBColorSpace;
            sm.map = keep(tex); sm.opacity = 1; sm.needsUpdate = true;
          });
          var sp = new T.Sprite(sm);
          sp.scale.set(fw, fh, 1);
          sp.position.set(f.x * U, TABLE + fh / 2, f.y * U);
          o.group.add(sp);
          flowerMats.push(sm);
        });
        label(o, it.name, 1.75);
      } else if (it.kind === "coctel") {
        cloth(o, circlePts(Math.min(w, d) * 0.42), 1.1, clothMat, 0.0);
        bouquet(F, 0, 1.1, 0, 0.09);
        put(glass, F, mat4(0.14, 1.145, 0.1, 0, 0.04, 0.09, 0.04), C.white);
        ball(F, 0.011, 0.14, 1.168, 0.1, C.flame, 1.6, bulbs);
        glow(o, 0.14, 1.18, 0.1, 0.42, 0xffb45e);
      } else if (it.kind === "buffet") {
        cloth(o, rectPts(w, d), 0.9, navyMat, 0.02);
        box(F, w + 0.02, 0.015, d * 0.72, 0, 0.9, 0, C.white);
        n = Math.max(2, Math.round(w / 0.5));
        for (i = 0; i < n; i++) {
          var bx = (i + 0.5) / n * (w - 0.3) - (w - 0.3) / 2;
          if (i % 4 === 0) { bouquet(F, bx, 0.915, 0, 0.15); continue; }
          cyl(F, 0.17, 0.05, bx, 0.915, 0, C.gold, mcyls);
          if (i % 2) for (var q = 0; q < 6; q++) ball(F, 0.045, bx + Math.cos(q) * 0.09, 0.985, Math.sin(q) * 0.09, [0xd9a05b, 0xe8d9b8, 0xc98b6b][q % 3], 0.7);
          else { cyl(F, 0.145, 0.03, bx, 0.965, 0, C.white); ball(F, 0.1, bx, 1.0, 0, 0xe3c58f, 0.45); }
        }
        label(o, it.name, 1.75);
      } else if (it.kind === "barra") {
        box(F, w, 1.05, d, 0, 0, 0, C.bar);
        box(F, w + 0.06, 0.05, d + 0.06, 0, 1.05, 0, C.stone);
        box(F, w - 0.1, 0.05, 0.02, 0, 0.06, d / 2 + 0.005, C.warm, 0, lit); // luz bajo el frente
        n = Math.max(3, Math.round(w / 0.3));
        for (i = 0; i < n; i++) {
          var px = (i + 0.5) / n * (w - 0.3) - (w - 0.3) / 2;
          if (i % 3 === 1) put(glass, F, mat4(px, 1.17, d * 0.15, 0, 0.035, 0.14, 0.035), C.white);
          else { cyl(F, 0.04, 0.24, px, 1.1, -d * 0.2, [0x2f5d3a, 0x7a3b2e, 0xd8c9a0][i % 3]); cyl(F, 0.015, 0.09, px, 1.34, -d * 0.2, C.gold, mcyls); }
        }
        glow(o, 0, 0.3, d / 2 + 0.3, Math.min(4, w * 1.1), 0xffb45e);
        label(o, it.name, 1.9);
      } else if (it.kind === "pista") {
        var tex = keep(checkTex.clone());
        tex.repeat.set(Math.max(1, Math.round(w)), Math.max(1, Math.round(d)));
        var floorM = new T.Mesh(keep(new T.BoxGeometry(w, 0.03, d)), std(0xffffff, 0.12, { map: tex }));
        floorM.position.y = 0.015;
        floorM.receiveShadow = true;
        o.group.add(floorM);
        [[w + 0.08, 0.04, -d / 2], [w + 0.08, 0.04, d / 2], [0.04, d, 0, -w / 2], [0.04, d, 0, w / 2]].forEach(function (k) {
          box(F, k[0], 0.035, k[1], k[3] || 0, 0, k[2], C.gold, 0, gilt); // remate dorado
        });
      } else if (it.kind === "escenario") {
        // Tarima con escalones, pantalla con los nombres al fondo, cortinas, cabina y altavoces.
        box(F, w, 0.3, d, 0, 0, 0, C.dark);
        box(F, Math.min(1.6, w * 0.5), 0.15, 0.3, 0, 0, d / 2 + 0.15, C.dark);
        box(F, w, 0.03, 0.02, 0, 0.26, d / 2 + 0.005, 0x9fc0ff, 0, lit);
        var sw = w * 0.74, sh = Math.min(2.2, sw * 0.5), zb = -d / 2 + 0.1;
        var sy = 1.35; // la pantalla empieza por encima de la cabina
        box(F, sw + 0.16, sy - 0.3 + sh + 0.08, 0.1, 0, 0.3, zb, 0x121318);
        var smat = keep(new T.MeshBasicMaterial({ map: namesTex(true), toneMapped: false }));
        var scr = new T.Mesh(keep(new T.PlaneGeometry(sw, sh)), smat);
        scr.position.set(0, sy + sh / 2, zb + 0.055);
        o.group.add(scr);
        screens.push(smat);
        [-1, 1].forEach(function (k) {
          for (var f = 0; f < 3; f++) cyl(F, 0.07, sy + sh - 0.2, k * (sw / 2 + 0.2 + f * 0.11), 0.3, zb + (f % 2) * 0.05, C.navy);
          cyl(F, 0.03, 0.9, k * (w / 2 - 0.3), 0.3, d * 0.2, C.dark);
          box(F, 0.38, 0.6, 0.34, k * (w / 2 - 0.3), 1.2, d * 0.2, 0x18181c);
          cyl(F, 0.12, 0.02, k * (w / 2 - 0.3), 1.42, d * 0.2 + 0.172, 0x2e2e36);
        });
        box(F, Math.min(1.5, w * 0.45), 0.9, 0.5, 0, 0.3, d * 0.12, C.white);
        box(F, Math.min(1.6, w * 0.5), 0.04, 0.6, 0, 1.2, d * 0.12, C.dark);
        box(F, 0.34, 0.02, 0.24, 0, 1.24, d * 0.12, C.steel, 0, gilt);
        glow(o, 0, sy + sh / 2, zb + 0.6, sw * 1.5, 0x4f7dff);
        label(o, it.name, sy + sh + 0.35);
      } else if (it.kind === "entrada") {
        [-1, 1].forEach(function (k) { box(F, 0.12, 2.3, 0.12, k * (w / 2 - 0.06), 0, 0, C.white); });
        box(F, w, 0.12, 0.12, 0, 2.3, 0, C.white);
        n = Math.max(5, Math.round(w / 0.2));
        for (i = 0; i < n; i++) {
          var ex = (i + 0.5) / n * w - w / 2;
          ball(F, 0.15 + (i % 3) * 0.02, ex, 2.42 + (i % 2) * 0.04, (i % 2 ? 0.05 : -0.05), i % 3 === 1 ? C.blush : i % 3 ? C.green2 : C.green);
          if (i % 2) ball(F, 0.09, ex, 2.36, 0.12, C.white);
        }
        [-1, 1].forEach(function (k) { bouquet(F, k * (w / 2 - 0.06), 1.5, 0.08, 0.2); bouquet(F, k * (w / 2 - 0.06), 0.3, 0.1, 0.24); });
        label(o, it.name, 2.95);
      } else if (it.kind === "planta") {
        plant(F, Math.min(w, d) * 0.5);
      } else if (it.kind === "lounge") {
        box(F, w, 0.015, d, 0, 0, 0, C.navy);
        sofa(F, Math.max(1.4, w * 0.5), w * 0.12, -d / 2 + 0.45, 0);
        sofa(F, Math.max(1.4, d * 0.62), -w / 2 + 0.45, d * 0.05, Math.PI / 2);
        [0.02, 0.36].forEach(function (k) { sofa(F, 0.9, w * k, d / 2 - 0.45, Math.PI); });
        [-0.08, 0.22].forEach(function (k) {
          box(F, 0.6, 0.34, 0.6, w * k, 0.015, 0, C.white);
          box(F, 0.64, 0.02, 0.64, w * k, 0.355, 0, C.gold, 0, gilt);
          bouquet(F, w * k, 0.375, 0, 0.1);
        });
      } else if (it.kind === "photocall") {
        box(F, w, 0.012, d, 0, 0, 0, C.navyDark);
        box(F, w, 2.25, 0.08, 0, 0, -d / 2 + 0.05, C.white);
        var panel = new T.Mesh(keep(new T.PlaneGeometry(w - 0.06, 2.19)), std(0xffffff, 0.7, { map: namesTex(false) }));
        panel.position.set(0, 1.125, -d / 2 + 0.092);
        o.group.add(panel);
        [-1, 1].forEach(function (k) {
          cyl(F, 0.14, 0.9, k * (w / 2 - 0.2), 0.012, d / 2 - 0.25, C.pot, mcyls);
          bouquet(F, k * (w / 2 - 0.2), 0.9, d / 2 - 0.25, 0.26);
          glow(o, k * (w / 2 - 0.2), 0.5, d / 2 - 0.25, 1.6, 0x6f8fff);
        });
      } else {
        box(F, w, 0.5, d, 0, 0, 0, C.ivory); // un elemento que aquí aún no tiene dibujo propio
        label(o, it.name, 1.2);
      }
      // Caja invisible para cogerlo al mover: lo que ocupa con sus sillas.
      var ft = it.foot, gh = GRAB[it.kind] || 1;
      var proxy = new T.Mesh(keep(new T.BoxGeometry((ft.l + ft.r) * U, gh, (ft.t + ft.b) * U)), proxyMat);
      proxy.position.set((ft.r - ft.l) * U / 2, gh / 2, (ft.b - ft.t) * U / 2);
      proxy.userData.o = o;
      o.group.add(proxy);
      proxies.push(proxy);
    });

    // ---------- El salón: suelo, ventanales con cortinas y apliques, techo, lámparas y guirnaldas ----------
    var room = { P: new T.Matrix4(), group: new T.Group(), inst: [] }, RF = { o: room, M: new T.Matrix4() };
    scene.add(room.group);
    var floor = new T.Mesh(keep(new T.PlaneGeometry(W, D)), std(0xffffff, 0.3, { map: woodTex }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    var ground = new T.Mesh(keep(new T.CircleGeometry(farR * 2, 48)), std(0xe6ddd2, 1));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    scene.add(ground);
    var ceiling = new T.Mesh(keep(new T.PlaneGeometry(W, D)), std(0xf2ece4, 1)); // solo se ve desde dentro
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = WALL;
    scene.add(ceiling);

    var wallMat = std(0xf4eee6, 0.95), frameMat = std(0x3a3d45, 0.5, { metalness: 0.4 });
    var glassMat = std(0xcfe2f0, 0.04, { transparent: true, opacity: 0.3, depthWrite: false, metalness: 0.2 });
    var beamMat = keep(new T.MeshBasicMaterial({ map: beamTex, color: 0xffb060, opacity: 0.5, blending: T.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }));
    var beamGeo = keep(new T.PlaneGeometry(1.3, 3.4)), walls = [], beams = [];
    var brass = std(C.wood, 0.35, { metalness: 0.6 }), drapeMat = std(0xf6f1e8, 1, { side: T.DoubleSide });
    // Cortina recogida a cada lado de los pilares: un paño con pliegues, más prieto arriba.
    var drapeH = WALL - 0.55, drapeGeo = keep(new T.PlaneGeometry(0.62, drapeH, 16, 8));
    (function () {
      var p = drapeGeo.attributes.position;
      for (var i = 0; i < p.count; i++) {
        var x = p.getX(i), k = 0.72 + 0.28 * (0.5 - p.getY(i) / drapeH); // arriba se junta, abajo se abre
        p.setX(i, x * k);
        p.setZ(i, 0.045 * Math.sin(x * 46) + 0.015 * Math.sin(x * 19 + 1));
      }
      drapeGeo.computeVertexNormals();
    })();
    // Cada pared es un ventanal entre pilares; local: x a lo largo, z hacia dentro del salón.
    [[W, 0, -D / 2, 0], [W, 0, D / 2, Math.PI], [D, -W / 2, 0, Math.PI / 2], [D, W / 2, 0, -Math.PI / 2]].forEach(function (k) {
      var len = k[0], g = new T.Group();
      g.position.set(k[1], 0, k[2]);
      g.rotation.y = k[3];
      function part(sx, sy, sz, x, y, z, m) {
        var mesh = new T.Mesh(unitBox, m);
        mesh.scale.set(sx, sy, sz);
        mesh.position.set(x, y, z);
        mesh.receiveShadow = true;
        g.add(mesh);
      }
      part(len + 0.4, 0.45, 0.2, 0, 0.225, -0.1, wallMat);
      part(len + 0.4, 0.55, 0.2, 0, WALL - 0.275, -0.1, wallMat);
      part(len + 0.4, 0.1, 0.34, 0, WALL - 0.05, -0.05, wallMat);   // cornisa
      part(len + 0.4, 0.06, 0.26, 0, 0.48, -0.08, wallMat);         // repisa del zócalo
      part(len, 0.05, 0.06, 0, 2.35, -0.08, frameMat);
      var bays = Math.max(2, Math.round(len / 2.7));
      for (var i = 0; i <= bays; i++) {
        var x = -len / 2 + i * len / bays;
        part(0.34, WALL, 0.24, x, WALL / 2, -0.12, wallMat);
        if (i < bays) part(0.05, WALL - 1, 0.06, x + len / bays / 2, WALL / 2 - 0.05, -0.08, frameMat);
        part(0.44, 0.55, 0.3, x, 0.275, -0.1, wallMat);              // basa y capitel del pilar
        part(0.44, 0.14, 0.3, x, WALL - 0.64, -0.1, wallMat);
        [-1, 1].forEach(function (sd) {
          if ((sd < 0 && i === 0) || (sd > 0 && i === bays)) return;
          var dr = new T.Mesh(drapeGeo, drapeMat);
          dr.position.set(x + sd * 0.46, drapeH / 2, 0.09);
          dr.castShadow = dr.receiveShadow = true;
          g.add(dr);
        });
        // Aplique dorado con su bombilla
        part(0.07, 0.26, 0.05, x, 2.45, 0.045, brass);
        part(0.2, 0.03, 0.14, x, 2.58, 0.08, brass);
        var bulb = new T.Mesh(unitBall, litMat);
        bulb.scale.setScalar(0.05);
        bulb.position.set(x, 2.66, 0.1);
        g.add(bulb);
        var halo = new T.Sprite(keep(new T.SpriteMaterial({ map: glowTex, color: 0xffb45e, opacity: 0.8, blending: T.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false })));
        halo.scale.set(1.1, 1.1, 1);
        halo.position.set(x, 2.66, 0.16);
        g.add(halo);
        glows.push(halo);
        var beam = new T.Mesh(beamGeo, beamMat);
        beam.position.set(x, 1.7, 0.02);
        g.add(beam);
        beams.push(beam);
      }
      var pane = new T.Mesh(keep(new T.PlaneGeometry(len, WALL - 1)), glassMat);
      pane.position.set(0, WALL / 2 - 0.05, -0.08);
      g.add(pane);
      scene.add(g);
      walls.push({ g: g, n: new T.Vector3(Math.sin(k[3]), 0, Math.cos(k[3])) });
    });
    // Guirnaldas de bombillas de lado a lado, con su comba.
    var wireMat = keep(new T.LineBasicMaterial({ color: 0x2a2623 }));
    var runs = Math.max(2, Math.round(D / 3.2));
    for (var ri = 0; ri < runs; ri++) {
      var z = (ri + 0.5) / runs * D - D / 2, nb = Math.max(8, Math.round(W / 0.5)), pts = [];
      for (var bi = 0; bi <= nb; bi++) {
        var t = bi / nb, x = t * W - W / 2, y = WALL - 0.3 - 0.55 * 4 * t * (1 - t);
        pts.push(new T.Vector3(x, y, z));
        if (bi && bi < nb) {
          ball(RF, 0.035, x, y - 0.05, z, C.warm, 1.25, bulbs);
          if (bi % 2) glow(room, x, y - 0.05, z, 0.5, 0xffb45e);
        }
      }
      scene.add(new T.Line(keep(new T.BufferGeometry().setFromPoints(pts)), wireMat));
    }

    // ---------- Luz: de día (sol por los ventanales) y de noche (focos cálidos, velas y ciudad) ----------
    var hemi = new T.HemisphereLight(0xffffff, 0xd9c7b0, 1);
    var sun = new T.DirectionalLight(0xfff0dc, 2.4);
    sun.position.set(W * 0.35, span * 0.9 + 4, D * 0.45);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -span * 0.75; sun.shadow.camera.right = span * 0.75;
    sun.shadow.camera.top = span * 0.75; sun.shadow.camera.bottom = -span * 0.75;
    sun.shadow.camera.far = span * 3 + 20;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    scene.add(hemi, sun);
    var ringGeo = {};
    var spots = [], nx = Math.max(2, Math.min(4, Math.round(W / 6))), nz = Math.max(1, Math.min(3, Math.round(D / 6)));
    for (var ix = 0; ix < nx; ix++) for (var iz = 0; iz < nz; iz++) {
      var pl = new T.PointLight(0xffc587, 0, Math.max(14, span * 0.8), 1.6);
      pl.position.set((ix + 0.5) / nx * W - W / 2, WALL - 1.6, (iz + 0.5) / nz * D - D / 2);
      scene.add(pl);
      spots.push(pl);
      // Lámpara de araña: dos aros dorados con velas, colgada del techo.
      var lx = pl.position.x, lz = pl.position.z, ly = WALL - 1.25;
      var rod = new T.Mesh(unitCyl, brass);
      rod.scale.set(0.012, WALL - ly, 0.012);
      rod.position.set(lx, (WALL + ly) / 2, lz);
      scene.add(rod);
      [[0.62, 0, 10], [0.36, -0.22, 6]].forEach(function (rg) {
        var ring = new T.Mesh(ringGeo[rg[0]] || (ringGeo[rg[0]] = keep(new T.TorusGeometry(rg[0], 0.02, 8, 40))), brass);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(lx, ly + rg[1], lz);
        scene.add(ring);
        for (var q = 0; q < 4; q++) { // tirantes hasta la barra
          var a4 = q * Math.PI / 2 + rg[1], arm = new T.Mesh(unitBox, brass);
          arm.scale.set(rg[0], 0.012, 0.012);
          arm.position.set(lx + Math.cos(a4) * rg[0] / 2, ly + rg[1], lz + Math.sin(a4) * rg[0] / 2);
          arm.rotation.y = -a4;
          scene.add(arm);
        }
        for (q = 0; q < rg[2]; q++) {
          var a = q / rg[2] * Math.PI * 2, bx = lx + Math.cos(a) * rg[0], bz = lz + Math.sin(a) * rg[0];
          cyl(RF, 0.014, 0.1, bx, ly + rg[1] + 0.02, bz, C.ivory);
          ball(RF, 0.02, bx, ly + rg[1] + 0.145, bz, C.flame, 1.5, bulbs);
        }
      });
      glow(room, lx, ly, lz, 2.6, 0xffb45e);
    }
    [boxes, gilt, cyls, mcyls, balls, glass, clear, lit, bulbs].forEach(function (b) { b.build(); });
    var night = false;
    function setNight(on) {
      night = on;
      scene.background = new T.Color(on ? 0x0a0c16 : 0xece7e0);
      glassMat.color.set(on ? 0x1c2740 : 0xcfe2f0);
      glassMat.opacity = on ? 0.62 : 0.3;
      ground.material.color.set(on ? 0x0c0e18 : 0xe6ddd2);
      hemi.intensity = on ? 0.14 : 0.8;
      hemi.color.set(on ? 0x8fa4d8 : 0xffffff);
      sun.intensity = on ? 0.3 : 2.2;
      sun.color.set(on ? 0x9db4ff : 0xfff0dc);
      scene.environmentIntensity = on ? 0.22 : 0.55;
      spots.forEach(function (p) { p.intensity = on ? 13 : 0; });
      glows.concat(beams).forEach(function (s) { s.visible = on; });
      renderer.toneMappingExposure = on ? 1.05 : 1;
      screens.forEach(function (m) { m.color.set(on ? 0xffffff : 0xb9bcc6); });
      var tint = on ? 0xc8bfb2 : 0xffffff; // las fotos de las flores no reciben luz: de noche se apagan un poco
      flowerMats.forEach(function (m) { m.color.set(tint); });
    }

    // ---------- Mover mesas y elementos (solo donde el plano se puede editar) ----------
    var edit = data.edit, moveMode = false, sel = null, drag = null, marker = null;
    var ray = new T.Raycaster(), ndc = new T.Vector2(), floorPlane = new T.Plane(Y, 0), hitV = new T.Vector3();
    function setRay(e) {
      var r = canvas.getBoundingClientRect();
      ndc.set((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
    }
    function select(o) {
      if (marker) { marker.parent.remove(marker); marker.geometry.dispose(); marker = null; }
      sel = o;
      if (o) {
        var ft = o.item.foot, rw = (ft.l + ft.r) * U + 0.16, rd = (ft.t + ft.b) * U + 0.16;
        var geo = o.item.kind === "redonda" || o.item.kind === "coctel" ? new T.RingGeometry(rw / 2 - 0.07, rw / 2, 64) : (function () {
          var s = new T.Shape(), hole = new T.Path(), a = rw / 2, b = rd / 2, m = 0.07;
          s.moveTo(-a, -b); s.lineTo(a, -b); s.lineTo(a, b); s.lineTo(-a, b); s.closePath();
          hole.moveTo(-a + m, -b + m); hole.lineTo(-a + m, b - m); hole.lineTo(a - m, b - m); hole.lineTo(a - m, -b + m); hole.closePath();
          s.holes.push(hole);
          return new T.ShapeGeometry(s);
        })();
        marker = new T.Mesh(geo, markerMat);
        marker.rotation.x = -Math.PI / 2;
        marker.position.set((ft.r - ft.l) * U / 2, 0.045, (ft.b - ft.t) * U / 2);
        marker.renderOrder = 5;
        o.group.add(marker);
      }
      onSelect(o ? o.item : null);
    }
    var markerMat = keep(new T.MeshBasicMaterial({ color: 0xff7d9c, transparent: true, opacity: 0.95, depthTest: false, toneMapped: false, side: T.DoubleSide }));
    // En la fase de captura: si se coge una mesa, la cámara (OrbitControls) no llega a enterarse.
    canvas.addEventListener("pointerdown", function (e) {
      fly = null;
      if (!moveMode || !edit || e.button !== 0 || drag) return;
      setRay(e);
      var hit = ray.intersectObjects(proxies, false)[0];
      if (!hit) return;
      var o = hit.object.userData.o;
      if (sel !== o) select(o);
      if (!ray.ray.intersectPlane(floorPlane, hitV)) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      drag = { o: o, id: e.pointerId, dx: o.group.position.x - hitV.x, dz: o.group.position.z - hitV.z, moved: false };
    }, true);
    canvas.addEventListener("pointermove", function (e) {
      if (!drag || e.pointerId !== drag.id) {
        if (moveMode && !drag && e.pointerType === "mouse") { setRay(e); canvas.style.cursor = ray.intersectObjects(proxies, false).length ? "move" : ""; }
        return;
      }
      setRay(e);
      if (!ray.ray.intersectPlane(floorPlane, hitV)) return;
      var c = edit.clamp(drag.o.item.id, (hitV.x + drag.dx + W / 2) / U, (hitV.z + drag.dz + D / 2) / U);
      if (c.x === drag.o.item.x && c.y === drag.o.item.y) return;
      place(drag.o, c.x, c.y, drag.o.item.rot);
      drag.moved = true;
    });
    function drop(e) {
      if (!drag || e.pointerId !== drag.id) return;
      if (drag.moved) edit.move(drag.o.item.id, drag.o.item.x, drag.o.item.y);
      drag = null;
    }
    canvas.addEventListener("pointerup", drop);
    canvas.addEventListener("pointercancel", drop);

    // ---------- Cámara ----------
    var controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI / 2 - 0.03;
    controls.minDistance = 1.2;
    controls.maxDistance = span * 3;
    controls.zoomToCursor = true;

    var VIEWS = {
      general: function () { return [new T.Vector3(span * 0.16, span * 0.5 + 2, D / 2 + span * 0.55 + 2), new T.Vector3(0, 0.4, 0)]; },
      arriba: function () {
        var fit = Math.max(D / 2 / Math.tan(camera.fov * Math.PI / 360), W / 2 / Math.tan(camera.fov * Math.PI / 360) / camera.aspect);
        return [new T.Vector3(0, fit * 1.12, 0.01), new T.Vector3(0, 0, 0)];
      },
      // A la altura de los ojos, desde la entrada (o desde el centro de la pared de delante) hacia el centro.
      pie: function () {
        var door = data.items.filter(function (it) { return it.kind === "entrada"; })[0];
        var from = door ? new T.Vector3(door.x * U - W / 2, 1.6, door.y * U - D / 2) : new T.Vector3(0, 1.6, D / 2 - 0.6);
        from.x = Math.max(-W / 2 + 0.6, Math.min(W / 2 - 0.6, from.x));
        from.z = Math.max(-D / 2 + 0.6, Math.min(D / 2 - 0.6, from.z));
        var dir = new T.Vector3(-from.x, 0, -from.z);
        if (dir.length() < 0.5) dir.set(0, 0, -1);
        return [from, from.clone().add(dir.normalize().multiplyScalar(3)).setY(1.2)];
      }
    };
    var fly = null;
    function go(name, instant) {
      var v = VIEWS[name]();
      if (instant) { camera.position.copy(v[0]); controls.target.copy(v[1]); controls.update(); return; }
      fly = { p0: camera.position.clone(), t0: controls.target.clone(), p1: v[0], t1: v[1], start: performance.now() };
    }

    function resize() {
      var w = view.clientWidth, hh = view.clientHeight;
      if (!w || !hh) return;
      renderer.setSize(w, hh, false);
      camera.aspect = w / hh;
      camera.updateProjectionMatrix();
    }
    var ro = new ResizeObserver(resize);
    ro.observe(view);
    resize();
    setNight(true);
    go("general", true);

    var raf = 0, camV = new T.Vector3();
    function frame(now) {
      raf = requestAnimationFrame(frame);
      if (fly) {
        var k = Math.min(1, (now - fly.start) / 650), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        camera.position.lerpVectors(fly.p0, fly.p1, e);
        controls.target.lerpVectors(fly.t0, fly.t1, e);
        if (k === 1) fly = null;
      }
      controls.update();
      // Las paredes que quedan entre la cámara y el salón se quitan de en medio.
      walls.forEach(function (wl) { wl.g.visible = camV.copy(camera.position).sub(wl.g.position).dot(wl.n) > 0; });
      renderer.render(scene, camera);
    }
    raf = requestAnimationFrame(frame);

    return {
      go: go,
      setNight: setNight,
      isNight: function () { return night; },
      setLabels: function (on) { labels.forEach(function (s) { s.visible = on; }); },
      setMove: function (on) { moveMode = on; canvas.style.cursor = ""; if (!on) select(null); },
      rotate: function () {
        if (!sel || !edit) return;
        var r = edit.rotate(sel.item.id);
        if (r) place(sel, r.x, r.y, r.rot);
      },
      dispose: function () {
        cancelAnimationFrame(raf);
        ro.disconnect();
        controls.dispose();
        if (marker) marker.geometry.dispose();
        disposables.forEach(function (x) { x.dispose(); });
        renderer.dispose();
      }
    };
  }

  var HINT = "Arrastra para girar · rueda o pellizco para acercar · botón derecho o dos dedos para desplazar";
  var HINT_MOVE = "Arrastra una mesa o un elemento para moverlo · tócalo y pulsa «Girar 90°» · arrastra el suelo para mover la vista";
  var current = null; // solo una ventana abierta a la vez
  function open(data) {
    if (current) return;
    var back = document.activeElement, world = null, closed = false;
    function btn(text, title, pressed) {
      var b = h("button", { type: "button", className: "btn btn--sm btn--ghost plan3d__btn", text: text, title: title || text });
      if (pressed != null) b.setAttribute("aria-pressed", String(pressed));
      return b;
    }
    var bGeneral = btn("General", "Vista general del salón");
    var bTop = btn("Desde arriba", "Vista desde arriba, como el plano");
    var bWalk = btn("A pie", "A la altura de los ojos, desde la entrada");
    var bNight = btn("Noche", "Cambiar entre la luz de la noche y la del día", true);
    var bNames = btn("Nombres", "Mostrar u ocultar los nombres de las mesas", true);
    var bMove = data.edit ? btn("Mover mesas", "Arrastrar las mesas y los elementos para colocarlos; se guarda en el plano", false) : null;
    var bRot = data.edit ? btn("Girar 90°", "Girar lo que está marcado (tecla R)") : null;
    if (bRot) bRot.hidden = true;
    var bClose = h("button", { type: "button", className: "btn btn--sm plan3d__close", text: "Cerrar" });
    var canvas = h("canvas", { className: "plan3d__canvas", "aria-label": "Vista en 3D del salón" });
    var status = h("p", { className: "plan3d__status", role: "status", text: "Preparando el salón…" });
    var view = h("div", { className: "plan3d__view" }, [canvas, status]);
    var hint = h("p", { className: "plan3d__hint", text: HINT });
    var all = [bGeneral, bTop, bWalk, bNight, bNames, bMove, bRot].filter(Boolean);
    var tools = h("div", { className: "plan3d__tools" }, all.concat([bClose]));
    var overlay = h("div", { className: "plan3d plan3d--night", role: "dialog", "aria-modal": "true", "aria-label": "Salón en 3D", tabindex: "-1" }, [
      h("div", { className: "plan3d__bar" }, [
        h("div", { className: "plan3d__title" }, [h("strong", { text: "Salón en 3D" }), h("span", { text: data.sizeText || "" })]),
        tools
      ]),
      view, hint
    ]);
    all.forEach(function (b) { b.disabled = true; });

    function close() {
      if (closed) return;
      closed = true;
      current = null;
      if (world) world.dispose();
      overlay.remove();
      document.body.classList.remove("plan3d-open");
      if (back && back.focus) back.focus();
    }
    current = { close: close };
    bClose.addEventListener("click", close);
    // Las teclas se quedan aquí: el plano de debajo no debe moverse ni borrar nada.
    overlay.addEventListener("keydown", function (e) {
      e.stopPropagation();
      if (e.key === "Escape") { e.preventDefault(); close(); }
      if ((e.key === "r" || e.key === "R") && world && bRot && !bRot.hidden && !bRot.disabled) world.rotate();
      if (e.key !== "Tab") return;
      var f = overlay.querySelectorAll("button:not([disabled]):not([hidden])"), first = f[0], last = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === overlay)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    document.body.appendChild(overlay);
    document.body.classList.add("plan3d-open");
    bClose.focus();

    loadLibs().then(function (m) {
      if (closed) return;
      try {
        world = buildScene(m[0], m[1].OrbitControls, m[2].RoomEnvironment, canvas, view, data, function (item) {
          if (!bRot) return;
          bRot.disabled = !item;
          hint.textContent = item ? item.name + " · arrástrala para moverla o pulsa «Girar 90°»" : HINT_MOVE;
        });
      } catch (err) {
        console.error(err);
        status.textContent = "Este navegador no puede mostrar la vista en 3D.";
        return;
      }
      status.remove();
      all.forEach(function (b) { b.disabled = false; });
      if (bRot) bRot.disabled = true;
      bGeneral.addEventListener("click", function () { world.go("general"); });
      bTop.addEventListener("click", function () { world.go("arriba"); });
      bWalk.addEventListener("click", function () { world.go("pie"); });
      bNight.addEventListener("click", function () {
        world.setNight(!world.isNight());
        bNight.setAttribute("aria-pressed", String(world.isNight()));
        overlay.classList.toggle("plan3d--night", world.isNight());
      });
      bNames.addEventListener("click", function () {
        var on = bNames.getAttribute("aria-pressed") !== "true";
        bNames.setAttribute("aria-pressed", String(on));
        world.setLabels(on);
      });
      if (bMove) {
        bMove.addEventListener("click", function () {
          var on = bMove.getAttribute("aria-pressed") !== "true";
          bMove.setAttribute("aria-pressed", String(on));
          bRot.hidden = !on;
          bRot.disabled = true;
          hint.textContent = on ? HINT_MOVE : HINT;
          world.setMove(on);
        });
        bRot.addEventListener("click", function () { world.rotate(); });
      }
    }, function (err) {
      console.error(err);
      if (!closed) status.textContent = "No se ha podido cargar la vista en 3D. Revisa la conexión y vuelve a intentarlo.";
    });
  }

  NS.seating3d = { open: open };
})();
