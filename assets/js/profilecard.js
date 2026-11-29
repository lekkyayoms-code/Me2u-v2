/* ME2U Profile Card: a shareable picture with display name, profile picture, prompt, ME2U branding,
 * the public profile link and a genuine scannable QR code (rendered by qr.js, never decorative).
 *   ProfileCard.open({ name, prompt, url, avatarUrl })
 * Rendering is plain Canvas 2D so the preview and the exported PNG/JPEG are identical.
 * Some designs are reward designs. Which ones are unlocked comes from the server (Referrals.unlocked());
 * the card itself is drawn locally, so this is a cosmetic gate, not a security boundary. */
(function () {
  var el = UI.el;
  var FF = '"Bricolage Grotesque",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif';
  var FORMATS = { square: [1080, 1080, "Square"], portrait: [1080, 1350, "Portrait 4:5"], story: [1080, 1920, "Story 9:16"], landscape: [1920, 1080, "Landscape"] };

  /* Free designs + reward designs (req = reward_catalog key that must be unlocked, minRef = shown in the lock hint). */
  var TEMPLATES = [
    { k: "classic",  n: "Classic",  bg: ["#3b3be0", "#7a5cff"], panel: "rgba(255,255,255,.14)", fg: "#ffffff", sub: "rgba(255,255,255,.85)", plate: "#ffffff" },
    { k: "slip",     n: "Paper slip", bg: ["#ffe27a", "#ffd24d"], panel: "rgba(255,255,255,.45)", fg: "#2a2406", sub: "rgba(42,36,6,.75)", plate: "#ffffff" },
    { k: "ink",      n: "Ink",      bg: ["#10112e", "#1b1d52"], panel: "rgba(255,255,255,.06)", fg: "#ffffff", sub: "rgba(255,255,255,.75)", plate: "#ffffff", border: "#ffe27a" },
    { k: "mint",     n: "Mint",     bg: ["#d9fff1", "#9be7ff"], panel: "rgba(255,255,255,.55)", fg: "#0b2f3a", sub: "rgba(11,47,58,.75)", plate: "#ffffff" },
    { k: "glass",    n: "Glass",    bg: ["#ff7ab8", "#6c7bff"], panel: "rgba(255,255,255,.22)", fg: "#ffffff", sub: "rgba(255,255,255,.9)", plate: "#ffffff", blobs: true, border: "rgba(255,255,255,.55)" },
    { k: "neon",     n: "Neon",     bg: ["#0a0420", "#1d0a46"], panel: "rgba(255,255,255,.05)", fg: "#ffffff", sub: "rgba(255,255,255,.8)", plate: "#ffffff", border: "#ff2bd6", glow: "#ff2bd6" },
    { k: "minimal",  n: "Minimal",  bg: ["#ffffff", "#f4f3ff"], panel: "rgba(255,255,255,0)", fg: "#15163a", sub: "#5d5f8a", plate: "#ffffff", border: "#dcdaf6", plain: true },
    { k: "paper",    n: "Kraft",    bg: ["#d8b98d", "#b8946a"], panel: "rgba(255,250,240,.55)", fg: "#3a2c1c", sub: "rgba(58,44,28,.8)", plate: "#fffaf0", grain: true },
    { k: "sunset",   n: "Sunset",   bg: ["#ff7a59", "#b300ff"], panel: "rgba(255,255,255,.16)", fg: "#ffffff", sub: "rgba(255,255,255,.9)", plate: "#ffffff", req: "card:sunset", minRef: 3 },
    { k: "midnight", n: "Midnight", bg: ["#050816", "#243b8f"], panel: "rgba(255,255,255,.07)", fg: "#e9efff", sub: "rgba(233,239,255,.8)", plate: "#ffffff", stars: true, req: "card:midnight", minRef: 10 },
    { k: "holo",     n: "Holographic", bg: ["#ffd6f6", "#c8e6ff"], panel: "rgba(255,255,255,.4)", fg: "#2a2350", sub: "rgba(42,35,80,.8)", plate: "#ffffff", holo: true, req: "card:holo", minRef: 25 },
    { k: "gold",     n: "Gold",     bg: ["#3a2a05", "#a8802a"], panel: "rgba(255,236,170,.14)", fg: "#fff3c4", sub: "rgba(255,243,196,.85)", plate: "#fffbe8", border: "#ffd966", glow: "#ffd966", req: "card:gold", minRef: 50 }
  ];
  function tpl(k) { for (var i = 0; i < TEMPLATES.length; i++) if (TEMPLATES[i].k === k) return TEMPLATES[i]; return TEMPLATES[0]; }

  /* ---------- helpers ---------- */
  function rr(c, x, y, w, h, r) { r = Math.max(0, Math.min(r, w / 2, h / 2)); c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  function wrap(c, text, maxW, maxLines) {
    var words = String(text).split(/\s+/).filter(Boolean), lines = [], cur = "";
    words.forEach(function (w) {
      var test = cur ? cur + " " + w : w;
      if (c.measureText(test).width <= maxW || !cur) cur = test; else { lines.push(cur); cur = w; }
    });
    if (cur) lines.push(cur);
    if (lines.length > maxLines) { lines = lines.slice(0, maxLines); var l = lines[maxLines - 1]; while (l.length > 1 && c.measureText(l + "…").width > maxW) l = l.slice(0, -1); lines[maxLines - 1] = l + "…"; }
    return lines;
  }
  function fit(c, text, weight, size, maxW, min) { // shrink a single line until it fits
    var s = size; c.font = weight + " " + s + "px " + FF;
    while (s > min && c.measureText(text).width > maxW) { s -= 2; c.font = weight + " " + s + "px " + FF; }
    return s;
  }
  var imgCache = {};
  function loadAvatar(url) { // resolves an <img> that is safe to draw (CORS-clean) or null
    if (!url) return Promise.resolve(null);
    if (imgCache[url] !== undefined) return Promise.resolve(imgCache[url]);
    return new Promise(function (res) {
      var im = new Image(); im.crossOrigin = "anonymous"; im.referrerPolicy = "no-referrer";
      im.onload = function () { imgCache[url] = im; res(im); };
      im.onerror = function () { imgCache[url] = null; res(null); };
      im.src = url;
    });
  }
  function hue(s) { return UI.hue(s); }

  function background(c, t, W, H, u) {
    var g = c.createLinearGradient(0, 0, W, H); g.addColorStop(0, t.bg[0]); g.addColorStop(1, t.bg[1]);
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    if (t.blobs) { [[.2, .15, 420, "#ffe27a"], [.85, .5, 520, "#6cf5ff"], [.3, .95, 480, "#ff5fa2"]].forEach(function (b) { var rg = c.createRadialGradient(W * b[0], H * b[1], 0, W * b[0], H * b[1], b[2] * u); rg.addColorStop(0, b[3] + "cc"); rg.addColorStop(1, b[3] + "00"); c.fillStyle = rg; c.fillRect(0, 0, W, H); }); }
    if (t.stars) { var s = 7; for (var i = 0; i < 70; i++) { s = (s * 16807) % 2147483647; var x = (s % 1000) / 1000 * W; s = (s * 16807) % 2147483647; var y = (s % 1000) / 1000 * H; c.fillStyle = "rgba(255,255,255," + (0.25 + (i % 5) * 0.12) + ")"; c.beginPath(); c.arc(x, y, (1 + (i % 3)) * u * 1.4, 0, 7); c.fill(); } }
    if (t.holo) { var hg = c.createLinearGradient(0, H, W, 0); ["#ff9ad5", "#ffe08a", "#9dffcf", "#8fd3ff", "#c9a7ff"].forEach(function (col, i, a) { hg.addColorStop(i / (a.length - 1), col + "88"); }); c.fillStyle = hg; c.fillRect(0, 0, W, H); }
    if (t.grain) { c.save(); c.globalAlpha = .18; for (var j = 0; j < 2600; j++) { c.fillStyle = j % 2 ? "#000" : "#fff"; c.fillRect(Math.random() * W, Math.random() * H, 2 * u, 2 * u); } c.restore(); }
  }

  /* o: {name, prompt, url, avatarImg, tpl, fmt, showPrompt, showPhoto}. cv is resized to the format * k. */
  function render(cv, o, k) {
    var dim = FORMATS[o.fmt] || FORMATS.square, W = dim[0], H = dim[1], land = W > H, t = tpl(o.tpl), u = Math.min(W, H) / 1080;
    cv.width = Math.round(W * k); cv.height = Math.round(H * k);
    var c = cv.getContext("2d"); c.setTransform(k, 0, 0, k, 0, 0); c.clearRect(0, 0, W, H);
    background(c, t, W, H, u);

    // main panel
    var pad = 70 * u, pw = land ? W - pad * 2 : W - pad * 2, ph = H - pad * 2, px = pad, py = pad;
    if (!t.plain) {
      c.save(); if (t.glow) { c.shadowColor = t.glow; c.shadowBlur = 40 * u; }
      rr(c, px, py, pw, ph, 64 * u); c.fillStyle = t.panel; c.fill(); c.restore();
      if (t.border) { c.save(); if (t.glow) { c.shadowColor = t.glow; c.shadowBlur = 24 * u; } rr(c, px, py, pw, ph, 64 * u); c.lineWidth = 5 * u; c.strokeStyle = t.border; c.stroke(); c.restore(); }
    } else { rr(c, px, py, pw, ph, 64 * u); c.lineWidth = 4 * u; c.strokeStyle = t.border; c.stroke(); }

    // regions: identity (avatar, name, prompt) and QR
    var idX, idW, idY, qrSize, qrX, qrY;
    if (land) { idX = px + 80 * u; idW = pw * .5 - 120 * u; qrSize = Math.min(ph - 300 * u, 560 * u); qrX = px + pw - qrSize - 130 * u; qrY = py + (ph - qrSize - 130 * u) / 2 + 20 * u; idY = py + 120 * u; }
    else { idX = px + 60 * u; idW = pw - 120 * u; idY = py + 70 * u; qrSize = Math.min(W * .36, (H > W * 1.3 ? 440 : 380) * u); qrX = W / 2 - qrSize / 2; qrY = 0; }
    // Stacked layouts: measure the content and shrink the avatar and QR until everything fits inside the panel.
    var nsz = 0, plines = [], Dpre = 0, startY = 0;
    if (!land) {
      c.textAlign = "center"; nsz = fit(c, o.name, 800, 84 * u, idW, 40 * u);
      c.font = "500 " + 44 * u + "px " + FF; plines = (o.showPrompt && o.prompt) ? wrap(c, o.prompt, idW, 3) : [];
      Dpre = o.showPhoto ? (H > W * 1.3 ? 300 : 240) * u : 0;
      var need = function () { return 110 * u + (o.showPhoto ? Dpre + 40 * u : 10 * u) + nsz * 1.15 + (plines.length ? 56 * u + plines.length * 58 * u : 0) + 58 * u + qrSize + 56 * u + 130 * u; };
      var avail = ph - 40 * u, guard = 0;
      while (need() > avail && guard++ < 30) { Dpre = Math.max(Dpre * .95, o.showPhoto ? 110 * u : 0); qrSize = Math.max(qrSize * .95, 250 * u); if (Dpre <= 110 * u && qrSize <= 250 * u) break; }
      qrX = W / 2 - qrSize / 2; startY = py + 20 * u + Math.max(0, avail - need()) / 2;
    }

    // brand
    c.textBaseline = "alphabetic";
    c.fillStyle = t.fg; c.textAlign = land ? "left" : "center"; c.font = "800 " + 54 * u + "px " + FF; if ("letterSpacing" in c) c.letterSpacing = (2 * u) + "px";
    var brandX = land ? idX : W / 2, brandY = land ? py + 100 * u : startY + 54 * u; c.fillText("ME2U", brandX, brandY); if ("letterSpacing" in c) c.letterSpacing = "0px";

    // avatar
    var D = land ? 250 * u : Dpre, ax = land ? idX : W / 2 - D / 2, ay = brandY + 40 * u;
    if (o.showPhoto) {
      c.save(); if (t.glow) { c.shadowColor = t.glow; c.shadowBlur = 30 * u; }
      c.beginPath(); c.arc(ax + D / 2, ay + D / 2, D / 2 + 8 * u, 0, 7); c.fillStyle = t.border || "rgba(255,255,255,.85)"; c.fill(); c.restore();
      c.save(); c.beginPath(); c.arc(ax + D / 2, ay + D / 2, D / 2, 0, 7); c.clip();
      if (o.avatarImg) { var iw = o.avatarImg.naturalWidth, ih = o.avatarImg.naturalHeight, s = Math.max(D / iw, D / ih); c.drawImage(o.avatarImg, ax + (D - iw * s) / 2, ay + (D - ih * s) / 2, iw * s, ih * s); }
      else { var ag = c.createLinearGradient(ax, ay, ax + D, ay + D); var h = hue(o.name); ag.addColorStop(0, "hsl(" + h + ",75%,58%)"); ag.addColorStop(1, "hsl(" + (h + 40) + ",80%,48%)"); c.fillStyle = ag; c.fillRect(ax, ay, D, D); c.fillStyle = "#fff"; c.textAlign = "center"; c.font = "800 " + D * .5 + "px " + FF; c.fillText(UI.initial(o.name), ax + D / 2, ay + D * .66); }
      c.restore();
    } else { D = 0; }
    var cy = ay + (o.showPhoto ? D + 40 * u : 10 * u);

    // name + prompt
    c.fillStyle = t.fg; c.textAlign = land ? "left" : "center"; var tx = land ? idX : W / 2;
    var ns = fit(c, o.name, 800, 84 * u, idW, 40 * u); c.fillText(o.name, tx, cy + ns * .85); cy += ns * 1.15;
    if (o.showPrompt && o.prompt) {
      c.fillStyle = t.sub; c.font = "500 " + 44 * u + "px " + FF;
      var lines = wrap(c, o.prompt, idW, land ? 4 : 3);
      lines.forEach(function (ln, i) { c.fillText(ln, tx, cy + 56 * u + i * 58 * u); }); cy += 56 * u + lines.length * 58 * u;
    }

    // QR plate (white plate + black modules + quiet zone: always scannable)
    var plate = qrSize + 56 * u;
    if (!land) qrY = cy + 58 * u;
    var qc = document.createElement("canvas"); QR.draw(qc, o.url, { scale: 10, margin: 2 });
    c.save(); c.shadowColor = "rgba(0,0,0,.25)"; c.shadowBlur = 24 * u; c.shadowOffsetY = 8 * u;
    rr(c, qrX - 28 * u, qrY - 28 * u, plate, plate, 36 * u); c.fillStyle = t.plate; c.fill(); c.restore();
    c.imageSmoothingEnabled = false; c.drawImage(qc, qrX, qrY, qrSize, qrSize); c.imageSmoothingEnabled = true;

    // caption + link
    var capX = land ? qrX - 28 * u + plate / 2 : W / 2, capY = qrY - 28 * u + plate + 64 * u;
    c.textAlign = "center"; c.fillStyle = t.fg; c.font = "700 " + 38 * u + "px " + FF;
    c.fillText("Scan to message me anonymously", capX, capY, land ? plate + 120 * u : pw - 100 * u);
    c.fillStyle = t.sub; var shown = String(o.url).replace(/^https?:\/\//, "");
    var us = fit(c, shown, 600, 34 * u, land ? plate + 120 * u : pw - 100 * u, 18 * u); c.fillText(shown, capX, capY + us * 1.5);
  }

  function fontsReady() {
    try { return Promise.all([document.fonts.load("800 48px \"Bricolage Grotesque\""), document.fonts.load("500 48px \"Bricolage Grotesque\""), document.fonts.load("600 48px \"Bricolage Grotesque\""), document.fonts.load("700 48px \"Bricolage Grotesque\"")]).catch(function () {}); } catch (e) { return Promise.resolve(); }
  }

  function open(o) {
    var S = { tpl: "classic", fmt: "square", showPrompt: true, showPhoto: true, type: "png" };
    try { var sv = JSON.parse(localStorage.getItem("me2u_profilecard_v1") || "null"); if (sv && FORMATS[sv.fmt]) S.fmt = sv.fmt; if (sv && sv.tpl) S.tpl = sv.tpl; } catch (e) {}
    var M = { name: o.name || "ME2U user", prompt: o.prompt || "", url: o.url, avatarImg: null };
    var unlocked = {}, raf = 0;
    var cv = el("canvas", { class: "pc-cv", role: "img", "aria-label": "Preview of your profile card with a QR code that opens your page" });
    var stage = el("div", { class: "pc-stage" }, [cv]);
    var tplRow = el("div", { class: "chips", role: "radiogroup", "aria-label": "Card design" });
    var fmtRow = el("div", { class: "chips", role: "radiogroup", "aria-label": "Card size" });

    function save() { try { localStorage.setItem("me2u_profilecard_v1", JSON.stringify({ tpl: S.tpl, fmt: S.fmt })); } catch (e) {} }
    function isOpen(t) { return !t.req || !!unlocked[t.req]; }
    function redraw() {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(function () {
        var d = FORMATS[S.fmt]; cv.style.aspectRatio = d[0] + " / " + d[1];
        try { render(cv, { name: M.name, prompt: M.prompt, url: M.url, avatarImg: M.avatarImg, tpl: S.tpl, fmt: S.fmt, showPrompt: S.showPrompt, showPhoto: S.showPhoto }, Math.min(1, 760 / Math.max(d[0], d[1]))); }
        catch (e) { console.error("[ME2U] profile card render failed", e); UI.toast("Couldn’t draw the card", "error"); }
      });
    }
    function buildTemplates() {
      tplRow.textContent = "";
      TEMPLATES.forEach(function (t) {
        var open_ = isOpen(t);
        var b = el("button", { type: "button", class: "chip" + (open_ ? "" : " locked"), role: "radio", "aria-checked": S.tpl === t.k ? "true" : "false", "aria-pressed": S.tpl === t.k ? "true" : "false", "data-tpl": t.k }, [open_ ? null : UI.icon("lock"), t.n + (open_ ? "" : " · " + t.minRef)]);
        if (!open_) b.setAttribute("aria-label", t.n + ", locked: unlocks at " + t.minRef + " referrals");
        b.onclick = function () {
          if (!isOpen(t)) { UI.toast("“" + t.n + "” unlocks at " + t.minRef + " referrals. See Rewards.", "error"); return; }
          S.tpl = t.k; save(); UI.$$(".chip", tplRow).forEach(function (x) { var on = x === b; x.setAttribute("aria-checked", on); x.setAttribute("aria-pressed", on); }); redraw();
        };
        tplRow.appendChild(b);
      });
    }
    Object.keys(FORMATS).forEach(function (k) {
      var b = el("button", { type: "button", class: "chip", role: "radio", "aria-checked": S.fmt === k ? "true" : "false", "aria-pressed": S.fmt === k ? "true" : "false", text: FORMATS[k][2] });
      b.onclick = function () { S.fmt = k; save(); UI.$$(".chip", fmtRow).forEach(function (x) { var on = x === b; x.setAttribute("aria-checked", on); x.setAttribute("aria-pressed", on); }); redraw(); };
      fmtRow.appendChild(b);
    });
    function toggle(label, key) {
      var inp = el("input", { type: "checkbox" }); inp.checked = S[key];
      inp.onchange = function () { S[key] = inp.checked; redraw(); };
      return el("label", { class: "switch" }, [el("span", {}, [el("strong", { text: label })]), inp, el("span", { class: "track", "aria-hidden": "true" })]);
    }
    var typeRow = el("div", { class: "chips", role: "radiogroup", "aria-label": "File type" });
    [["png", "PNG"], ["jpeg", "JPEG"]].forEach(function (x) {
      var b = el("button", { type: "button", class: "chip", role: "radio", "aria-checked": S.type === x[0] ? "true" : "false", "aria-pressed": S.type === x[0] ? "true" : "false", text: x[1] });
      b.onclick = function () { S.type = x[0]; UI.$$(".chip", typeRow).forEach(function (y) { var on = y === b; y.setAttribute("aria-checked", on); y.setAttribute("aria-pressed", on); }); };
      typeRow.appendChild(b);
    });

    function makeBlob() {
      return fontsReady().then(function () {
        var out = document.createElement("canvas");
        render(out, { name: M.name, prompt: M.prompt, url: M.url, avatarImg: M.avatarImg, tpl: S.tpl, fmt: S.fmt, showPrompt: S.showPrompt, showPhoto: S.showPhoto }, 1);
        return new Promise(function (res, rej) { try { out.toBlob(function (b) { b ? res(b) : rej(new Error("empty")); }, S.type === "jpeg" ? "image/jpeg" : "image/png", 0.93); } catch (e) { rej(e); } });
      });
    }
    var fname = function () { return "me2u-profile-card." + (S.type === "jpeg" ? "jpg" : "png"); };
    var dl = el("button", { class: "btn", type: "button" }, [UI.icon("download"), "Download"]);
    var sh = el("button", { class: "btn alt", type: "button" }, [UI.icon("share"), "Share card"]);
    var cp = el("button", { class: "btn alt", type: "button" }, [UI.icon("link"), "Share link"]);
    dl.onclick = function () { UI.busy(dl, "Preparing…", function () { return makeBlob().then(function (b) { UI.downloadBlob(b, fname()); UI.toast("Card saved"); }); }).catch(function () { UI.toast("Couldn’t create the image", "error"); }); };
    sh.onclick = function () {
      UI.busy(sh, "Preparing…", function () {
        return makeBlob().then(function (b) {
          return Share.file(b, fname(), { title: "My ME2U card", text: "Send me an anonymous message: " + M.url }).then(function (r) {
            if (r.ok) return;
            UI.downloadBlob(b, fname());
            UI.toast(r.unsupported ? "This browser can’t share pictures directly, so the card was saved. Attach it in your chat." : "Sharing failed. The card was saved instead.", r.unsupported ? "" : "error");
          });
        });
      }).catch(function () { UI.toast("Couldn’t create the image", "error"); });
    };
    cp.onclick = function () { Share.sheet({ url: M.url, name: M.name, text: "Send me an anonymous message on ME2U", title: "Share your link" }); };

    var body = el("div", { class: "pc-wrap" }, [stage, el("div", { class: "studio-side" }, [
      el("div", { class: "ctl-g" }, [el("h3", { text: "Design" }), tplRow]),
      el("div", { class: "ctl-g" }, [el("h3", { text: "Size" }), fmtRow]),
      el("div", { class: "ctl-g" }, [toggle("Show profile picture", "showPhoto"), toggle("Show prompt", "showPrompt")]),
      el("div", { class: "ctl-g" }, [el("h3", { text: "File type" }), typeRow]),
      el("div", { class: "pc-actions" }, [dl, sh, cp])
    ])]);
    buildTemplates();
    var s = UI.sheet({ title: "Profile card", desc: "Scan the QR code to open your ME2U page. Check it before you share.", body: body, full: true, wide: true, buttons: null });
    // unlocked reward designs come from the server; the free designs work without it
    if (window.Referrals && Backend.referralsEnabled()) Referrals.unlocked().then(function (list) { (list || []).forEach(function (k) { unlocked[k] = true; }); buildTemplates(); if (!isOpen(tpl(S.tpl))) { S.tpl = "classic"; } redraw(); });
    else if (!isOpen(tpl(S.tpl))) S.tpl = "classic";
    Promise.all([fontsReady(), loadAvatar(o.avatarUrl)]).then(function (r) { M.avatarImg = r[1]; redraw(); });
    redraw();
    return s;
  }

  window.ProfileCard = { open: open, _render: render, _templates: TEMPLATES, _formats: FORMATS };
})();
