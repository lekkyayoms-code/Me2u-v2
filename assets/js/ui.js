/* Shared UI helpers: DOM, icons, toast, sheets, confirm, clipboard, time, avatars, byte formatting. */
(function () {
  var UI = window.UI = {};
  UI.$ = function (s, r) { return (r || document).querySelector(s); };
  UI.$$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  UI.el = function (tag, props, kids) {
    var e = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) {
      var v = props[k];
      if (v == null || v === false) return;
      if (k === "class") e.className = v;
      else if (k === "text") e.textContent = v;
      else if (k.slice(0, 2) === "on") e[k] = v;
      else if (k === "style") e.style.cssText = v;   /* CSSOM write: allowed by the CSP (an attribute write is blocked) */
      else e.setAttribute(k, v === true ? "" : v);
    });
    (kids || []).forEach(function (c) { if (c != null) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  };

  // Static, trusted SVG strings only (never user content). Outline icons inherit stroke from CSS (.i).
  var ICONS = {
    inbox: '<path d="M4 13l2.5-7.5A2 2 0 018.4 4h7.2a2 2 0 011.9 1.5L20 13v5a2 2 0 01-2 2H6a2 2 0 01-2-2v-5z"/><path d="M4 13h4l1 2h6l1-2h4"/>',
    share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 10.6l6.8-4M8.6 13.4l6.8 4"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 012-2h9"/>',
    link: '<path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 00-5.7 0l-3 3A4 4 0 0011 18.7l1-1"/>',
    download: '<path d="M12 4v11m0 0l-4-4m4 4l4-4M5 20h14"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    eyeoff: '<path d="M3 3l18 18M10.6 5.1A10 10 0 0112 5c6.5 0 10 7 10 7a17 17 0 01-3.2 4M6.5 6.6A17 17 0 002 12s3.5 7 10 7a10 10 0 004.1-.9M9.9 9.9a3 3 0 004.2 4.2"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    refresh: '<path d="M20 11a8 8 0 10-2.3 5.7M20 4v7h-7"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    checkall: '<path d="M2 12.5l4.5 4.5L15 8.5M10 16l1 1L21 7.5"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.8"/><path d="M21 16l-5-5-8 8"/>',
    camera: '<path d="M4 8h3l1.5-2h7L17 8h3a1 1 0 011 1v9a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1z"/><circle cx="12" cy="13" r="3.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    moon: '<path d="M20 14.5A8.5 8.5 0 119.5 4a7 7 0 0010.5 10.5z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    flag: '<path d="M5 21V4m0 0h11l-2 4 2 4H5"/>',
    palette: '<path d="M12 3a9 9 0 100 18c1.4 0 2-1 1.5-2.2-.5-1.2.3-2.3 1.6-2.3H17a4 4 0 004-4c0-5-4-9.5-9-9.5z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="15" cy="7.5" r="1"/>',
    bell: '<path d="M6 16V11a6 6 0 1112 0v5l1.5 2h-15L6 16zM10 21h4"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 118 0v3"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0116 0"/>',
    phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    home: '<path d="M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10"/>',
    gift: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M5 12v8a1 1 0 001 1h12a1 1 0 001-1v-8M7.5 8a2.5 2.5 0 110-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 110 5"/>',
    trophy: '<path d="M8 4h8v5a4 4 0 01-8 0V4zM8 6H4a3 3 0 003 4M16 6h4a3 3 0 01-3 4M12 13v4M8 21h8M10 17h4"/>',
    star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9L12 3z"/>',
    medal: '<circle cx="12" cy="15" r="5"/><path d="M8.5 11L6 3h4l2 4 2-4h4l-2.5 8"/>',
    open: '<path d="M7 17L17 7M9 7h8v8"/>',
    chevron: '<path d="M9 5l7 7-7 7"/>',
    history: '<path d="M3 12a9 9 0 109-9 9 9 0 00-6.4 2.6L3 8M3 3v5h5M12 7v5l3 2"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0113 0M16 4.5a3.5 3.5 0 010 7M18.5 14.5A6.5 6.5 0 0121.5 20"/>',
    more: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
    sort: '<path d="M7 4v16m0 0l-3-3m3 3l3-3M17 20V4m0 0l-3 3m3-3l3 3"/>',
    alert: '<path d="M12 3l10 18H2L12 3zM12 10v5M12 18v.5"/>',
    text: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',
    layout: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 9h18M9 21V9"/>',
    sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16z"/>',
    sliders: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
    qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h3M20 17v4"/>',
    install: '<path d="M12 3v12m0 0l-4-4m4 4l4-4"/><rect x="4" y="17" width="16" height="4" rx="1.5"/>',
    logout: '<path d="M9 4H6a2 2 0 00-2 2v12a2 2 0 002 2h3M16 8l4 4-4 4M20 12H9"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
    crop: '<path d="M6 2v14a2 2 0 002 2h14M2 6h14a2 2 0 012 2v14"/>',
    rotate: '<path d="M4 12a8 8 0 018-8 8 8 0 016 2.7L20 9M20 4v5h-5M20 12a8 8 0 01-8 8 8 8 0 01-6-2.7L4 15M4 20v-5h5"/>',
    whatsapp: '<path d="M3 21l1.6-5A8.5 8.5 0 1112 20.5a8.4 8.4 0 01-4-1z"/><path d="M9 8.5c0 3 2.5 5.5 5.5 5.5l1-1.3-2-1-.8.8c-1-.4-1.8-1.2-2.2-2.2l.8-.8-1-2z"/>',
    biz: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5h6v2M3 13h18"/>',
    telegram: '<path d="M21 4L3 11l6 2 2 6 3-4 5 4z"/><path d="M9 13l12-9"/>',
    facebook: '<path d="M14 8h3V4h-3a4 4 0 00-4 4v3H7v4h3v6h4v-6h3l1-4h-4V8.5c0-.3.2-.5.5-.5z"/>',
    messenger: '<path d="M12 3a9 9 0 00-9 9c0 3 1.5 5.5 4 7v3l3-1.7c.7.2 1.3.2 2 .2a9 9 0 000-18z"/><path d="M7 13l4-4 2 2 4-3-4 5-2-2z"/>',
    x: '<path d="M4 4l16 16M20 4L4 20"/>',
    apps: '<rect x="4" y="4" width="6" height="6" rx="1.5"/><rect x="14" y="4" width="6" height="6" rx="1.5"/><rect x="4" y="14" width="6" height="6" rx="1.5"/><rect x="14" y="14" width="6" height="6" rx="1.5"/>',
    award: '<circle cx="12" cy="9" r="6"/><path d="M8.5 14L7 22l5-3 5 3-1.5-8"/>',
    shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
    file: '<path d="M14 3H6a2 2 0 00-2 2v14a2 2 0 002 2h12a2 2 0 002-2V9zM14 3v6h6M8 13h8M8 17h5"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/>',
    wifioff: '<path d="M2 8.8A15 15 0 016 6.4M22 8.8A15 15 0 0012 5M5 12.5a10 10 0 015-2.7M19 12.5a10 10 0 00-3-2.2M8.5 16a5 5 0 013.5-1.4M12 19.5h.01M3 3l18 18"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
    cloud: '<path d="M7 18a4.5 4.5 0 01-.6-8.96A6 6 0 0118 10.5a3.75 3.75 0 01-.5 7.5z"/>',
    send: '<path d="M22 2L11 13M22 2l-7 20-4-9-9-4z"/>',
    frame: '<rect x="3" y="3" width="18" height="18" rx="3"/><rect x="8" y="8" width="8" height="8" rx="1"/>',
    spark: '<path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"/>',
    edit: '<path d="M4 20h4L19 9a2.8 2.8 0 00-4-4L4 16v4zM13.5 6.5l4 4"/>',
    chat: '<path d="M4 5h16v11H9l-5 4V5z"/>'
  };
  UI.icon = function (name) {
    var w = document.createElement("span");
    w.innerHTML = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + (ICONS[name] || "") + "</svg>";
    return w.firstChild;
  };
  UI.hasIcon = function (n) { return !!ICONS[n]; };

  var toastT, toastEl;
  UI.toast = function (m, kind) {
    if (!toastEl) {
      toastEl = UI.el("div", { class: "toast", role: "status", "aria-live": "polite" });
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = m;
    toastEl.classList.toggle("bad", kind === "error");
    void toastEl.offsetWidth;
    toastEl.classList.add("on");
    clearTimeout(toastT);
    toastT = setTimeout(function () { toastEl.classList.remove("on"); }, kind === "error" ? 4200 : 2200);
  };

  // Modal bottom sheet (centered dialog on wide screens).
  // opts: {title, desc, body: Node, buttons: [{label, cls, onClick(close, btn), keepOpen, value}], onClose, stack, wide, full}
  UI.sheet = function (opts) {
    var prev = document.activeElement, closed = false;
    var ov = UI.el("div", { class: "ov" });
    var titleId = "sh" + Math.random().toString(36).slice(2, 8);
    var box = UI.el("div", { class: "shsheet" + (opts.wide ? " wide" : "") + (opts.full ? " full" : ""), role: "dialog", "aria-modal": "true", "aria-labelledby": titleId });
    var x = UI.el("button", { class: "iconbtn", type: "button", "aria-label": "Close" }, [UI.icon("close")]);
    var head = UI.el("div", { class: "sh-head" }, [UI.el("div", {}, [UI.el("h2", { id: titleId, text: opts.title }), opts.desc ? UI.el("p", { class: "muted", text: opts.desc }) : null]), x]);
    box.appendChild(head);
    if (opts.body) box.appendChild(opts.body);
    function close(result) {
      if (closed) return; closed = true;
      document.removeEventListener("keydown", onKey, true);
      ov.classList.add("out");
      setTimeout(function () { ov.remove(); }, 160);
      if (!UI.$(".ov:not(.out)")) document.body.classList.remove("lock");
      try { prev && prev.focus && prev.focus(); } catch (e) {}
      if (opts.onClose) opts.onClose(result);
    }
    function onKey(e) {
      if (e.key === "Escape") { e.stopPropagation(); close(); return; }
      if (e.key !== "Tab") return;
      var f = UI.$$("button:not(:disabled),a[href],input:not(:disabled),textarea:not(:disabled),select:not(:disabled)", box).filter(function (n) { return n.offsetParent !== null; });
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
    if (opts.buttons && opts.buttons.length) {
      var bar = UI.el("div", { class: "btns" + (opts.stack ? " stack" : "") });
      opts.buttons.forEach(function (b) {
        bar.appendChild(UI.el("button", { class: "btn " + (b.cls || ""), type: "button", text: b.label, onclick: function () {
          if (b.onClick) b.onClick(close, this);
          if (!b.keepOpen) close(b.value);
        } }));
      });
      box.appendChild(bar);
    }
    x.onclick = function () { close(); };
    ov.onclick = function (e) { if (e.target === ov) close(); };
    ov.appendChild(box);
    document.body.appendChild(ov);
    document.body.classList.add("lock");
    document.addEventListener("keydown", onKey, true);
    var focusEl = UI.$("[data-autofocus]", box) || UI.$("button.btn", box) || x;
    setTimeout(function () { focusEl.focus(); }, 30);
    return { close: close, box: box };
  };

  UI.confirm = function (o) {
    return new Promise(function (resolve) {
      UI.sheet({
        title: o.title, desc: o.text,
        buttons: [
          { label: o.cancelLabel || "Cancel", cls: "alt", value: false },
          { label: o.confirmLabel || "Confirm", cls: o.danger ? "danger" : "", value: true }
        ],
        onClose: function (v) { resolve(v === true); }
      });
    });
  };

  UI.copy = function (text) {
    function legacy() {
      try {
        var t = UI.el("textarea", { readonly: true, "aria-hidden": "true" });
        t.value = text; t.className = "sr";
        document.body.appendChild(t); t.select(); t.setSelectionRange(0, text.length);
        var ok = document.execCommand("copy"); t.remove(); return ok;
      } catch (e) { return false; }
    }
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return legacy(); });
    }
    return Promise.resolve(legacy());
  };

  UI.ago = function (iso) {
    var d = new Date(iso), s = (Date.now() - d.getTime()) / 1000;
    if (isNaN(s)) return "";
    if (s < 60) return "Just now";
    if (s < 3600) return Math.floor(s / 60) + "m ago";
    if (s < 86400) return Math.floor(s / 3600) + "h ago";
    if (s < 172800) return "Yesterday";
    if (s < 604800) return Math.floor(s / 86400) + "d ago";
    return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
  };

  UI.bytes = function (n) {
    if (n < 1024) return n + " B";
    if (n < 1048576) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + " KB";
    return (n / 1048576).toFixed(2) + " MB";
  };

  UI.initial = function (name) { var c = Array.from(String(name || "?").trim())[0]; return (c || "?").toUpperCase(); };

  // Avatar: shows the picture when we have a URL that loads, otherwise a coloured initial.
  var AV_HUES = [248, 330, 20, 160, 200, 280, 40, 100];
  UI.hue = function (s) { var h = 0; String(s || "").split("").forEach(function (c) { h = (h * 31 + c.charCodeAt(0)) >>> 0; }); return AV_HUES[h % AV_HUES.length]; };
  UI.setAvatar = function (node, name, url) {
    node.textContent = "";
    node.style.setProperty("--av-h", UI.hue(name));
    node.classList.add("av");
    var fallback = UI.el("span", { class: "av-i", text: UI.initial(name) });
    node.appendChild(fallback);
    if (url) {
      var img = new Image();
      img.alt = ""; img.decoding = "async"; img.loading = "eager"; img.referrerPolicy = "no-referrer";
      img.onload = function () { node.textContent = ""; node.appendChild(img); };
      img.onerror = function () { /* keep the default initial avatar when the picture is missing */ };
      img.src = url;
    }
  };

  // Turn Supabase / network errors into plain language.
  UI.authError = function (err) {
    var m = String((err && err.message) || err || "");
    if (/invalid login/i.test(m)) return "Incorrect email or password.";
    if (/already registered|already been registered/i.test(m)) return "That email already has an account. Try logging in.";
    if (/email not confirmed/i.test(m)) return "Please confirm your email first, then log in.";
    if (/password should be|at least \d+ char/i.test(m)) return "Password must be at least 8 characters.";
    if (/rate limit|too many/i.test(m)) return "Too many attempts. Please wait a moment and try again.";
    if (/fetch|network/i.test(m)) return "Network problem. Check your connection and try again.";
    if (/valid email|invalid.*email/i.test(m)) return "Please enter a valid email address.";
    return m || "Something went wrong. Please try again.";
  };

  // Disable a button and show a busy label while a promise runs.
  UI.busy = function (btn, label, fn) {
    var old = btn.textContent; btn.disabled = true; if (label) btn.textContent = label;
    return Promise.resolve().then(fn).finally(function () { btn.disabled = false; btn.textContent = old; });
  };

  // Download a Blob directly (no new tab).
  UI.downloadBlob = function (blob, filename) {
    var a = UI.el("a", { download: filename, href: URL.createObjectURL(blob) });
    a.style.display = "none";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 8000);
  };

  // Theme switcher control (system / light / dark). Returns a node.
  UI.themeControl = function () {
    var wrap = UI.el("div", { class: "seg", role: "radiogroup", "aria-label": "Theme" });
    [["system", "Auto", "phone"], ["light", "Light", "sun"], ["dark", "Dark", "moon"]].forEach(function (t) {
      var b = UI.el("button", { type: "button", role: "radio", "aria-checked": Theme.get() === t[0] ? "true" : "false", class: "seg-b" + (Theme.get() === t[0] ? " on" : "") }, [UI.icon(t[2]), t[1]]);
      b.onclick = function () { Theme.set(t[0]); UI.$$(".seg-b", wrap).forEach(function (x) { var on = x === b; x.classList.toggle("on", on); x.setAttribute("aria-checked", on); }); };
      wrap.appendChild(b);
    });
    return wrap;
  };
})();
