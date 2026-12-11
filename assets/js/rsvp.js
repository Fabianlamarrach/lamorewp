/* ==========================================================
   Página del invitado (confirmar.html#<token>): confirma su
   asistencia sin iniciar sesión. El token es el del formulario
   (enlace general, 64 caracteres) o el del invitado (enlace
   personal, 32). Lee con get_rsvp_form y guarda con submit_rsvp.
   ========================================================== */
(function () {
  var auth = window.LAmore.auth;
  var sb = auth.client;
  var $ = function (id) { return document.getElementById(id); };

  var token = (location.hash.slice(1).split(/[/?]/)[0] || "").toLowerCase();

  function fail() {
    $("r-loading").hidden = true;
    $("r-error").hidden = false;
  }

  function cleanError(err) {
    // Los mensajes de submit_rsvp ya están pensados para el invitado; los de red, no.
    var msg = auth.friendly(err);
    return new Error(msg.replace(/^.*?ERROR:\s*/, ""));
  }

  if (!/^([0-9a-f]{32}|[0-9a-f]{64})$/.test(token)) return fail();

  sb.rpc("get_rsvp_form", { p_token: token }).then(function (r) {
    if (r.error || !r.data) return fail();
    var data = r.data;
    $("r-loading").hidden = true;
    var w = data.wedding || {};
    var names = [w.partner1_name, w.partner2_name].filter(Boolean).join(" & ");
    if (names) document.title = "Confirma tu asistencia · " + names;

    window.LAmore.rsvpForm.render($("r-form"), data, {
      onSubmit: function (p) {
        return sb.rpc("submit_rsvp", {
          p_token: token, p_name: p.name, p_attending: p.attending, p_answers: p.answers
        }).then(function (res) {
          if (res.error) throw cleanError(res.error);
          return res.data;
        });
      }
    });
  }, fail);

  // Si cambian el # (otro enlace en la misma pestaña), se carga el nuevo.
  window.addEventListener("hashchange", function () { location.reload(); });
})();
