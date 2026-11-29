/* Public profile + anonymous message page.
 *
 * Root cause of the old "profile flashes then /404.html" bug: the old code did
 *   var r = await sb.rpc(...); var p = r.data && r.data[0]; if (!p) location.replace("/404.html")
 * It never looked at r.error, never caught exceptions, and treated every failure
 * (network error, bad key, CSP block, RPC error, odd response shape) as "profile
 * does not exist". Now only a SUCCESSFUL lookup that returns zero rows shows 404.
 */
(function () {
  var $ = UI.$, pub = null, slug = "", profile = null, sending = false, attach = null;

  // ---- slug parsing -------------------------------------------------------
  function getSlug() {
    var parts = location.pathname.split("/").filter(Boolean);
    var s = "";
    if (parts[0] === "u" && parts[1]) s = parts[1];
    else if (parts.length === 1 && /^u(\.html)?$/i.test(parts[0])) s = new URLSearchParams(location.search).get("s") || "";
    try { s = decodeURIComponent(s); } catch (e) {}
    return s.trim().toLowerCase();
  }

  // ---- lookup with error classification ------------------------------------
  // returns {kind: "ok"|"notfound"|"network"|"config"|"rpc"|"format", profile?, detail?}
  async function lookup() {
    var CFG = window.CONFIG || {};
    if (!window.supabase) return { kind: "config", detail: "Supabase library did not load (blocked network, CSP, or CDN down)." };
    if (!CFG.SUPABASE_URL || /^YOUR_/.test(CFG.SUPABASE_URL) || !CFG.SUPABASE_ANON_KEY || /^YOUR_/.test(CFG.SUPABASE_ANON_KEY))
      return { kind: "config", detail: "config.js still has placeholder values." };
    var r;
    try {
      // Anonymous, session-less client: a public page must never depend on (or be broken by)
      // a stale or expired login token stored in this browser.
      pub = pub || supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
      r = await pub.rpc("get_public_profile", { p_slug: slug });
    }
    catch (e) { return { kind: "network", detail: String(e && e.message || e) }; }
    if (r.error) {
      var m = String(r.error.message || ""), st = r.status || 0, code = String(r.error.code || "");
      if (!st || /failed to fetch|networkerror|load failed|network request/i.test(m)) return { kind: "network", detail: m };
      if (st === 401 || st === 403 || /invalid api key|jwt|apikey/i.test(m)) return { kind: "config", detail: "HTTP " + st + ": " + m };
      if (st >= 500 || st === 429 || st === 408) return { kind: "network", detail: "HTTP " + st + ": " + m };
      return { kind: "rpc", detail: "HTTP " + st + " " + code + ": " + m };
    }
    var d = r.data;
    if (Array.isArray(d)) {
      if (!d.length) return { kind: "notfound" };
      d = d[0];
    }
    if (d && typeof d === "object" && typeof d.display_name === "string" && typeof d.prompt === "string")
      return { kind: "ok", profile: { display_name: d.display_name, prompt: d.prompt, accepting: d.accepting !== false, avatar: Backend.avatarUrlOf(d), badge: typeof d.badge_name === "string" ? d.badge_name : "", look: { theme: d.theme, border: d.border, decoration: d.decoration, effect: d.effect } } };
    return { kind: "format", detail: "Unexpected response: " + JSON.stringify(d).slice(0, 120) };
  }

  var PROBLEMS = {
    network: ["Can't reach ME2U right now", "Check your connection and try again. The profile may still exist."],
    config: ["ME2U isn't set up correctly", "The app couldn't connect to its server. If you own this site, check assets/js/config.js and your Content Security Policy."],
    rpc: ["We couldn't load this profile", "The server returned an error. Please try again in a moment."],
    format: ["We couldn't load this profile", "The server sent an unexpected response. Please try again in a moment."]
  };
  function show(id) {
    ["loading", "problem", "off", "main"].forEach(function (s) { $("#" + s).hidden = s !== id; });
    document.body.setAttribute("aria-busy", id === "loading");
  }
  function problem(kind, detail) {
    var p = PROBLEMS[kind] || PROBLEMS.rpc;
    $("#pTitle").textContent = p[0]; $("#pText").textContent = p[1];
    console.error("[ME2U] profile lookup failed:", kind, detail || "");
    show("problem");
  }

  async function load() {
    slug = getSlug();
    if (!/^[a-z0-9_-]{1,32}$/.test(slug)) { location.replace("/404.html"); return; } // can never be a real slug
    show("loading");
    var res = await lookup();
    if (res.kind === "network") { // one quiet automatic retry for transient failures
      await new Promise(function (r) { setTimeout(r, 900); });
      res = await lookup();
    }
    if (res.kind === "notfound") { location.replace("/404.html"); return; }
    if (res.kind !== "ok") { problem(res.kind, res.detail); return; }
    profile = res.profile;
    render();
  }
  $("#retry").onclick = load;

  // ---- profile UI -------------------------------------------------------------
  function render() {
    var p = profile, url = location.origin + "/u/" + slug;
    document.title = p.display_name + " | ME2U";
    $("#who").textContent = "Send " + p.display_name + " a message";
    $("#prompt").textContent = p.prompt;
    UI.setAvatar($("#av"), p.display_name, p.avatar); $("#av").classList.add("xl"); UI.setAvatar($("#offAv"), p.display_name, p.avatar);
    // Cosmetic looks unlocked through referrals (validated server-side; format re-checked here before use as CSS classes).
    var card = $(".pub-card"), cls = ["theme", "border", "decoration", "effect"].map(function (k) { var v = p.look && p.look[k]; return typeof v === "string" && /^[a-z]+:[a-z]+$/.test(v) ? "lk-" + v.replace(":", "-") : ""; }).filter(Boolean);
    if (card) card.className = "card pub-card " + cls.join(" ");
    if (p.badge && card && !$(".badge-pill", card)) card.appendChild(UI.el("span", { class: "badge-pill" }, [UI.icon("medal"), p.badge]));
    $("#note").textContent = p.display_name + " can’t see who you are. Abusive messages can be reported.";
    $("#doneTitle").textContent = p.display_name + " will see it soon";
    $("#shareBtn").hidden = false;
    $("#shareBtn").onclick = function () {
      Share.sheet({ url: url, name: p.display_name, text: "Send " + p.display_name + " an anonymous message on ME2U", title: "Share this profile" });
    };
    if (!p.accepting) { show("off"); return; }
    show("main"); initForm();
  }

  function setBtn() { $("#send").disabled = sending || $("#body").value.trim().length < 1; }

  var inited = false;
  function initForm() {
    if (inited) return; inited = true;
    var ta = $("#body");
    ta.oninput = function () {
      var n = ta.value.length; $("#n").textContent = n;
      $("#count").classList.toggle("max", n >= 500); setBtn();
    };
    // Picture attachments: the picker always works for previewing; sending pictures only when the server side is enabled.
    attach = Attach.mount($("#attachHost"), { onChange: syncNotice });
    var notice = $("#attachNotice");
    function syncNotice(files) {
      var has = files && files.length, off = !Backend.messageAttachmentsEnabled();
      notice.hidden = !(has && off);
      if (has && off) notice.textContent = "Sending pictures isn’t switched on yet. You can preview them, but remove them to send your text.";
    }
    $("#again").onclick = function () {
      ta.value = ""; $("#n").textContent = "0"; $("#count").classList.remove("max"); attach.clear(); setBtn();
      $("#done").hidden = true; $("#form").hidden = false; ta.focus();
    };
    $("#form").onsubmit = submit;
  }

  function progress(p) { // p in 0..1, or null to hide
    $("#upWrap").hidden = p == null;
    if (p == null) return;
    $("#upBar").style.width = Math.round(p * 100) + "%";
    $("#upTxt").textContent = p >= 1 ? "Waiting for confirmation…" : "Uploading pictures… " + Math.round(p * 100) + "%";
  }

  var ERR = { 400: "Please check your message and try again.", 403: "This message was blocked. Try again.", 404: "This profile no longer exists.", 409: "You already sent that message.", 413: "Those pictures are too large.", 415: "That picture type isn’t supported.", 429: "Too many messages. Try again later." };
  async function submit(e) {
    e.preventDefault();
    if (sending) return;
    var err = $("#err"), body = $("#body").value.trim(), files = attach ? attach.files() : [];
    err.textContent = "";
    if (!body) { err.textContent = "Write something first."; $("#body").setAttribute("aria-invalid", "true"); $("#body").focus(); return; }
    $("#body").setAttribute("aria-invalid", "false");
    if (body.length > 500) { err.textContent = "Messages can be up to 500 characters."; return; }
    if (files.length && !Backend.messageAttachmentsEnabled()) { err.textContent = "Sending pictures isn’t switched on yet. Remove the pictures to send your text."; return; }
    sending = true; setBtn(); attach.setDisabled(true); $("#send").textContent = files.length ? "Uploading…" : "Sending…";
    if (files.length) progress(0);
    var r = await Backend.sendMessage({ slug: slug, body: body, files: files, onProgress: progress });
    progress(null); sending = false; attach.setDisabled(false); $("#send").textContent = "Send message";
    if (r.ok) { $("#form").hidden = true; $("#done").hidden = false; window.scrollTo(0, 0); }   // success only on a real 2xx
    else err.textContent = r.error || (r.network ? "Network error. Check your connection and try again." : ERR[r.status] || "Something went wrong. Please try again.");
    setBtn();
  }

  load();
})();
