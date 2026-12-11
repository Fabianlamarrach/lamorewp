/* ==========================================================
   Página del enlace mágico (compartir.html#<token>): la pareja
   ve el progreso de su boda sin iniciar sesión, en solo lectura.
   Los datos llegan de la función get_shared_wedding (Supabase),
   que solo devuelve lo que el equipo decidió compartir.
   Textos de usuario siempre con textContent.
   ========================================================== */
(function () {
  var auth = window.LAmore.auth;
  var ui = window.LAmore.ui;
  var sb = auth.client;
  var el = ui.el;
  var $ = function (id) { return document.getElementById(id); };

  function forecast(it) { return Number(it.actual != null ? it.actual : it.estimated); }
  function pending(it) { return Math.max(0, forecast(it) - Number(it.paid || 0)); }
  function sum(list, fn) { return list.reduce(function (s, x) { return s + fn(x); }, 0); }

  // Proveedores distintos: varias partidas del mismo proveedor cuentan como
  // uno solo (se compara el nombre sin mayúsculas, tildes ni espacios de más).
  // Una partida sin proveedor cuenta por sí misma. Un proveedor está
  // contratado si lo está alguna de sus partidas.
  function vendorCount(items) {
    var seen = {};
    items.forEach(function (it, i) {
      var name = String(it.vendor || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
      var key = name ? "v:" + name : "i:" + i;
      seen[key] = seen[key] || !!it.contracted;
    });
    var keys = Object.keys(seen);
    return { total: keys.length, hired: keys.filter(function (k) { return seen[k]; }).length };
  }

  function stat(label, value, sub, warn) {
    return el("div", { className: "stat" + (warn ? " stat--warn" : "") }, [
      el("div", { className: "stat__label", text: label }),
      el("div", { className: "stat__value stat__value--sm", text: value }),
      sub ? el("div", { className: "stat__sub", text: sub }) : null
    ]);
  }

  function countdown(str) {
    var d = ui.daysUntil(str);
    if (d == null) return "Fecha por confirmar.";
    if (d > 1) return "Faltan " + d + " días para el gran día.";
    if (d === 1) return "¡Es mañana!";
    if (d === 0) return "¡Hoy es el gran día!";
    return "Os casasteis hace " + -d + " días. ¡Enhorabuena!";
  }

  function renderHead(data) {
    var w = data.wedding;
    $("s-names").textContent = ui.coupleName(w);
    $("s-countdown").textContent = countdown(w.wedding_date);
    document.title = ui.coupleName(w) + " · El progreso de vuestra boda · L'Amore";

    var places = [w.venue, w.reception_venue && w.reception_venue !== w.venue ? w.reception_venue : ""].filter(Boolean).join(" · ");
    var ceremony = w.ceremony_type ? "Ceremonia " + ui.CEREMONY[w.ceremony_type].toLowerCase() : "";
    var status = el("div", { className: "stat" }, [
      el("div", { className: "stat__label", text: "Estado" }),
      el("div", { className: "stat__value stat__value--sm" }, [ui.statusBadge(w.status)])
    ]);
    var stats = $("s-stats");
    stats.textContent = "";
    [
      stat("Fecha", w.wedding_date ? ui.fmtDate(w.wedding_date, true) : "Por confirmar",
        [w.ceremony_time ? String(w.ceremony_time).slice(0, 5) + " h" : "", ceremony].filter(Boolean).join(" · ")),
      stat("Lugar", places || "Por confirmar", w.city),
      stat("Invitados previstos", w.guests_estimated != null ? String(w.guests_estimated) : "—"),
      status
    ].forEach(function (n) { stats.appendChild(n); });
  }

  // ---------- Presupuesto por proveedor ----------
  function renderBudget(data) {
    var items = data.budget || [];
    var box = $("s-budget");
    box.textContent = "";
    if (!items.length) {
      box.appendChild(el("p", { className: "empty", text: "Todavía no hay partidas de presupuesto." }));
      return;
    }
    var hired = items.filter(function (it) { return it.contracted; });
    var paid = sum(items, function (it) { return Number(it.paid || 0); });
    var owed = sum(hired, pending);
    var late = hired.filter(function (it) { return pending(it) > 0 && ui.daysUntil(it.due_date) < 0; });
    var total = data.wedding.budget_total != null ? Number(data.wedding.budget_total) : null;
    var committed = sum(hired, forecast);
    var fee = ui.coupleFee(data.fee);
    var vendors = vendorCount(items);
    var vendorsToHire = vendors.total - vendors.hired;

    box.appendChild(el("div", { className: "stats stats--compact" }, [
      stat("Proveedores contratados", vendors.hired + " de " + vendors.total, total != null ? "Presupuesto total " + ui.fmtMoney(total, true) : null),
      stat("Contratado", ui.fmtMoney(committed, true), "Previsto en total " + ui.fmtMoney(sum(items, forecast), true)),
      stat("Abonado", ui.fmtMoney(paid, true)),
      stat("Pendiente por abonar", ui.fmtMoney(owed, true),
        late.length ? late.length + (late.length === 1 ? " pago vencido" : " pagos vencidos") : vendorsToHire ? vendorsToHire + " por contratar" : null,
        late.length > 0),
      stat("Gestión", ui.fmtMoney(fee, true)),
      stat("Total con gestión", ui.fmtMoney(sum(items, forecast) + fee, true))
    ]));
    if (committed) {
      var pct = Math.min(100, Math.round((sum(hired, function (it) { return Number(it.paid || 0); }) / committed) * 100));
      var bar = el("div", { className: "meter", role: "img", "aria-label": pct + "% de lo contratado ya abonado" }, [el("span")]);
      bar.firstChild.style.width = pct + "%";
      box.appendChild(el("p", { className: "share-page__meter-label", text: pct + " % de lo contratado ya está abonado" }));
      box.appendChild(bar);
    }

    // Próximos pagos de proveedores contratados.
    var upcoming = hired.filter(function (it) { return pending(it) > 0; }).sort(function (a, b) {
      if (!a.due_date !== !b.due_date) return a.due_date ? -1 : 1;
      return (a.due_date || "") < (b.due_date || "") ? -1 : 1;
    });
    if (upcoming.length) {
      box.appendChild(el("h3", { className: "share-page__sub", text: "Saldos pendientes por abonar" }));
      box.appendChild(el("ul", { className: "mini-list share-page__payments" }, upcoming.map(function (it) {
        var d = ui.daysUntil(it.due_date);
        var when = d == null ? "Sin fecha de pago" : d < 0 ? "Vencido el " + ui.fmtDate(it.due_date) : d === 0 ? "Vence hoy" : "Vence el " + ui.fmtDate(it.due_date) + (d <= 30 ? " (en " + d + " días)" : "");
        return el("li", { className: d != null && d < 0 ? "is-late" : null }, [
          el("span", null, [
            el("strong", { text: it.vendor || it.concept }),
            el("small", { text: (it.vendor ? it.concept + " · " : "") + when }),
            it.bank_account ? el("span", { className: "share-page__iban" }, [
              el("small", { text: "Transferir a" }),
              el("code", { text: it.bank_account }),
              el("button", { type: "button", className: "btn btn--sm btn--ghost", "data-copy": it.bank_account, text: "Copiar" })
            ]) : el("small", { text: "Cuenta bancaria pendiente de indicar" })
          ]),
          el("strong", { className: "share-page__amount", text: ui.fmtMoney(pending(it)) })
        ]);
      })));
    }

    box.appendChild(el("h3", { className: "share-page__sub", text: "Todas las partidas" }));
    box.appendChild(el("div", { className: "data-table-wrap" }, [
      el("table", { className: "data-table" }, [
        el("thead", null, [el("tr", null, [
          el("th", { text: "Partida" }),
          el("th", { text: "Proveedor" }),
          el("th", { text: "Cuenta bancaria" }),
          el("th", { className: "num", text: "Coste" }),
          el("th", { className: "num", text: "Abonado" }),
          el("th", { className: "num", text: "Pendiente" }),
          el("th", { text: "Fecha de pago" })
        ])]),
        el("tbody", null, items.map(function (it) {
          var left = pending(it);
          var overdue = it.contracted && left > 0 && ui.daysUntil(it.due_date) < 0;
          return el("tr", null, [
            el("td", null, [el("strong", { text: it.concept }), el("small", { text: it.category })]),
            el("td", null, [
              el("span", { text: it.vendor || "—" }),
              el("span", { className: "badge " + (it.contracted ? "badge--confirmada" : "badge--pending"), text: it.contracted ? "Contratado" : "Sin contratar" })
            ]),
            el("td", { className: "data-table__account", text: it.bank_account || "—" }),
            el("td", { className: "num" }, [
              el("span", { text: ui.fmtMoney(forecast(it)) }),
              it.actual == null ? el("small", { text: "estimado" }) : null
            ]),
            el("td", { className: "num", text: ui.fmtMoney(it.paid) }),
            el("td", { className: "num" }, [
              !it.contracted ? el("small", { text: "por contratar" })
                : left > 0 ? el("span", { className: overdue ? "warn" : null, text: ui.fmtMoney(left) })
                : el("small", { className: "ok", text: "Pagado" })
            ]),
            el("td", { className: overdue ? "warn" : null, text: it.due_date ? ui.fmtDate(it.due_date) + (overdue ? " · vencido" : "") : "—" })
          ]);
        }))
      ])
    ]));
  }

  // ---------- Resumen: una tarjeta por sección compartida ----------
  // lines: [[cifra, texto, aviso?], …]
  function card(view, title, lines, cta) {
    return el("a", { className: "share-card", href: "#", "data-go": view }, [
      el("h2", { text: title }),
      el("ul", null, lines.filter(Boolean).map(function (l) {
        return el("li", { className: l[2] ? "is-warn" : null }, [el("strong", { text: l[0] }), " " + l[1]]);
      })),
      el("span", { className: "share-card__cta", text: cta + " →" })
    ]);
  }

  function renderCards(data) {
    var box = $("s-cards");
    box.textContent = "";
    if (data.show_budget) {
      var items = data.budget || [];
      var hired = items.filter(function (it) { return it.contracted; });
      var owed = sum(hired, pending);
      var late = hired.filter(function (it) { return pending(it) > 0 && ui.daysUntil(it.due_date) < 0; }).length;
      var next = hired.filter(function (it) { return pending(it) > 0 && it.due_date && ui.daysUntil(it.due_date) >= 0; })
        .sort(function (a, b) { return a.due_date < b.due_date ? -1 : 1; })[0];
      var vendors = vendorCount(items);
      box.appendChild(card("presupuesto", "Presupuesto", [
        [vendors.hired + " de " + vendors.total, "proveedores contratados"],
        [ui.fmtMoney(sum(items, function (it) { return Number(it.paid || 0); }), true), "abonado"],
        [ui.fmtMoney(owed, true), "pendiente por abonar"],
        late ? [String(late), late === 1 ? "pago vencido" : "pagos vencidos", true] : null,
        next ? ["Próximo pago:", (next.vendor || next.concept) + ", " + ui.fmtDate(next.due_date)] : null
      ], "Ver presupuesto"));
    }
    if (data.show_seating) {
      var guests = (data.guests || []).filter(function (g) { return g.rsvp === "confirmado"; });
      var tables = (data.tables || []).filter(function (t) { return t.kind === "redonda" || t.kind === "rectangular"; });
      var seated = guests.filter(function (g) { return g.table_id; }).length;
      box.appendChild(card("mesas", "Mesas", [
        [String(guests.length), guests.length === 1 ? "invitado" : "invitados"],
        [String(tables.length), tables.length === 1 ? "mesa" : "mesas"],
        [String(seated), "con su sitio"],
        guests.length - seated ? [String(guests.length - seated), "sin mesa todavía"] : null
      ], "Ver mesas"));
    }
    box.hidden = !box.children.length;
  }

  // ---------- Menú de secciones (#<token>/<sección>) ----------
  var token = "";
  var views = ["resumen"];

  function show(view, scroll) {
    if (views.indexOf(view) === -1) view = "resumen";
    document.querySelectorAll("#s-content [data-view]").forEach(function (sec) { sec.hidden = sec.getAttribute("data-view") !== view; });
    document.querySelectorAll(".share-nav__link").forEach(function (a) {
      if (a.getAttribute("data-view") === view) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    history.replaceState(null, "", "#" + token + (view === "resumen" ? "" : "/" + view));
    if (scroll) window.scrollTo(0, 0);
  }

  document.addEventListener("click", function (e) {
    var a = e.target.closest("[data-go], .share-nav__link");
    if (!a) return;
    e.preventDefault();
    show(a.getAttribute("data-go") || a.getAttribute("data-view"), true);
  });

  function fail() {
    $("s-loading").hidden = true;
    $("s-error").hidden = false;
  }

  function load() {
    var parts = decodeURIComponent(location.hash.slice(1)).trim().toLowerCase().split("/");
    token = parts[0];
    if (!/^[0-9a-f]{64}$/.test(token)) return fail();
    // La gestión llega aparte; si falla, la pareja ve el mínimo.
    Promise.all([
      sb.rpc("get_shared_wedding", { p_token: token }),
      sb.rpc("get_shared_fee", { p_token: token }).then(function (f) { return f; }, function () { return {}; })
    ]).then(function (res) {
      var r = res[0];
      if (r.error || !r.data) return fail();
      var data = r.data;
      data.fee = res[1].error ? 0 : res[1].data;
      $("s-loading").hidden = true;
      $("s-content").hidden = false;
      renderHead(data);
      renderCards(data);
      if (data.show_budget) {
        views.push("presupuesto");
        renderBudget(data);
      }
      if (data.show_seating) {
        views.push("mesas");
        window.LAmore.seating.plan($("s-plan"), data.wedding, {
          readOnly: true, data: { tables: data.tables || [], guests: data.guests || [], flowers: data.flowers || [], chairs: data.chairs || [] }
        });
      }
      document.querySelectorAll(".share-nav__link").forEach(function (a) { a.hidden = views.indexOf(a.getAttribute("data-view")) === -1; });
      $("s-nav").hidden = views.length < 2;
      show(parts[1] || "resumen", false);
      $("s-foot").textContent = "Vista de solo lectura preparada por vuestro equipo de L'Amore. Este enlace es privado: compartidlo solo con quien queráis. " +
        "Se actualiza en cuanto cambia algo; recargad la página para ver lo último.";
    }, fail);
  }

  // Copiar la cuenta bancaria de un proveedor.
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-copy]");
    if (!b) return;
    var value = b.getAttribute("data-copy");
    var done = function () {
      b.textContent = "Copiada";
      setTimeout(function () { b.textContent = "Copiar"; }, 1800);
    };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(value).then(done, function () {});
    else {
      var t = el("textarea", { readonly: true });
      t.value = value;
      document.body.appendChild(t);
      t.select();
      try { document.execCommand("copy"); done(); } catch (err) { /* sin portapapeles */ }
      t.remove();
    }
  });

  // Otro enlace pegado en la barra (otro token): volver a cargar. Cambiar de sección no recarga.
  window.addEventListener("hashchange", function () {
    if (location.hash.slice(1).split("/")[0].toLowerCase() !== token) location.reload();
    else show(location.hash.split("/")[1] || "resumen", true);
  });
  load();
})();
