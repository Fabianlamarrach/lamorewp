/* ==========================================================
   Formularios de login, registro y recuperación de contraseña.
   La autenticación y los roles viven en session.js
   (window.LAmore.auth); aquí solo se valida y se redirige.
   ========================================================== */
(function () {
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  var auth = window.LAmore.auth;
  var login = document.getElementById("login-form");
  var register = document.getElementById("register-form");
  var recovering = /type=recovery/.test(location.hash);

  function setError(input, msg) {
    var field = input.closest(".field");
    var out = field && field.querySelector(".field__error");
    if (field) field.classList.toggle("is-invalid", !!msg);
    if (out) out.textContent = msg || "";
    return !msg;
  }

  function showMessage(form, text, ok) {
    var box = form.querySelector(".form__message");
    if (!box) return;
    box.textContent = text;
    box.className = "form__message is-visible " + (ok ? "form__message--ok" : "form__message--error");
  }

  function setBusy(form, busy) {
    var btn = form.querySelector('[type="submit"]');
    if (btn) btn.disabled = busy;
  }

  // Botón con un ojo para mostrar u ocultar la contraseña.
  var EYE = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  var EYE_OFF = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.7 10.7 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1M6.6 6.6C3.7 8.4 2 12 2 12s3.5 7 10 7c1.8 0 3.4-.5 4.7-1.3"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';

  function addPasswordToggles(root) {
    root.querySelectorAll('input[type="password"]').forEach(function (input) {
      if (input.parentNode.classList.contains("password")) return;
      var wrap = document.createElement("div");
      wrap.className = "password";
      input.parentNode.insertBefore(wrap, input);
      wrap.appendChild(input);
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "password__toggle";
      btn.setAttribute("aria-controls", input.id);
      function sync() {
        var shown = input.type === "text";
        btn.innerHTML = shown ? EYE_OFF : EYE;
        btn.setAttribute("aria-label", shown ? "Ocultar contraseña" : "Mostrar contraseña");
        btn.setAttribute("aria-pressed", shown ? "true" : "false");
      }
      btn.addEventListener("click", function () {
        input.type = input.type === "password" ? "text" : "password";
        sync();
        input.focus();
      });
      sync();
      wrap.appendChild(btn);
    });
  }

  addPasswordToggles(document);

  // Si ya hay sesión, login y registro llevan directamente al panel
  // (también al volver del enlace de confirmación del correo).
  if ((login || register) && !recovering) {
    auth.me().then(function (me) { if (me) location.replace(auth.homeFor(me)); }, function () {});
  }

  // ---------- Login ----------
  if (login) {
    login.addEventListener("submit", function (e) {
      e.preventDefault();
      var email = login.email, pass = login.password;
      var valid = [
        setError(email, EMAIL_RE.test(email.value.trim()) ? "" : "Introduce un correo válido."),
        setError(pass, pass.value ? "" : "Introduce tu contraseña.")
      ].every(Boolean);
      if (!valid) return;

      setBusy(login, true);
      auth.login(email.value, pass.value, login.remember.checked)
        .then(function (user) {
          if (!user) throw new Error("Tu cuenta no tiene perfil. Escríbenos y lo revisamos.");
          location.href = auth.homeFor(user);
        })
        .catch(function (err) {
          showMessage(login, err.message, false);
          setBusy(login, false);
        });
    });

    // ¿Olvidaste tu contraseña? -> envía el enlace al correo escrito arriba.
    var forgot = document.querySelector("[data-forgot]");
    if (forgot) {
      forgot.addEventListener("click", function (e) {
        e.preventDefault();
        if (!setError(login.email, EMAIL_RE.test(login.email.value.trim()) ? "" : "Escribe aquí tu correo y vuelve a pulsar «¿Olvidaste tu contraseña?».")) {
          login.email.focus();
          return;
        }
        auth.resetPassword(login.email.value)
          .then(function () { showMessage(login, "Si existe una cuenta con ese correo, te hemos enviado un enlace para crear una contraseña nueva.", true); })
          .catch(function (err) { showMessage(login, err.message, false); });
      });
    }

    // Vuelta desde el enlace de recuperación: pedir la contraseña nueva.
    if (recovering) {
      var box = login.parentNode;
      box.querySelector("h1").textContent = "Nueva contraseña";
      box.querySelector("h1 + p").textContent = "Elige una contraseña nueva para tu cuenta.";
      login.hidden = true;
      var reset = document.createElement("form");
      reset.className = "form";
      reset.noValidate = true;
      reset.innerHTML =
        '<div class="form__message" role="status"></div>' +
        '<div class="field"><label for="new-password">Contraseña nueva</label>' +
        '<input type="password" id="new-password" name="password" autocomplete="new-password" minlength="8" required>' +
        '<span class="field__error"></span></div>' +
        '<button class="btn btn--block" type="submit">Guardar contraseña</button>';
      login.parentNode.insertBefore(reset, login);
      addPasswordToggles(reset);
      reset.addEventListener("submit", function (e) {
        e.preventDefault();
        if (!setError(reset.password, reset.password.value.length >= 8 ? "" : "Mínimo 8 caracteres.")) return;
        setBusy(reset, true);
        auth.client.auth.updateUser({ password: reset.password.value })
          .then(function (r) {
            if (r.error) throw new Error(auth.friendly(r.error));
            return auth.me();
          })
          .then(function (me) { location.href = auth.homeFor(me); })
          .catch(function (err) {
            showMessage(reset, err.message, false);
            setBusy(reset, false);
          });
      });
    }
  }

  // ---------- Registro (siempre crea una cuenta de pareja) ----------
  if (register) {
    register.addEventListener("submit", function (e) {
      e.preventDefault();
      var f = register;
      var valid = [
        setError(f.name, f.name.value.trim() ? "" : "Indica tu nombre."),
        setError(f.partner, f.partner.value.trim() ? "" : "Indica el nombre de tu pareja."),
        setError(f.email, EMAIL_RE.test(f.email.value.trim()) ? "" : "Introduce un correo válido."),
        setError(f.password, f.password.value.length >= 8 ? "" : "Mínimo 8 caracteres."),
        setError(f.confirm, f.confirm.value === f.password.value && f.confirm.value ? "" : "Las contraseñas no coinciden."),
        setError(f.terms, f.terms.checked ? "" : "Debes aceptar los términos y la política de privacidad.")
      ].every(Boolean);
      if (!valid) return;

      setBusy(register, true);
      auth.register({
        name: f.name.value,
        partner: f.partner.value,
        email: f.email.value,
        weddingDate: f.date.value,
        password: f.password.value
      })
        .then(function (res) {
          if (res.needsConfirmation) {
            register.reset();
            showMessage(register, "¡Cuenta creada! Te hemos enviado un correo: pulsa el enlace para confirmarla y luego inicia sesión.", true);
            setBusy(register, false);
            return;
          }
          location.href = auth.homeFor(res.user);
        })
        .catch(function (err) {
          showMessage(register, err.message, false);
          setBusy(register, false);
        });
    });
  }

  // Limpia el error al escribir
  document.querySelectorAll(".form input").forEach(function (input) {
    input.addEventListener("input", function () { setError(input, ""); });
    input.addEventListener("change", function () { setError(input, ""); });
  });
})();
