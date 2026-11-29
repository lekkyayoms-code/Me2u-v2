/* ME2U Card Studio: customise a message card, then download or share it as PNG/JPEG.
 * Public API (unchanged): ImageCard.open({text, name, prompt, url, createdAt})
 * Rendering is plain Canvas 2D (no libraries) so effects, fonts and export are identical to the preview.
 * Everything is drawn in "design pixels" (e.g. 1080 wide) and scaled by k, so thumbnails, preview and export match. */
(function () {
  var el = UI.el, LS = "me2u_card_design_v2";

  var FORMATS = { story: [1080, 1920, "Story 9:16"], portrait: [1080, 1350, "Portrait 4:5"], square: [1080, 1080, "Square"], landscape: [1920, 1080, "Landscape 16:9"] };
  var FONTS = {
    sans:   { n: "Modern",  fam: "Bricolage Grotesque", css: '"Bricolage Grotesque",system-ui,sans-serif' },
    serif:  { n: "Elegant", fam: "Playfair Display",    css: '"Playfair Display",Georgia,serif' },
    book:   { n: "Book",    fam: "Lora",                css: 'Lora,Georgia,serif' },
    hand:   { n: "Handwritten", fam: "Caveat",          css: 'Caveat,"Comic Sans MS",cursive' },
    script: { n: "Script",  fam: "Pacifico",            css: 'Pacifico,cursive' },
    mono:   { n: "Mono",    fam: "Space Mono",          css: '"Space Mono",ui-monospace,monospace' },
    display:{ n: "Poster",  fam: "Bebas Neue",          css: '"Bebas Neue",Impact,sans-serif' },
    system: { n: "System",  fam: "",                    css: 'system-ui,-apple-system,Roboto,sans-serif' }
  };
  var STYLES = { gradient: "Gradient", glass: "Glass", frosted: "Frosted", neumorph: "Neumorphism", void: "Void", aurora: "Aurora", neon: "Neon", minimal: "Minimal", metallic: "Metallic", holo: "Holographic", paper: "Paper", soft: "Soft shadow", glowborder: "Glow border" };
  var ACCENT = { gradient: "#ffffff", glass: "#ffffff", frosted: "#ffffff", neumorph: "#8d97ad", void: "#a78bfa", aurora: "#7ef0c9", neon: "#ff2bd6", minimal: "#15163a", metallic: "#e9edf2", holo: "#ffffff", paper: "#8a6a43", soft: "#9aa0ff", glowborder: "#00f5a0" };

  var DEFAULTS = { tpl: "aurora", fmt: "story", shape: "rounded", ratio: "auto", radius: 56, style: "aurora", bg1: "#34e0a1", bg2: "#7c5cff", pattern: "none",
    cardColor: "auto", textColor: "auto", font: "sans", size: 100, bold: true, italic: false, align: "center", letter: 0, line: 135,
    border: "none", borderW: 4, borderColor: "auto", shadow: 50, glow: 30, deco: "none", brand: true, showTime: false, showDate: false, padding: 56, fileType: "png", res: 1 };

  var TEMPLATES = [
    ["Aurora", { style: "aurora", bg1: "#34e0a1", bg2: "#7c5cff", font: "sans", shape: "rounded", radius: 56, deco: "none", border: "none" }],
    ["Neon night", { style: "neon", bg1: "#ff2bd6", bg2: "#00e5ff", font: "mono", shape: "rounded", radius: 22, glow: 70, deco: "sparkles", bold: true }],
    ["Glass pastel", { style: "glass", bg1: "#ff7ab8", bg2: "#6c7bff", font: "sans", shape: "rounded", radius: 72, glow: 0, deco: "none" }],
    ["The void", { style: "void", bg1: "#6b3cff", bg2: "#07000f", font: "serif", italic: true, bold: false, shape: "rounded", radius: 40, deco: "sparkles", glow: 50 }],
    ["Holo pop", { style: "holo", bg1: "#ffd6f6", bg2: "#c8e6ff", font: "sans", shape: "rounded", radius: 64, deco: "hearts", glow: 0 }],
    ["Chrome", { style: "metallic", bg1: "#2b2f3a", bg2: "#10121a", font: "display", bold: false, shape: "square", radius: 0, size: 125, letter: 4, deco: "none", glow: 0 }],
    ["Kraft paper", { style: "paper", bg1: "#d8b98d", bg2: "#b8946a", font: "hand", size: 125, shape: "rounded", radius: 10, deco: "tape", glow: 0, shadow: 55 }],
    ["Polaroid", { style: "minimal", bg1: "#f3e9dc", bg2: "#e6d3bd", font: "hand", size: 125, shape: "polaroid", deco: "tape", glow: 0, shadow: 60 }],
    ["Sunset oval", { style: "gradient", bg1: "#ff7a59", bg2: "#b300ff", font: "script", bold: false, shape: "oval", deco: "none", glow: 40, size: 90 }],
    ["Soft & calm", { style: "soft", bg1: "#e8e6ff", bg2: "#fde8f3", font: "book", bold: false, shape: "rounded", radius: 56, deco: "quotes", glow: 0, shadow: 70 }],
    ["Neumorphic", { style: "neumorph", bg1: "#e2e6ee", bg2: "#d5dae4", font: "sans", shape: "rounded", radius: 70, deco: "none", glow: 0, shadow: 60 }],
    ["Minimal", { style: "minimal", bg1: "#ffffff", bg2: "#f1f0ff", font: "sans", shape: "rounded", radius: 18, border: "solid", borderW: 3, deco: "none", glow: 0, shadow: 0 }],
    ["Frosted blue", { style: "frosted", bg1: "#4cc9f0", bg2: "#4361ee", font: "sans", shape: "rounded", radius: 60, deco: "none", glow: 0 }],
    ["Glow border", { style: "glowborder", bg1: "#00f5a0", bg2: "#8a2be2", font: "sans", shape: "rounded", radius: 50, glow: 75, deco: "none" }],
    ["Floating", { style: "gradient", bg1: "#3b3be0", bg2: "#ff6fae", font: "sans", shape: "floating", radius: 48, deco: "confetti", glow: 0, shadow: 80 }]
  ];

  /* ---------- small helpers ---------- */
  function rng(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; var t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function hex(h) { h = String(h).replace("#", ""); if (h.length === 3) h = h.replace(/./g, "$&$&"); var n = parseInt(h, 16) || 0; return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
  function rgba(h, a) { var c = hex(h); return "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + a + ")"; }
  function mix(a, b, t) { var x = hex(a), y = hex(b); return "#" + [0, 1, 2].map(function (i) { return ("0" + Math.round(x[i] + (y[i] - x[i]) * t).toString(16)).slice(-2); }).join(""); }
  function lum(h) { var c = hex(h); return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255; }
  var noiseCv;
  function noise() { if (noiseCv) return noiseCv; noiseCv = document.createElement("canvas"); noiseCv.width = noiseCv.height = 160; var g = noiseCv.getContext("2d"), d = g.createImageData(160, 160), r = rng(7); for (var i = 0; i < d.data.length; i += 4) { var v = r() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; } g.putImageData(d, 0, 0); return noiseCv; }
  function grain(c, W, H, a) { c.save(); c.globalAlpha = a; c.globalCompositeOperation = "overlay"; c.fillStyle = c.createPattern(noise(), "repeat"); c.fillRect(0, 0, W, H); c.restore(); }
  function blurOK(c) { return "filter" in c; }

  /* ---------- background styles ---------- */
  function bgBase(c, S, W, H, k) {
    var s = S.style, a = S.bg1, b = S.bg2, g, r = rng(11), i;
    if (s === "gradient" || s === "frosted" || s === "glass" || s === "holo" || s === "soft") {
      g = c.createLinearGradient(0, 0, W, H); g.addColorStop(0, a); g.addColorStop(1, b); c.fillStyle = g; c.fillRect(0, 0, W, H);
      if (s === "glass" || s === "frosted") { // colourful blobs so the glass has something to blur
        [[.2, .2, .35, "#ffffff", .55], [.85, .35, .3, a, 1], [.3, .85, .38, b, 1], [.8, .9, .25, "#ffe27a", .7]].forEach(function (o) {
          var rg = c.createRadialGradient(W * o[0], H * o[1], 0, W * o[0], H * o[1], Math.max(W, H) * o[2]); rg.addColorStop(0, rgba(o[3], o[4] * .85)); rg.addColorStop(1, rgba(o[3], 0)); c.fillStyle = rg; c.fillRect(0, 0, W, H);
        });
      }
      if (s === "holo") { var rg2 = c.createRadialGradient(W * .3, H * .25, 0, W * .3, H * .25, W); rg2.addColorStop(0, "rgba(255,255,255,.7)"); rg2.addColorStop(1, "rgba(255,255,255,0)"); c.fillStyle = rg2; c.fillRect(0, 0, W, H); }
    } else if (s === "neumorph") { c.fillStyle = a; c.fillRect(0, 0, W, H); }
    else if (s === "minimal") { g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, a); g.addColorStop(1, b); c.fillStyle = g; c.fillRect(0, 0, W, H); }
    else if (s === "void") {
      c.fillStyle = b; c.fillRect(0, 0, W, H);
      g = c.createRadialGradient(W / 2, H * .45, 0, W / 2, H * .45, Math.max(W, H) * .7); g.addColorStop(0, rgba(a, .65)); g.addColorStop(.5, rgba(a, .18)); g.addColorStop(1, "rgba(0,0,0,0)"); c.fillStyle = g; c.fillRect(0, 0, W, H);
      for (i = 0; i < 90; i++) { c.fillStyle = "rgba(255,255,255," + (.2 + r() * .7) + ")"; c.beginPath(); c.arc(r() * W, r() * H, (.6 + r() * 2.2) * (W / 1080), 0, 7); c.fill(); }
      g = c.createRadialGradient(W / 2, H / 2, Math.min(W, H) * .3, W / 2, H / 2, Math.max(W, H) * .8); g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,.75)"); c.fillStyle = g; c.fillRect(0, 0, W, H);
    } else if (s === "aurora") {
      g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, "#050816"); g.addColorStop(1, "#0b1030"); c.fillStyle = g; c.fillRect(0, 0, W, H);
      c.save(); if (blurOK(c)) c.filter = "blur(" + 38 * k + "px)";
      for (i = 0; i < 4; i++) {
        var col = [a, b, mix(a, b, .5), a][i], y0 = H * (.2 + i * .16), amp = H * .07;
        g = c.createLinearGradient(0, y0 - amp * 2, 0, y0 + H * .3); g.addColorStop(0, rgba(col, 0)); g.addColorStop(.4, rgba(col, .7)); g.addColorStop(1, rgba(col, 0));
        c.fillStyle = g; c.beginPath(); c.moveTo(0, H);
        for (var x = 0; x <= W; x += W / 24) c.lineTo(x, y0 + Math.sin(x / W * 6 + i * 1.7) * amp + Math.cos(x / W * 3.3 + i) * amp * .6);
        c.lineTo(W, H); c.closePath(); c.fill();
      }
      c.restore();
      for (i = 0; i < 50; i++) { c.fillStyle = "rgba(255,255,255," + (.15 + r() * .6) + ")"; c.beginPath(); c.arc(r() * W, r() * H * .6, (.5 + r() * 1.6) * (W / 1080), 0, 7); c.fill(); }
    } else if (s === "neon") {
      c.fillStyle = "#07040f"; c.fillRect(0, 0, W, H);
      var hz = H * .62; c.strokeStyle = rgba(b, .35); c.lineWidth = 2 * (W / 1080);
      for (i = -12; i <= 12; i++) { c.beginPath(); c.moveTo(W / 2 + i * W * .02, hz); c.lineTo(W / 2 + i * W * .22, H); c.stroke(); }
      for (i = 0; i < 12; i++) { var yy = hz + Math.pow(i / 11, 2.2) * (H - hz); c.beginPath(); c.moveTo(0, yy); c.lineTo(W, yy); c.stroke(); }
      g = c.createLinearGradient(0, hz - H * .18, 0, hz + 2); g.addColorStop(0, rgba(a, 0)); g.addColorStop(1, rgba(a, .35)); c.fillStyle = g; c.fillRect(0, hz - H * .18, W, H * .18);
    } else if (s === "metallic") {
      g = c.createLinearGradient(0, 0, W, H); g.addColorStop(0, a); g.addColorStop(.5, mix(a, "#6b7385", .35)); g.addColorStop(1, b); c.fillStyle = g; c.fillRect(0, 0, W, H);
      for (i = 0; i < 260; i++) { c.fillStyle = "rgba(255,255,255," + r() * .05 + ")"; c.fillRect(0, r() * H, W, 1 + r() * 2 * k); }
    } else if (s === "paper") {
      g = c.createLinearGradient(0, 0, W, H); g.addColorStop(0, a); g.addColorStop(1, b); c.fillStyle = g; c.fillRect(0, 0, W, H); grain(c, W, H, .35);
    } else if (s === "glowborder") {
      c.fillStyle = "#06070f"; c.fillRect(0, 0, W, H);
      [[.15, .15, a], [.9, .85, b]].forEach(function (o) { var rg = c.createRadialGradient(W * o[0], H * o[1], 0, W * o[0], H * o[1], Math.max(W, H) * .6); rg.addColorStop(0, rgba(o[2], .35)); rg.addColorStop(1, rgba(o[2], 0)); c.fillStyle = rg; c.fillRect(0, 0, W, H); });
    }
  }

  function bgPattern(c, S, W, H, k) {
    var p = S.pattern, dark = lum(mix(S.bg1, S.bg2, .5)) < .5, col = dark ? "255,255,255" : "20,20,60", u = W / 1080, x, y, r = rng(5);
    if (p === "none") return;
    c.save(); c.strokeStyle = "rgba(" + col + ",.14)"; c.fillStyle = "rgba(" + col + ",.16)"; c.lineWidth = 2 * u;
    if (p === "dots") for (y = 30 * u; y < H; y += 54 * u) for (x = 30 * u; x < W; x += 54 * u) { c.beginPath(); c.arc(x, y, 3.5 * u, 0, 7); c.fill(); }
    else if (p === "grid") { for (x = 0; x < W; x += 72 * u) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); } for (y = 0; y < H; y += 72 * u) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); } }
    else if (p === "diagonal") for (x = -H; x < W; x += 60 * u) { c.beginPath(); c.moveTo(x, H); c.lineTo(x + H, 0); c.stroke(); }
    else if (p === "waves") for (y = 40 * u; y < H; y += 70 * u) { c.beginPath(); for (x = 0; x <= W; x += 20 * u) c.lineTo(x, y + Math.sin(x / (90 * u)) * 14 * u); c.stroke(); }
    else if (p === "grain") grain(c, W, H, .5);
    c.restore();
  }

  /* ---------- shapes ---------- */
  function addRR(c, x, y, w, h, r) { r = Math.max(0, Math.min(r, w / 2, h / 2)); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  function radiusOf(S) { return S.shape === "square" ? 0 : S.shape === "polaroid" ? 8 : S.shape === "oval" ? 0 : S.radius; }
  function addShape(c, S, R, inset) {
    inset = inset || 0;
    if (S.shape === "oval") { c.moveTo(R.x + R.w - inset, R.y + R.h / 2); c.ellipse(R.x + R.w / 2, R.y + R.h / 2, Math.max(1, R.w / 2 - inset), Math.max(1, R.h / 2 - inset), 0, 0, Math.PI * 2); c.closePath(); }
    else addRR(c, R.x + inset, R.y + inset, R.w - inset * 2, R.h - inset * 2, radiusOf(S) - inset);
  }
  function shape(c, S, R, inset) { c.beginPath(); addShape(c, S, R, inset); }
  // Draw only the OUTSIDE of a shape's shadow so translucent cards stay clean.
  function outShadow(c, S, R, W, H, color, blur, ox, oy, k) {
    c.save(); c.beginPath(); c.rect(-W, -H, W * 3, H * 3); addShape(c, S, R); c.clip("evenodd");
    c.shadowColor = color; c.shadowBlur = blur * k; c.shadowOffsetX = ox * k; c.shadowOffsetY = oy * k;
    c.fillStyle = "#000"; c.beginPath(); addShape(c, S, R); c.fill(); c.restore();
  }

  /* ---------- text layout ---------- */
  function setFont(c, S, fs) {
    var f = FONTS[S.font] || FONTS.sans;
    c.font = (S.italic ? "italic " : "") + (S.bold ? "800 " : "500 ") + fs + "px " + f.css;
    if ("letterSpacing" in c) c.letterSpacing = (S.letter * fs / 100) + "px";
  }
  function wrap(c, t, w) {
    var out = [];
    String(t).split(/\n/).forEach(function (para) {
      var line = "";
      para.split(/\s+/).filter(Boolean).forEach(function (word) {
        while (c.measureText(word).width > w) { var cut = word.length; while (cut > 1 && c.measureText(word.slice(0, cut)).width > w) cut--; if (line) { out.push(line); line = ""; } out.push(word.slice(0, cut)); word = word.slice(cut); }
        var tr = line ? line + " " + word : word;
        if (c.measureText(tr).width > w && line) { out.push(line); line = word; } else line = tr;
      });
      out.push(line);
    });
    return out;
  }
  function stamp(M) {
    var d = new Date(M.createdAt || Date.now()), o = [];
    if (M.S.showDate) o.push(d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }));
    if (M.S.showTime) o.push(d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }));
    return o.join(" · ");
  }

  function layout(c, S, M, W, H) {
    var u = W / 1080, land = W > H, pad = S.padding * u, text = M.text || " ", st = stamp(M);
    var ratio = S.ratio === "auto" ? 0 : (function (p) { return p[0] / p[1]; })(S.ratio.split(":"));
    var maxW = W * (land ? .6 : .86), maxH = H * (land ? .8 : .72), len = text.length;
    var base = (len > 260 ? 44 : len > 160 ? 54 : len > 90 ? 68 : 84) * u * (land ? .85 : 1) * S.size / 100;
    var frame = S.shape === "polaroid" ? 38 * u : 0, cap = S.shape === "polaroid" ? 150 * u : 0;
    var cardW = maxW; if (ratio && ratio >= 1 && S.shape !== "oval") cardW = Math.min(maxW, maxH * ratio);
    if (S.shape === "square" && !ratio) { /* sharp-cornered card; proportions stay automatic */ }
    var oval = S.shape === "oval", fs = base, lines, lh, th, R, tb;
    for (var guard = 0; guard < 80; guard++) {
      setFont(c, S, fs); lh = fs * S.line / 100;
      var innerW = oval ? cardW * .66 : cardW - frame * 2 - pad * 2;
      lines = wrap(c, text, innerW); th = lines.length * lh + (st ? fs * .5 + fs * .6 : 0);
      var cardH;
      if (ratio) cardH = Math.min(maxH, cardW / ratio);
      else if (oval) cardH = Math.max(cardW * .55, th / .6 + pad);
      else cardH = frame * 2 + cap + Math.max(th + pad * 2, S.shape === "polaroid" ? (cardW - frame * 2) * .8 : 0);
      if (ratio && S.shape === "polaroid") cardH = Math.min(maxH, cardW / ratio);
      var avail = oval ? cardH * .6 : cardH - frame * 2 - cap - pad * 2;
      if ((th <= avail && cardH <= maxH) || fs <= 18 * u) break;
      fs -= 2 * u;
    }
    cardH = Math.min(cardH, maxH);
    var off = S.deco === "pin" || S.deco === "tape" ? 20 * u : 0;
    R = { x: (W - cardW) / 2, y: (H - cardH) / 2 + off, w: cardW, h: cardH };
    tb = oval ? { x: R.x + R.w * .17, y: R.y, w: R.w * .66, h: R.h } : { x: R.x + frame + pad, y: R.y + frame, w: R.w - (frame + pad) * 2, h: R.h - frame * 2 - cap };
    return { R: R, tb: tb, lines: lines, fs: fs, lh: lh, th: th, st: st, frame: frame, cap: cap, u: u };
  }

  /* ---------- card painting ---------- */
  function cardFill(c, S, R, k, W, H) {
    var s = S.style, a = S.bg1, b = S.bg2, g, u = W / 1080, custom = S.cardColor !== "auto" ? S.cardColor : null;
    shape(c, S, R);
    if (custom && /^(gradient|minimal|soft|neumorph|paper)$/.test(s)) { c.fillStyle = custom; c.fill(); return; }
    if (s === "gradient" || s === "minimal" || s === "soft") { c.fillStyle = s === "gradient" ? "rgba(255,255,255,.96)" : "#ffffff"; c.fill(); }
    else if (s === "neumorph") { g = c.createLinearGradient(R.x, R.y, R.x + R.w, R.y + R.h); g.addColorStop(0, mix(a, "#ffffff", .25)); g.addColorStop(1, mix(a, "#000000", .06)); c.fillStyle = g; c.fill(); }
    else if (s === "glass" || s === "frosted") {
      var strong = s === "frosted";
      c.save(); c.clip();
      if (blurOK(c)) { c.filter = "blur(" + (strong ? 46 : 26) * k + "px)"; bgBase(c, S, W, H, k); c.filter = "none"; }
      c.fillStyle = "rgba(255,255,255," + (strong ? (blurOK(c) ? .38 : .6) : (blurOK(c) ? .18 : .32)) + ")"; c.fillRect(R.x, R.y, R.w, R.h);
      g = c.createLinearGradient(R.x, R.y, R.x, R.y + R.h * .6); g.addColorStop(0, "rgba(255,255,255," + (strong ? .35 : .28) + ")"); g.addColorStop(1, "rgba(255,255,255,0)"); c.fillStyle = g; c.fillRect(R.x, R.y, R.w, R.h);
      if (strong) grain(c, W, H, .22);
      c.restore();
      shape(c, S, R, 1 * u); c.strokeStyle = "rgba(255,255,255," + (strong ? .55 : .75) + ")"; c.lineWidth = (strong ? 2 : 3) * u; c.stroke();
    } else if (s === "void") { c.fillStyle = "rgba(8,4,24,.62)"; c.fill(); shape(c, S, R, 1); c.strokeStyle = rgba(a, .55); c.lineWidth = 2 * u; c.stroke(); }
    else if (s === "aurora") { c.fillStyle = "rgba(6,10,30,.55)"; c.fill(); g = c.createLinearGradient(R.x, R.y, R.x + R.w, R.y + R.h); g.addColorStop(0, rgba(a, .8)); g.addColorStop(1, rgba(b, .8)); shape(c, S, R, 1); c.strokeStyle = g; c.lineWidth = 3 * u; c.stroke(); }
    else if (s === "neon") { c.fillStyle = "rgba(10,4,24,.82)"; c.fill(); }
    else if (s === "glowborder") { c.fillStyle = "rgba(10,12,28,.88)"; c.fill(); }
    else if (s === "metallic") {
      g = c.createLinearGradient(R.x, R.y, R.x + R.w, R.y + R.h);
      [[0, "#f4f6f9"], [.18, "#aeb6c3"], [.35, "#fdfdff"], [.55, "#8a93a3"], [.75, "#e8ecf2"], [1, "#9aa3b2"]].forEach(function (q) { g.addColorStop(q[0], q[1]); });
      c.fillStyle = g; c.fill(); c.save(); c.clip(); var r = rng(3); for (var i = 0; i < 160; i++) { c.fillStyle = "rgba(255,255,255," + r() * .18 + ")"; c.fillRect(R.x, R.y + r() * R.h, R.w, 1 + r() * 2 * k); } c.restore();
      shape(c, S, R, 2 * u); c.strokeStyle = "rgba(255,255,255,.9)"; c.lineWidth = 3 * u; c.stroke(); shape(c, S, R, 6 * u); c.strokeStyle = "rgba(60,70,90,.35)"; c.lineWidth = 2 * u; c.stroke();
    } else if (s === "holo") {
      c.save(); c.clip();
      if (c.createConicGradient) { g = c.createConicGradient(.6, R.x + R.w * .35, R.y + R.h * .3); ["#ff9ad5", "#ffe29a", "#9affc8", "#9ad8ff", "#c79aff", "#ff9ad5"].forEach(function (cl, i) { g.addColorStop(i / 5, cl); }); }
      else { g = c.createLinearGradient(R.x, R.y, R.x + R.w, R.y + R.h); ["#ff9ad5", "#ffe29a", "#9affc8", "#9ad8ff", "#c79aff"].forEach(function (cl, i) { g.addColorStop(i / 4, cl); }); }
      c.fillStyle = g; c.fillRect(R.x, R.y, R.w, R.h);
      g = c.createLinearGradient(R.x, R.y + R.h, R.x + R.w, R.y); g.addColorStop(0, "rgba(255,255,255,0)"); g.addColorStop(.45, "rgba(255,255,255,.55)"); g.addColorStop(.55, "rgba(255,255,255,0)"); g.addColorStop(1, "rgba(255,255,255,.3)"); c.fillStyle = g; c.fillRect(R.x, R.y, R.w, R.h);
      grain(c, W, H, .12); c.restore();
      shape(c, S, R, 1); c.strokeStyle = "rgba(255,255,255,.9)"; c.lineWidth = 3 * u; c.stroke();
    } else if (s === "paper") {
      c.fillStyle = custom || "#fbf6ea"; c.fill(); c.save(); c.clip(); grain(c, W, H, .3);
      var fg = c.createLinearGradient(R.x, R.y, R.x, R.y + R.h); fg.addColorStop(0, "rgba(0,0,0,.05)"); fg.addColorStop(.5, "rgba(255,255,255,.1)"); fg.addColorStop(1, "rgba(0,0,0,.07)"); c.fillStyle = fg; c.fillRect(R.x, R.y, R.w, R.h);
      c.strokeStyle = "rgba(120,90,60,.12)"; c.lineWidth = 2 * u; for (var y = R.y + 90 * u; y < R.y + R.h; y += 70 * u) { c.beginPath(); c.moveTo(R.x, y); c.lineTo(R.x + R.w, y); c.stroke(); } c.restore();
    }
  }

  function cardShadow(c, S, R, W, H, k) {
    var s = S.style, u = W / 1080, sh = S.shadow / 100, ac = S.borderColor !== "auto" ? S.borderColor : ACCENT[s];
    if (s === "neumorph") { var d = 26 * u * (.4 + sh); outShadow(c, S, R, W, H, "rgba(255,255,255,.95)", d * 2, -d, -d, k); outShadow(c, S, R, W, H, "rgba(80,92,120,.55)", d * 2, d, d, k); }
    else if (sh > 0) {
      if (s === "soft") { [[100, 40, .10], [50, 20, .12], [18, 6, .12]].forEach(function (q) { outShadow(c, S, R, W, H, "rgba(40,40,120," + q[2] * (.3 + sh * 1.4) + ")", q[0] * u, 0, q[1] * u, k); }); }
      else outShadow(c, S, R, W, H, "rgba(0,0,0," + (.15 + sh * .5) + ")", 70 * u * (.4 + sh), 0, 30 * u * (.4 + sh), k);
    }
    var gl = S.glow / 100;
    if (gl > 0) {
      var gc = s === "neon" || s === "glowborder" || s === "void" || s === "aurora" ? S.bg1 : (lum(S.bg1) > .75 ? S.bg2 : S.bg1);
      if (s === "neon") gc = S.bg1;
      for (var i = 0; i < 2; i++) outShadow(c, S, R, W, H, rgba(gc, .55 + gl * .4), (30 + gl * 110) * u, 0, 0, k);
    }
  }

  function cardBorder(c, S, R, W, k) {
    var u = W / 1080, s = S.style, col = S.borderColor !== "auto" ? S.borderColor : null, w = S.borderW * u;
    if (s === "neon" || s === "glowborder") { // signature neon outline
      var c1 = s === "neon" ? S.bg1 : S.bg1, c2 = S.bg2, g = c.createLinearGradient(R.x, R.y, R.x + R.w, R.y + R.h);
      g.addColorStop(0, col || c1); g.addColorStop(1, col || (s === "neon" ? c1 : c2));
      c.save(); c.shadowColor = col || c1; c.shadowBlur = (s === "neon" ? 34 : 50) * u * k * (.4 + S.glow / 100); shape(c, S, R, 3 * u); c.strokeStyle = g; c.lineWidth = (s === "neon" ? 6 : 8) * u; c.stroke(); c.stroke(); c.restore();
    }
    if (S.border === "none") return;
    var stroke = col || (lum(S.bg1) > .7 && /minimal|soft|paper|neumorph/.test(s) ? "#15163a" : ACCENT[s] === "#ffffff" ? "#ffffff" : ACCENT[s]);
    c.save(); c.strokeStyle = stroke; c.lineWidth = w;
    if (S.border === "dashed") c.setLineDash([w * 3, w * 2]); else if (S.border === "dotted") { c.setLineDash([0.1, w * 2]); c.lineCap = "round"; }
    shape(c, S, R, w); c.stroke(); c.setLineDash([]);
    if (S.border === "double") { shape(c, S, R, w * 3.2); c.lineWidth = Math.max(1, w * .6); c.stroke(); }
    c.restore();
  }

  /* ---------- decorations ---------- */
  function star4(c, x, y, r) { c.beginPath(); c.moveTo(x, y - r); c.quadraticCurveTo(x, y, x + r, y); c.quadraticCurveTo(x, y, x, y + r); c.quadraticCurveTo(x, y, x - r, y); c.quadraticCurveTo(x, y, x, y - r); c.fill(); }
  function heart(c, x, y, s) { c.beginPath(); c.moveTo(x, y + s * .35); c.bezierCurveTo(x - s, y - s * .3, x - s * .5, y - s, x, y - s * .45); c.bezierCurveTo(x + s * .5, y - s, x + s, y - s * .3, x, y + s * .35); c.fill(); }
  function decoBack(c, S, L, W, H) {
    var d = S.deco, r = rng(21), u = L.u, i, x, y, pal = [S.bg1, S.bg2, "#ffe27a", "#ffffff"];
    if (d === "sparkles") for (i = 0; i < 16; i++) { c.fillStyle = rgba(i % 3 ? "#ffffff" : "#ffe27a", .5 + r() * .5); star4(c, r() * W, r() * H, (10 + r() * 26) * u); }
    else if (d === "hearts") for (i = 0; i < 14; i++) { c.fillStyle = rgba(["#ff6fae", "#ffffff", "#ff9ad5"][i % 3], .45 + r() * .4); heart(c, r() * W, r() * H, (16 + r() * 34) * u); }
    else if (d === "confetti") for (i = 0; i < 46; i++) { c.save(); x = r() * W; y = r() * H; c.translate(x, y); c.rotate(r() * 6); c.fillStyle = rgba(pal[i % 4], .85); c.fillRect(-7 * u, -3 * u, 16 * u * (.6 + r()), 8 * u); c.restore(); }
  }
  function decoFront(c, S, L, W) {
    var d = S.deco, R = L.R, u = L.u, dark = /void|neon|aurora|glowborder/.test(S.style);
    if (d === "quotes") { c.save(); c.font = "800 " + 220 * u + 'px Georgia,serif'; if ("letterSpacing" in c) c.letterSpacing = "0px"; c.fillStyle = dark ? "rgba(255,255,255,.28)" : rgba(S.bg1, .35); c.textAlign = "left"; c.textBaseline = "alphabetic"; c.fillText("\u201C", R.x + 34 * u, R.y + 190 * u); c.restore(); }
    else if (d === "tape") { [[R.x + R.w * .12, -7], [R.x + R.w * .88 - 190 * u, 6]].forEach(function (t) { c.save(); c.translate(t[0] + 95 * u, R.y + 6 * u); c.rotate(t[1] * Math.PI / 180); c.fillStyle = "rgba(255,226,122,.78)"; c.fillRect(-95 * u, -26 * u, 190 * u, 52 * u); c.fillStyle = "rgba(255,255,255,.25)"; c.fillRect(-95 * u, -26 * u, 190 * u, 14 * u); c.restore(); }); }
    else if (d === "pin") { var px = R.x + R.w / 2, py = R.y + 8 * u; c.save(); c.shadowColor = "rgba(0,0,0,.4)"; c.shadowBlur = 14 * u; c.shadowOffsetY = 8 * u; var g = c.createRadialGradient(px - 8 * u, py - 8 * u, 2, px, py, 34 * u); g.addColorStop(0, "#ff9aa8"); g.addColorStop(1, "#c4223e"); c.fillStyle = g; c.beginPath(); c.arc(px, py, 30 * u, 0, 7); c.fill(); c.restore(); }
  }

  /* ---------- main render ---------- */
  function render(cv, S, M, k) {
    var dim = FORMATS[S.fmt] || FORMATS.story, W = dim[0], H = dim[1];
    cv.width = Math.round(W * k); cv.height = Math.round(H * k);
    var c = cv.getContext("2d"); c.setTransform(k, 0, 0, k, 0, 0); c.clearRect(0, 0, W, H);
    M = { text: M.text, createdAt: M.createdAt, name: M.name, url: M.url, S: S };
    bgBase(c, S, W, H, k); bgPattern(c, S, W, H, k);
    var L = layout(c, S, M, W, H), R = L.R, u = L.u, s = S.style;
    decoBack(c, S, L, W, H);

    if (S.shape === "floating") { // ghost cards behind the main card
      [[-.05, 26, .55], [.035, -18, .35]].forEach(function (g) { c.save(); c.translate(W / 2, R.y + R.h / 2); c.rotate(g[0]); c.translate(-W / 2, -(R.y + R.h / 2) + g[1] * u); shape(c, S, R); c.fillStyle = "rgba(255,255,255," + g[2] * .55 + ")"; c.fill(); c.restore(); });
      c.save(); c.translate(W / 2, R.y + R.h / 2); c.rotate(-.018); c.translate(-W / 2, -(R.y + R.h / 2));
    } else c.save();
    if (S.shape === "paper" || (s === "paper" && S.shape !== "polaroid")) { c.translate(W / 2, R.y + R.h / 2); c.rotate(-.012); c.translate(-W / 2, -(R.y + R.h / 2)); }
    if (S.shape === "polaroid") { c.translate(W / 2, R.y + R.h / 2); c.rotate(-.035); c.translate(-W / 2, -(R.y + R.h / 2)); }

    cardShadow(c, S, R, W, H, k);
    var photo = null;
    if (S.shape === "polaroid") {
      shape(c, S, R); c.fillStyle = "#fffdf8"; c.fill(); c.save(); c.clip(); grain(c, W, H, .12); c.restore();
      photo = { x: R.x + L.frame, y: R.y + L.frame, w: R.w - L.frame * 2, h: R.h - L.frame * 2 - L.cap };
      c.save(); c.beginPath(); c.rect(photo.x, photo.y, photo.w, photo.h); c.clip();
      var pg = c.createLinearGradient(photo.x, photo.y, photo.x + photo.w, photo.y + photo.h); pg.addColorStop(0, S.bg1); pg.addColorStop(1, S.bg2); c.fillStyle = pg; c.fillRect(photo.x, photo.y, photo.w, photo.h);
      var vg = c.createRadialGradient(photo.x + photo.w / 2, photo.y + photo.h / 2, photo.w * .3, photo.x + photo.w / 2, photo.y + photo.h / 2, photo.w * .8); vg.addColorStop(0, "rgba(255,255,255,.18)"); vg.addColorStop(1, "rgba(0,0,0,.28)"); c.fillStyle = vg; c.fillRect(photo.x, photo.y, photo.w, photo.h); c.restore();
    } else cardFill(c, S, R, k, W, H);
    cardBorder(c, S, R, W, k);

    // text colour
    var autoText = { gradient: "#1b1b3f", glass: "#ffffff", frosted: "#ffffff", neumorph: "#4a5468", void: "#f1ecff", aurora: "#f2fff9", neon: "#ffffff", minimal: "#15163a", metallic: "#20242e", holo: "#2a2350", paper: "#3a2c1c", soft: "#2b2d63", glowborder: "#f4fff9" }[s];
    var photoLight = lum(mix(S.bg1, S.bg2, .5)) > .6, tc = S.textColor !== "auto" ? S.textColor : (S.shape === "polaroid" ? (photoLight ? "#2a2218" : "#ffffff") : autoText);
    c.fillStyle = tc; c.textAlign = S.align; c.textBaseline = "alphabetic";
    setFont(c, S, L.fs);
    if (s === "neon" || s === "glowborder") { c.shadowColor = s === "neon" ? S.bg2 : S.bg1; c.shadowBlur = 18 * u * k; }
    else if ((S.shape === "polaroid" && !photoLight) || s === "glass" || s === "frosted") { c.shadowColor = "rgba(0,0,0,.35)"; c.shadowBlur = 10 * u * k; c.shadowOffsetY = 2 * u * k; }
    else if (s === "metallic") { c.shadowColor = "rgba(255,255,255,.8)"; c.shadowOffsetY = 2 * u * k; c.shadowBlur = 0; }
    var tb = L.tb, ax = S.align === "left" ? tb.x : S.align === "right" ? tb.x + tb.w : tb.x + tb.w / 2;
    var y0 = tb.y + (tb.h - L.th) / 2 + L.fs * .95;
    L.lines.forEach(function (ln, i) { c.fillText(ln, ax, y0 + i * L.lh); });
    c.shadowColor = "transparent"; c.shadowBlur = 0; c.shadowOffsetY = 0;
    if (L.st) { setFont(c, S, L.fs * .5); c.globalAlpha = .65; c.fillText(L.st, ax, y0 + L.lines.length * L.lh + L.fs * .35); c.globalAlpha = 1; }
    if (S.shape === "polaroid") { // caption strip
      c.fillStyle = "#4a3b2a"; c.textAlign = "center"; var o2 = {}; for (var kk in S) o2[kk] = S[kk]; o2.letter = 0; o2.bold = false; o2.font = "hand"; setFont(c, o2, 54 * u);
      c.fillText("anonymous · for " + (M.name || "you"), R.x + R.w / 2, R.y + R.h - L.cap / 2 + 14 * u, R.w - 80 * u);
    }
    decoFront(c, S, L, W);
    c.restore();

    // branding (outside the card, on the canvas)
    if (S.brand) {
      var dark = lum(mix(S.bg1, S.bg2, .5)) < .55 || /void|aurora|neon|glowborder|metallic/.test(s), fg = dark ? "#ffffff" : "#15163a", bf = FONTS.sans.css, hy = H * (W > H ? .1 : .075);
      c.save(); c.fillStyle = fg; c.textAlign = "center"; c.globalAlpha = .92; if ("letterSpacing" in c) c.letterSpacing = "0px";
      c.font = "800 " + 54 * u + "px " + bf; c.fillText("ME2U", W / 2, hy);
      c.globalAlpha = .75; c.font = "600 " + 34 * u + "px " + bf; c.fillText("Anonymous message for " + (M.name || "you"), W / 2, hy + 52 * u, W - 120 * u);
      c.font = "700 " + 38 * u + "px " + bf; c.globalAlpha = .9; c.fillText(String(M.url || "").replace(/^https?:\/\//, ""), W / 2, H - H * (W > H ? .06 : .06), W - 120 * u);
      c.restore();
    }
  }

  /* ---------- editor UI ---------- */
  function loadSaved() { try { var j = JSON.parse(localStorage.getItem(LS) || "null"); if (j && typeof j === "object") { var o = {}; Object.keys(DEFAULTS).forEach(function (k) { o[k] = j[k] !== undefined && typeof j[k] === typeof DEFAULTS[k] ? j[k] : DEFAULTS[k]; }); return o; } } catch (e) {} return Object.assign({}, DEFAULTS); }
  function fontsReady(S) { try { var f = FONTS[S.font]; if (!f || !f.fam) return Promise.resolve(); return Promise.all([document.fonts.load((S.italic ? "italic " : "") + (S.bold ? "800 " : "500 ") + "48px \"" + f.fam + "\""), document.fonts.load("800 48px \"Bricolage Grotesque\""), document.fonts.load("500 48px \"Caveat\"")]); } catch (e) { return Promise.resolve(); } }

  function open(o) {
    var S = loadSaved(), M = { text: o.text, name: o.name, url: o.url, createdAt: o.createdAt };
    var cv = el("canvas", { class: "studio-cv", role: "img", "aria-label": "Live preview of your message card" });
    var pvBox = el("div", { class: "studio-pv" }, [cv]);
    var panel = el("div", { class: "studio-panel" });
    var tabs = el("div", { class: "tabs scroll", role: "tablist", "aria-label": "Customisation sections" });
    var raf = 0, thumbs = [];

    function save() { try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) {} }
    function redraw() { cancelAnimationFrame(raf); raf = requestAnimationFrame(function () { var d = FORMATS[S.fmt] || FORMATS.story; render(cv, S, M, Math.min(1, 900 / Math.max(d[0], d[1]))); cv.style.aspectRatio = d[0] + " / " + d[1]; }); }
    function set(k, v, noTpl) { S[k] = v; if (!noTpl && k !== "tpl") S.tpl = "custom"; save(); redraw(); if (k === "font" || k === "bold" || k === "italic") fontsReady(S).then(redraw); }

    /* control builders */
    function group(title, kids) { return el("div", { class: "ctl-g" }, [title ? el("h3", { text: title }) : null].concat(kids)); }
    function chips(key, opts, label) {
      var row = el("div", { class: "chips", role: "radiogroup", "aria-label": label });
      opts.forEach(function (op) { var b = el("button", { type: "button", class: "chip", role: "radio", "aria-checked": S[key] === op[0] ? "true" : "false", "aria-pressed": S[key] === op[0] ? "true" : "false", text: op[1] }); b.onclick = function () { set(key, op[0]); UI.$$(".chip", row).forEach(function (x) { var on = x === b; x.setAttribute("aria-checked", on); x.setAttribute("aria-pressed", on); }); if (key === "style" || key === "shape") syncVis(); }; row.appendChild(b); });
      return group(label, [row]);
    }
    function range(key, label, min, max, step, fmt) {
      var out = el("output", { text: (fmt || String)(S[key]) }), inp = el("input", { type: "range", class: "range", min: min, max: max, step: step, value: S[key], "aria-label": label });
      inp.oninput = function () { var v = parseFloat(inp.value); out.textContent = (fmt || String)(v); set(key, v); };
      return el("label", { class: "ctl-r", "data-key": key }, [el("span", {}, [label, out]), inp]);
    }
    function colorCtl(key, label, canAuto) {
      var inp = el("input", { type: "color", value: S[key] === "auto" ? "#ffffff" : S[key], "aria-label": label, class: "colorin" }), auto = canAuto ? el("button", { type: "button", class: "chip", text: "Auto", "aria-pressed": S[key] === "auto" ? "true" : "false" }) : null;
      inp.oninput = function () { set(key, inp.value); if (auto) auto.setAttribute("aria-pressed", "false"); };
      if (auto) auto.onclick = function () { set(key, "auto"); auto.setAttribute("aria-pressed", "true"); };
      return el("div", { class: "ctl-c", "data-key": key }, [el("span", { text: label }), el("div", { class: "row" }, [inp, auto])]);
    }
    function toggle(key, label) { var cb = el("input", { type: "checkbox" }); cb.checked = !!S[key]; cb.onchange = function () { set(key, cb.checked); }; return el("label", { class: "switch" }, [el("span", { text: label }), cb, el("span", { class: "track", "aria-hidden": "true" })]); }
    function toggleBtn(key, label, icon) { var b = el("button", { type: "button", class: "chip", "aria-pressed": S[key] ? "true" : "false", text: label }); b.onclick = function () { set(key, !S[key]); b.setAttribute("aria-pressed", S[key]); }; return b; }

    var TABS = {
      templates: function () {
        var grid = el("div", { class: "tpl-grid" });
        TEMPLATES.forEach(function (t, i) {
          var tc = el("canvas", { "aria-hidden": "true" }), b = el("button", { type: "button", class: "tpl", "aria-pressed": S.tpl === "t" + i ? "true" : "false", "aria-label": "Template: " + t[0] }, [tc, el("span", { text: t[0] })]);
          b.onclick = function () { var keep = { fmt: S.fmt, fileType: S.fileType, res: S.res, showTime: S.showTime, showDate: S.showDate, brand: S.brand }; S = Object.assign({}, DEFAULTS, t[1], keep, { tpl: "t" + i }); save(); fontsReady(S).then(redraw); redraw(); UI.$$(".tpl", grid).forEach(function (x) { x.setAttribute("aria-pressed", x === b); }); };
          grid.appendChild(b);
          thumbs.push(function () { var s2 = Object.assign({}, DEFAULTS, t[1], { fmt: "portrait", brand: false }); render(tc, s2, { text: "Say what you really think.", name: "you", url: "" }, 0.16); });
        });
        setTimeout(function () { fontsReady(S).then(function () { thumbs.forEach(function (f, i) { setTimeout(f, i * 12); }); }); }, 30);
        return [el("p", { class: "muted", text: "Pick a starting point, then fine-tune it in the other tabs." }), grid];
      },
      layout: function () { return [
        chips("fmt", Object.keys(FORMATS).map(function (k) { return [k, FORMATS[k][2]]; }), "Canvas"),
        chips("shape", [["rounded", "Rounded"], ["square", "Square"], ["oval", "Oval"], ["polaroid", "Polaroid"], ["floating", "Floating"]], "Card shape"),
        chips("ratio", [["auto", "Auto"], ["1:1", "1:1"], ["4:5", "4:5"], ["3:4", "3:4"], ["4:3", "4:3"], ["16:9", "16:9"]], "Card proportions"),
        group("", [range("radius", "Corner radius", 0, 120, 2, function (v) { return v + "px"; }), range("padding", "Inner padding", 16, 140, 2, function (v) { return v + "px"; })])
      ]; },
      style: function () { return [
        chips("style", Object.keys(STYLES).map(function (k) { return [k, STYLES[k]]; }), "Visual style"),
        group("Colours", [colorCtl("bg1", "Colour 1"), colorCtl("bg2", "Colour 2"), colorCtl("cardColor", "Card colour", true)]),
        chips("pattern", [["none", "None"], ["dots", "Dots"], ["grid", "Grid"], ["diagonal", "Lines"], ["waves", "Waves"], ["grain", "Grain"]], "Background pattern")
      ]; },
      text: function () { return [
        chips("font", Object.keys(FONTS).map(function (k) { return [k, FONTS[k].n]; }), "Font"),
        group("", [range("size", "Font size", 50, 170, 2, function (v) { return v + "%"; }), range("letter", "Letter spacing", -3, 14, .5, function (v) { return v + "%"; }), range("line", "Line spacing", 100, 200, 5, function (v) { return v + "%"; })]),
        group("Style", [el("div", { class: "chips" }, [toggleBtn("bold", "Bold"), toggleBtn("italic", "Italic")])]),
        chips("align", [["left", "Left"], ["center", "Centre"], ["right", "Right"]], "Alignment"),
        group("", [colorCtl("textColor", "Text colour", true)])
      ]; },
      details: function () { return [
        chips("border", [["none", "None"], ["solid", "Solid"], ["dashed", "Dashed"], ["dotted", "Dotted"], ["double", "Double"]], "Border"),
        group("", [range("borderW", "Border thickness", 1, 16, 1, function (v) { return v + "px"; }), colorCtl("borderColor", "Border colour", true), range("shadow", "Shadow", 0, 100, 5, function (v) { return v + "%"; }), range("glow", "Glow intensity", 0, 100, 5, function (v) { return v + "%"; })]),
        chips("deco", [["none", "None"], ["quotes", "Quote"], ["sparkles", "Sparkles"], ["hearts", "Hearts"], ["confetti", "Confetti"], ["tape", "Tape"], ["pin", "Pin"]], "Decoration"),
        group("Show", [toggle("brand", "ME2U branding and link"), toggle("showDate", "Date"), toggle("showTime", "Time")])
      ]; }
    };
    var ORDER = [["templates", "Templates", "sparkle"], ["layout", "Layout", "layout"], ["style", "Style", "palette"], ["text", "Text", "text"], ["details", "Details", "sliders"]], current = "templates";
    function syncVis() { // hide controls that don't apply to the current choices
      var r = UI.$('[data-key="radius"]', panel); if (r) r.hidden = !/rounded|floating/.test(S.shape);
    }
    function show(id) {
      current = id; panel.textContent = ""; thumbs = [];
      TABS[id]().forEach(function (n) { if (n) panel.appendChild(n); });
      UI.$$(".tab", tabs).forEach(function (t) { var on = t.dataset.t === id; t.classList.toggle("on", on); t.setAttribute("aria-selected", on); });
      panel.scrollTop = 0; syncVis();
    }
    ORDER.forEach(function (t) { var b = el("button", { type: "button", class: "tab", role: "tab", "data-t": t[0], "aria-selected": "false" }, [UI.icon(t[2]), t[1]]); b.onclick = function () { show(t[0]); }; tabs.appendChild(b); });

    /* export controls */
    var typeSel = el("div", { class: "seg", role: "radiogroup", "aria-label": "File type" });
    [["png", "PNG"], ["jpeg", "JPEG"]].forEach(function (t) { var b = el("button", { type: "button", role: "radio", class: "seg-b" + (S.fileType === t[0] ? " on" : ""), "aria-checked": S.fileType === t[0] ? "true" : "false", text: t[1] }); b.onclick = function () { set("fileType", t[0], true); UI.$$(".seg-b", typeSel).forEach(function (x) { x.classList.toggle("on", x === b); x.setAttribute("aria-checked", x === b); }); }; typeSel.appendChild(b); });
    var resSel = el("div", { class: "seg", role: "radiogroup", "aria-label": "Quality" });
    [[1, "Standard"], [1.5, "High"]].forEach(function (t) { var b = el("button", { type: "button", role: "radio", class: "seg-b" + (S.res === t[0] ? " on" : ""), "aria-checked": S.res === t[0] ? "true" : "false", text: t[1] }); b.onclick = function () { set("res", t[0], true); UI.$$(".seg-b", resSel).forEach(function (x) { x.classList.toggle("on", x === b); x.setAttribute("aria-checked", x === b); }); }; resSel.appendChild(b); });
    var dlBtn = el("button", { type: "button", class: "btn" }, [UI.icon("download"), "Download"]);
    var shBtn = el("button", { type: "button", class: "btn alt" }, [UI.icon("share"), "Share"]);
    var exp = el("div", { class: "studio-export" }, [el("div", { class: "row wrapx" }, [typeSel, resSel]), el("div", { class: "row" }, [dlBtn, shBtn])]);

    function makeBlob() {
      return fontsReady(S).then(function () {
        var out = document.createElement("canvas");
        render(out, S, M, S.res);
        if (S.fileType === "jpeg") { // JPEG has no alpha: flatten on white
          var flat = document.createElement("canvas"); flat.width = out.width; flat.height = out.height; var g = flat.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, flat.width, flat.height); g.drawImage(out, 0, 0); out = flat;
        }
        return new Promise(function (res) { out.toBlob(res, S.fileType === "jpeg" ? "image/jpeg" : "image/png", 0.93); });
      });
    }
    var fname = function () { return "me2u-message." + (S.fileType === "jpeg" ? "jpg" : "png"); };
    dlBtn.onclick = function () {
      dlBtn.disabled = true;
      makeBlob().then(function (b) { if (!b) return UI.toast("Couldn’t create the image", "error"); UI.downloadBlob(b, fname()); UI.toast("Image downloaded"); }).catch(function () { UI.toast("Couldn’t create the image", "error"); }).then(function () { dlBtn.disabled = false; });
    };
    shBtn.onclick = function () {
      shBtn.disabled = true;
      makeBlob().then(function (b) {
        if (!b) return UI.toast("Couldn’t create the image", "error");
        var f; try { f = new File([b], fname(), { type: b.type }); } catch (e) {}
        if (f && navigator.canShare && navigator.canShare({ files: [f] })) {
          return navigator.share({ files: [f], title: "ME2U message", text: "An anonymous message on ME2U" }).catch(function (e) { if (e && e.name !== "AbortError") UI.toast("Sharing failed. Use Download instead.", "error"); });
        }
        UI.toast("Your browser can’t share images directly. Use Download, then share the file.", "error");
      }).then(function () { shBtn.disabled = false; });
    };

    var body = el("div", { class: "studio" }, [pvBox, el("div", { class: "studio-side" }, [tabs, panel, exp])]);
    var s = UI.sheet({ title: "Card studio", desc: "Design how this message looks. The sender stays anonymous.", body: body, full: true, wide: true, buttons: null });
    show("templates");
    fontsReady(S).then(redraw); redraw();
    return s;
  }
  window.ImageCard = { open: open, _render: render, _defaults: DEFAULTS, _templates: TEMPLATES, _styles: STYLES };
})();
