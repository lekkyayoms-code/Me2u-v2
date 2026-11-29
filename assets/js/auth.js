(function () {
  var $ = UI.$, mode = "signup";
  var recovery = location.hash.indexOf("type=recovery") > -1;
  var pwShown = false;
  // Referral code from /join/CODE or ?ref=CODE. Kept in this browser until sign-up; the server decides whether it counts.
  var refCode = (function () {
    var c = "";
    var m = location.pathname.match(/^\/join\/([A-Za-z0-9]{4,16})\/?$/);
    if (m) c = m[1]; else c = new URLSearchParams(location.search).get("ref") || "";
    c = c.toUpperCase();
    if (/^[A-Z2-9]{6,12}$/.test(c)) { try { localStorage.setItem("me2u_ref", c); } catch (e) {} return c; }
    try { c = localStorage.getItem("me2u_ref") || ""; } catch (e) { c = ""; }
    return /^[A-Z2-9]{6,12}$/.test(c) ? c : "";
  })();

  function say(el, text, kind) { el.textContent = text || ""; el.className = "msg-line" + (kind ? " " + kind : ""); }
  function invalid(input, bad) { input.setAttribute("aria-invalid", bad ? "true" : "false"); }

  function setMode(m, keepUrl) {
    mode = m;
    var up = m === "signup";
    UI.$$(".su").forEach(function (e) { e.hidden = !up; });
    $("#tab-up").classList.toggle("on", up); $("#tab-in").classList.toggle("on", !up);
    $("#tab-up").setAttribute("aria-selected", up); $("#tab-in").setAttribute("aria-selected", !up);
    $("#go").textContent = up ? "Create my link" : "Log in";
    $("#forgot").hidden = up;
    $("#password").autocomplete = up ? "new-password" : "current-password";
    $("#password").placeholder = up ? "At least 8 characters" : "Your password";
    say($("#msg"), "");
    ["#email", "#password", "#name"].forEach(function (s) { invalid($(s), false); });
    if (!keepUrl && !recovery) { try { history.replaceState(null, "", up ? location.pathname : location.pathname + "#login"); } catch (e) {} }
  }
  $("#tab-up").onclick = function () { setMode("signup"); };
  $("#tab-in").onclick = function () { setMode("login"); };

  function showPw(on) {
    pwShown = on;
    $("#password").type = on ? "text" : "password";
    var b = $("#pwtoggle"); b.textContent = ""; b.appendChild(UI.icon(on ? "eyeoff" : "eye"));
    b.setAttribute("aria-label", on ? "Hide password" : "Show password");
  }
  $("#pwtoggle").onclick = function () { showPw(!pwShown); };
  showPw(false);

  // Install button + theme switch (landing page extras).
  var ib = $("#installBtn");
  function syncInstall() { ib.hidden = PWA.isStandalone(); }
  ib.onclick = function () { PWA.install(); }; syncInstall(); PWA.onChange(syncInstall);
  $("#themeHost").appendChild(UI.themeControl());
  function paintThemeIcon() { var tg = $("#themeToggle"); tg.textContent = ""; tg.appendChild(UI.icon(Theme.isDark() ? "sun" : "moon")); }
  paintThemeIcon(); document.addEventListener("themechange", paintThemeIcon);
  $("#themeToggle").onclick = function () { Theme.set(Theme.isDark() ? "light" : "dark"); };
  $("#topLogin").onclick = function () { setMode("login"); $("#authCard").scrollIntoView({ behavior: "smooth", block: "center" }); setTimeout(function () { $("#email").focus({ preventScroll: true }); }, 250); };

  if (refCode) { $("#refBanner").hidden = false; }
  // Returning visitors (or #login links) land on the Log in tab.
  var returning = false;
  try { returning = localStorage.getItem("me2u_returning") === "1"; } catch (e) {}
  setMode(location.hash === "#login" || (returning && !refCode && location.hash !== "#signup") ? "login" : "signup", true);

  sb.auth.getSession().then(function (r) {
    if (r.data && r.data.session && !recovery) location.href = "/dashboard.html";
  });
  // Views: authForm (sign up / log in), forgotForm (request link), resetForm (choose new password after email link)
  function view(v) {
    $("#authForm").hidden = v !== "auth"; $("#forgotForm").hidden = v !== "forgot"; $("#resetForm").hidden = v !== "reset";
    $(".tabs").hidden = v !== "auth";
  }
  function showReset() { view("reset"); $("#newpw").focus(); }
  if (recovery) showReset();
  sb.auth.onAuthStateChange(function (ev) { if (ev === "PASSWORD_RECOVERY") showReset(); });

  $("#authForm").onsubmit = async function (e) {
    e.preventDefault();
    var msg = $("#msg"), email = $("#email").value.trim(), password = $("#password").value;
    say(msg, "");
    var emailOk = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email);
    invalid($("#email"), !emailOk); invalid($("#password"), false);
    if (!emailOk) { say(msg, "Please enter a valid email address.", "err"); $("#email").focus(); return; }
    if (!password) { invalid($("#password"), true); say(msg, "Please enter your password.", "err"); $("#password").focus(); return; }
    if (mode === "signup") {
      if (password.length < 8) { invalid($("#password"), true); say(msg, "Password must be at least 8 characters.", "err"); $("#password").focus(); return; }
      if (!$("#age").checked) { say(msg, "Please confirm you are 13 or older.", "err"); $("#age").focus(); return; }
    }
    var btn = $("#go"), label = btn.textContent;
    btn.disabled = true; btn.textContent = mode === "signup" ? "Creating…" : "Logging in…";
    var r;
    try {
      r = mode === "signup"
        ? await sb.auth.signUp({ email: email, password: password, options: { data: Object.assign({ display_name: $("#name").value.trim() }, refCode ? { referral_code: refCode } : {}) } })
        : await sb.auth.signInWithPassword({ email: email, password: password });
    } catch (x) { r = { error: x }; }
    btn.disabled = false; btn.textContent = label;
    if (r.error) { say(msg, UI.authError(r.error), "err"); return; }
    try { localStorage.setItem("me2u_returning", "1"); if (mode === "signup") localStorage.removeItem("me2u_ref"); } catch (x) {}
    if (r.data && r.data.session) { location.href = "/dashboard.html"; return; }
    // Supabase hides "email already exists" by returning a user with no identities.
    if (mode === "signup" && r.data && r.data.user && r.data.user.identities && !r.data.user.identities.length) {
      say(msg, "That email already has an account. Try logging in.", "err"); return;
    }
    say(msg, "Check your email to confirm, then log in.", "ok");
  };

  $("#forgot").onclick = function () { $("#femail").value = $("#email").value.trim(); view("forgot"); $("#femail").focus(); };
  $("#backLogin").onclick = function () { say($("#fmsg"), ""); view("auth"); };
  $("#forgotForm").onsubmit = async function (e) {
    e.preventDefault();
    var email = $("#femail").value.trim(), msg = $("#fmsg");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { invalid($("#femail"), true); say(msg, "Please enter a valid email address.", "err"); $("#femail").focus(); return; }
    invalid($("#femail"), false);
    var btn = $("#sendReset"), label = btn.textContent; btn.disabled = true; btn.textContent = "Sending…";
    var r;
    try { r = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + "/index.html" }); } catch (x) { r = { error: x }; }
    btn.disabled = false; btn.textContent = label;
    if (r.error) say(msg, UI.authError(r.error), "err"); else say(msg, "If that email has an account, a reset link is on its way. Check your inbox.", "ok");
  };

  $("#resetForm").onsubmit = async function (e) {
    e.preventDefault();
    var pw = $("#newpw").value, msg = $("#rmsg");
    if (pw.length < 8) { invalid($("#newpw"), true); say(msg, "Password must be at least 8 characters.", "err"); return; }
    invalid($("#newpw"), false);
    var btn = $("#savepw"); btn.disabled = true;
    var r; try { r = await sb.auth.updateUser({ password: pw }); } catch (x) { r = { error: x }; }
    btn.disabled = false;
    if (r.error) { say(msg, UI.authError(r.error), "err"); return; }
    location.href = "/dashboard.html";
  };
})();
