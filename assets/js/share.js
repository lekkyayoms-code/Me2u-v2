/* Profile sharing: native share sheet (Android/iOS: lists WhatsApp, WhatsApp Business, Telegram, Messenger... whatever is installed),
 * direct WhatsApp / Telegram / Messenger (mobile) / Facebook / X links, copy link, QR code. */
(function () {
  var el = UI.el;

  function urls(url, text) {
    var u = encodeURIComponent(url), t = encodeURIComponent(text);
    return {
      whatsapp: "https://wa.me/?text=" + encodeURIComponent(text + " " + url),
      // Android only: asks Chrome to open the WhatsApp Business package directly; falls back to wa.me if it isn't installed.
      whatsappBiz: "intent://send?text=" + encodeURIComponent(text + " " + url) + "#Intent;scheme=whatsapp;package=com.whatsapp.w4b;S.browser_fallback_url=" + encodeURIComponent("https://wa.me/?text=" + encodeURIComponent(text + " " + url)) + ";end",
      telegram: "https://t.me/share/url?url=" + u + "&text=" + t,
      messenger: "fb-messenger://share/?link=" + u,
      facebook: "https://www.facebook.com/sharer/sharer.php?u=" + u,
      x: "https://x.com/intent/post?text=" + t + "&url=" + u
    };
  }

  function nativeShare(data) {
    if (!navigator.share) return Promise.resolve(false);
    return navigator.share(data).then(function () { return true; }, function (e) {
      if (e && e.name === "AbortError") return true; // user closed the share sheet
      return false;
    });
  }

  // Branded PNG of the QR code, ready to print or post.
  function qrPng(url, name) {
    var qc = document.createElement("canvas");
    QR.draw(qc, url, { scale: 12, margin: 0 });
    var W = 900, H = 1100, c = document.createElement("canvas");
    c.width = W; c.height = H;
    var g = c.getContext("2d"), FF = '"Bricolage Grotesque",system-ui,sans-serif';
    g.fillStyle = "#3b3be0"; g.fillRect(0, 0, W, H);
    g.fillStyle = "#fff"; g.beginPath(); g.roundRect ? g.roundRect(80, 190, W - 160, W - 160, 36) : g.rect(80, 190, W - 160, W - 160); g.fill();
    g.imageSmoothingEnabled = false;
    g.drawImage(qc, 150, 260, W - 300, W - 300);
    g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "alphabetic";
    g.font = "800 72px " + FF; g.fillText("ME2U", W / 2, 120);
    g.font = "800 50px " + FF; g.fillText("Scan to message " + (name || "me"), W / 2, H - 120, W - 120);
    g.globalAlpha = .85; g.font = "600 34px " + FF; g.fillText("It's anonymous", W / 2, H - 60); g.globalAlpha = 1;
    return c;
  }

  function download(canvas, filename) {
    canvas.toBlob(function (b) {
      if (!b) { UI.toast("Couldn't create the image", "error"); return; }
      var a = el("a", { download: filename, href: URL.createObjectURL(b) });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      UI.toast("QR code saved");
    }, "image/png");
  }

  // Build the share panel for one profile URL. opts: {url, text, name}
  function panel(opts) {
    var url = opts.url, text = opts.text || "Send me an anonymous message on ME2U", link = urls(url, text);
    var root = el("div", { class: "share-panel" });

    var copyBtn = el("button", { class: "btn sm", type: "button", "aria-label": "Copy profile link" }, [UI.icon("copy"), "Copy"]);
    copyBtn.onclick = function () {
      UI.copy(url).then(function (ok) { UI.toast(ok ? "Link copied" : "Couldn't copy. Press and hold the link to copy it.", ok ? "" : "error"); });
    };
    root.appendChild(el("div", { class: "link" }, [el("span", { class: "grow", text: url, "data-share-url": "" }), copyBtn]));

    var grid = el("div", { class: "sgrid" });
    var mobile = /android|iphone|ipad|ipod/i.test(navigator.userAgent || "");
    function anchor(cls, label, icon, href, aria) {
      return el("a", { class: "sbtn " + cls, href: href, target: "_blank", rel: "noopener noreferrer", "aria-label": aria || ("Share on " + label) }, [UI.icon(icon), label]);
    }
    if (navigator.share) {   // first and most useful: the device's own share sheet shows every installed app
      var more = el("button", { class: "sbtn gen", type: "button", "aria-label": "Share using your device’s apps" }, [UI.icon("share"), "Share…"]);
      more.onclick = function () {
        nativeShare({ title: "ME2U", text: text, url: url }).then(function (ok) { if (!ok) UI.copy(url).then(function () { UI.toast("Sharing isn’t available. Link copied."); }); });
      };
      grid.appendChild(more);
    }
    grid.appendChild(anchor("wa", "WhatsApp", "whatsapp", link.whatsapp, "Share on WhatsApp"));
    if (/android/i.test(navigator.userAgent || "")) {
      var biz = anchor("wa", "WhatsApp Business", "biz", link.whatsappBiz, "Share on WhatsApp Business (needs the app)");
      biz.removeAttribute("target"); biz.setAttribute("data-wa-business", "");
      grid.appendChild(biz);
    }
    grid.appendChild(anchor("tg", "Telegram", "telegram", link.telegram));
    if (mobile) grid.appendChild(anchor("ms", "Messenger", "messenger", link.messenger, "Share on Messenger (needs the Messenger app)"));
    grid.appendChild(anchor("fb", "Facebook", "facebook", link.facebook));
    grid.appendChild(anchor("xx", "X", "x", link.x));
    if (!navigator.share) {
      var cp = el("button", { class: "sbtn gen", type: "button", "aria-label": "Copy link" }, [UI.icon("copy"), "Copy link"]);
      cp.onclick = copyBtn.onclick;
      grid.appendChild(cp);
    }
    root.appendChild(grid);
    if (navigator.share) root.appendChild(el("p", { class: "muted tiny center-text", text: "“Share…” lists every app on your phone, including WhatsApp Business if you have it." }));

    var qc = el("canvas", { role: "img", "aria-label": "QR code for " + url });
    var dl = el("button", { class: "btn alt sm", type: "button" }, [UI.icon("download"), "Save QR code"]);
    try { QR.draw(qc, url, { scale: 8, margin: 2 }); }
    catch (e) { console.error("QR generation failed", e); qc = null; dl.hidden = true; }
    dl.onclick = function () { download(qrPng(url, opts.name), "me2u-qr.png"); };
    root.appendChild(el("div", { class: "qrbox" }, [qc, el("span", { class: "muted", text: "Scan to open the profile" }), dl]));
    return root;
  }

  function sheet(opts) {
    return UI.sheet({ title: opts.title || "Share profile", desc: opts.desc || "Anyone with the link can send an anonymous message.", body: panel(opts) });
  }

  /* Share an image file (profile card, message card, QR). Uses the system share sheet when the browser can share files.
     Resolves {ok:true} when shared or the user closed the sheet, {ok:false, unsupported:true} when the browser cannot
     share files (the caller then offers Download), {ok:false} on error. */
  function shareFile(blob, filename, o) {
    o = o || {};
    var f; try { f = new File([blob], filename, { type: blob.type }); } catch (e) { f = null; }
    if (!f || !navigator.canShare || !navigator.share || !navigator.canShare({ files: [f] })) return Promise.resolve({ ok: false, unsupported: true });
    return navigator.share({ files: [f], title: o.title || "ME2U", text: o.text || "" }).then(function () { return { ok: true }; }, function (e) {
      return e && e.name === "AbortError" ? { ok: true, cancelled: true } : { ok: false };
    });
  }

  /* "My QR code" sheet: the real profile URL, drawn on this device. Save, share (as an image where the browser allows), copy. */
  function qrSheet(opts) {
    var url = opts.url, name = opts.name || "";
    var qc = el("canvas", { role: "img", "aria-label": "QR code for " + url });
    var ok = true;
    try { QR.draw(qc, url, { scale: 8, margin: 2 }); } catch (e) { console.error("QR generation failed", e); ok = false; }
    var box = el("div", { class: "qrbox flatqr" }, [ok ? qc : el("p", { class: "muted", text: "The QR code could not be drawn in this browser." }), el("b", { class: "qr-url", text: url }), el("span", { class: "muted tiny", text: "Scan with a phone camera to open this profile." })]);
    var body = el("div", {}, [box]);
    function blob() { return new Promise(function (res) { qrPng(url, name).toBlob(function (b) { res(b); }, "image/png"); }); }
    var save = el("button", { class: "btn alt", type: "button" }, [UI.icon("download"), "Save image"]);
    var shr = el("button", { class: "btn alt", type: "button" }, [UI.icon("share"), "Share image"]);
    var cp = el("button", { class: "btn alt", type: "button" }, [UI.icon("copy"), "Copy link"]);
    save.disabled = shr.disabled = !ok;
    save.onclick = function () { download(qrPng(url, name), "me2u-qr.png"); };
    shr.onclick = function () {
      blob().then(function (b) {
        if (!b) return UI.toast("Couldn't create the image", "error");
        return shareFile(b, "me2u-qr.png", { title: "ME2U" }).then(function (r) {
          if (r.unsupported) UI.toast("This browser can't share image files. Use Save image instead.", "error");
          else if (!r.ok) UI.toast("The browser blocked sharing this image. Use Save image instead.", "error");
        });
      });
    };
    cp.onclick = function () { UI.copy(url).then(function (c) { UI.toast(c ? "Link copied" : "Couldn't copy. Select the link and copy it.", c ? "" : "error"); }); };
    body.appendChild(el("div", { class: "grid2 mt12" }, [save, shr]));
    body.appendChild(el("div", { class: "grid2 mt8" }, [cp, el("button", { class: "btn", type: "button", text: "Done", onclick: function () { s.close(); } })]));
    var s = UI.sheet({ title: name || "My QR code", desc: "Your public profile link as a QR code.", body: body });
    return s;
  }

  window.Share = { panel: panel, sheet: sheet, qrSheet: qrSheet, urls: urls, native: nativeShare, file: shareFile };
})();
