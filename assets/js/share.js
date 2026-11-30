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
    var toHire = items.filter(function (it) { return !it.contracted; });
    var paid = sum(items, function (it) { return Number(it.paid || 0); });
    var owed = sum(hired, pending);
    var late = hired.filter(function (it) { return pending(it) > 0 && ui.daysUntil(it.due_date) < 0; });
    var total = data.wedding.budget_total != null ? Number(data.wedding.budget_total) : null;
    var committed = sum(hired, forecast);

    box.appendChild(el("div", { className: "stats stats--compact" }, [
      stat("Proveedores contratados", hired.length + " de " + items.length, total != null ? "Presupuesto total " + ui.fmtMoney(total, true) : null),
      stat("Contratado", ui.fmtMoney(committed, true), "Previsto en total " + ui.fmtMoney(sum(items, forecast), true)),
      stat("Abonado", ui.fmtMoney(paid, true)),
      stat("Pendiente por abonar", ui.fmtMoney(owed, true),
        late.length ? late.length + (late.length === 1 ? " pago vencido" : " pagos vencidos") : toHire.length ? toHire.length + " por contratar" : null,
        late.length > 0)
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
          el("span", null, [el("strong", { text: it.vendor || it.concept }), el("small", { text: (it.vendor ? it.concept + " · " : "") + when })]),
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

  function fail() {
    $("s-loading").hidden = true;
    $("s-error").hidden = false;
  }

  function load() {
    var token = decodeURIComponent(location.hash.slice(1)).trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(token)) return fail();
    sb.rpc("get_shared_wedding", { p_token: token }).then(function (r) {
      if (r.error || !r.data) return fail();
      var data = r.data;
      $("s-loading").hidden = true;
      $("s-content").hidden = false;
      renderHead(data);
      if (data.show_budget) {
        $("s-budget-box").hidden = false;
        renderBudget(data);
      }
      if (data.show_seating) {
        $("s-plan-box").hidden = false;
        window.LAmore.seating.plan($("s-plan"), data.wedding, {
          readOnly: true, data: { tables: data.tables || [], guests: data.guests || [] }
        });
      }
      $("s-foot").textContent = "Vista de solo lectura preparada por vuestro equipo de L'Amore. Este enlace es privado: compartidlo solo con quien queráis. " +
        "Se actualiza en cuanto cambia algo; recargad la página para ver lo último.";
    }, fail);
  }

  window.addEventListener("hashchange", function () { location.reload(); });
  load();
})();
