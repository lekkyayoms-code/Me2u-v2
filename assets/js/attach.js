/* Attachment picker for the anonymous send form.
 * Enforces: max 2 pictures, 1 MB combined, JPEG/PNG/WEBP only (checked by real file signature, not just the name),
 * no video. Previews, per-file size, combined meter, remove buttons, and an optional "Shrink to fit" helper
 * (re-encodes in the browser; this also strips location/camera metadata from photos).
 * The server MUST re-validate everything: this is convenience, not security.
 */
(function () {
  var el = UI.el;

  function sniff(file) {   // read the first bytes to confirm the real type
    return file.slice(0, 12).arrayBuffer().then(function (buf) {
      var b = new Uint8Array(buf), s = function (i, n) { return String.fromCharCode.apply(null, Array.prototype.slice.call(b, i, i + n)); };
      if (b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return "image/jpeg";
      if (b[0] === 0x89 && s(1, 3) === "PNG") return "image/png";
      if (s(0, 4) === "RIFF" && s(8, 4) === "WEBP") return "image/webp";
      return "";
    }, function () { return ""; });
  }

  function load(file) {
    if (window.createImageBitmap) return createImageBitmap(file, { imageOrientation: "from-image" }).catch(function () { return viaImg(file); });
    return viaImg(file);
  }
  function viaImg(file) {
    return new Promise(function (res, rej) { var u = URL.createObjectURL(file), i = new Image(); i.onload = function () { URL.revokeObjectURL(u); res(i); }; i.onerror = function () { URL.revokeObjectURL(u); rej(new Error("decode")); }; i.src = u; });
  }
  function toBlob(c, type, q) { return new Promise(function (r) { c.toBlob(r, type, q); }); }

  /* Re-encode to fit maxBytes. Returns a File or null. */
  async function shrink(file, maxBytes) {
    var img; try { img = await load(file); } catch (e) { return null; }
    var w0 = img.width, h0 = img.height, q = 0.82;
    // start near the target size instead of looping from full resolution (much faster on big phone photos)
    var scale = Math.min(1, 1600 / Math.max(w0, h0), Math.sqrt(maxBytes / Math.max(1, file.size)) * 1.5);
    var type = file.type === "image/png" ? "image/webp" : (file.type || "image/jpeg");
    if (!/jpeg|webp/.test(type)) type = "image/jpeg";
    for (var i = 0; i < 12; i++) {
      var c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w0 * scale)); c.height = Math.max(1, Math.round(h0 * scale));
      var g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      var b = await toBlob(c, type, q);
      if (b && b.size <= maxBytes) { var ext = type === "image/webp" ? ".webp" : ".jpg"; return new File([b], file.name.replace(/\.[^.]+$/, "") + ext, { type: type }); }
      if (q > 0.6) q -= 0.1; else scale *= 0.8;
    }
    return null;
  }

  function mount(host, o) {
    var L = (window.CONFIG && CONFIG.LIMITS) || {};
    var MAX = L.maxAttachments || 2, TOTAL = L.maxAttachmentBytesTotal || 1048576, TYPES = L.attachmentTypes || ["image/jpeg", "image/png", "image/webp"];
    var items = [], disabled = false;

    var input = el("input", { type: "file", accept: TYPES.join(","), multiple: true, class: "sr", tabindex: "-1", "aria-hidden": "true" });
    var add = el("button", { type: "button", class: "dropzone" }, [UI.icon("image"), el("span", { class: "dz-t" }, [el("b", { text: "Add pictures" }), el("span", { class: "muted", text: "Up to " + MAX + " · JPG, PNG or WEBP · " + UI.bytes(TOTAL) + " total" })])]);
    var grid = el("div", { class: "thumbs", "aria-live": "polite" });
    var meterBar = el("i"), meterTxt = el("span");
    var meter = el("div", { class: "meter", hidden: true }, [el("div", { class: "meter-track", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": String(TOTAL), "aria-label": "Combined picture size" }, [meterBar]), meterTxt]);
    var note = el("p", { class: "msg-line err attach-msg", role: "alert", "aria-live": "assertive" });
    host.appendChild(input); host.appendChild(add); host.appendChild(grid); host.appendChild(meter); host.appendChild(note);

    function total() { return items.reduce(function (n, x) { return n + x.file.size; }, 0); }
    function say(t, shrinkable) {
      note.textContent = t || "";
      if (shrinkable) {
        var b = el("button", { type: "button", class: "linkbtn", text: "Shrink to fit" });
        b.onclick = function () { shrinkable(); };
        note.appendChild(document.createTextNode(" ")); note.appendChild(b);
      }
    }
    function render() {
      grid.textContent = "";
      items.forEach(function (it, i) {
        var img = el("img", { src: it.url, alt: "Selected picture " + (i + 1) });
        var rm = el("button", { type: "button", class: "iconbtn thumb-x", "aria-label": "Remove picture " + (i + 1) + " (" + it.file.name + ")" }, [UI.icon("close")]);
        rm.onclick = function () { URL.revokeObjectURL(it.url); items.splice(i, 1); say(""); render(); changed(); };
        grid.appendChild(el("figure", { class: "thumb" }, [img, rm, el("figcaption", {}, [el("span", { class: "tn", text: it.file.name }), el("span", { class: "ts", text: UI.bytes(it.file.size) })])]));
      });
      var t = total(), pct = Math.min(100, t / TOTAL * 100);
      meter.hidden = !items.length;
      meterBar.style.width = pct + "%"; meter.classList.toggle("warn", pct > 85);
      UI.$(".meter-track", meter).setAttribute("aria-valuenow", String(t));
      meterTxt.textContent = UI.bytes(t) + " of " + UI.bytes(TOTAL) + " · " + items.length + "/" + MAX + " pictures";
      add.disabled = disabled || items.length >= MAX;
      UI.$(".dz-t b", add).textContent = items.length ? (items.length >= MAX ? "Maximum reached" : "Add another picture") : "Add pictures";
    }
    function changed() { if (o && o.onChange) o.onChange(items.map(function (x) { return x.file; })); }

    async function accept(file) {
      if (/^video\//.test(file.type)) return say("Videos can’t be attached. Pictures only.");
      var real = await sniff(file);
      if (!real || TYPES.indexOf(real) < 0) return say("“" + file.name + "” isn’t supported. Use JPG, PNG or WEBP pictures.");
      if (items.length >= MAX) return say("You can attach up to " + MAX + " pictures.");
      var room = TOTAL - total();
      if (file.size > room) {
        return say("“" + file.name + "” is " + UI.bytes(file.size) + ". Only " + UI.bytes(Math.max(0, room)) + " left of the " + UI.bytes(TOTAL) + " limit.", room > 20000 ? async function () {
          say("Shrinking…");
          var s = await shrink(file, room);
          if (!s) return say("Couldn’t shrink that picture enough. Try a smaller one.");
          say(""); push(s);
        } : null);
      }
      say(""); push(file);
    }
    function push(file) { items.push({ file: file, url: URL.createObjectURL(file) }); render(); changed(); }

    add.onclick = function () { if (!add.disabled) input.click(); };
    input.onchange = async function () {
      var list = Array.prototype.slice.call(input.files || []); input.value = "";
      for (var i = 0; i < list.length; i++) await accept(list[i]);
    };

    render();
    return {
      files: function () { return items.map(function (x) { return x.file; }); },
      total: total,
      clear: function () { items.forEach(function (x) { URL.revokeObjectURL(x.url); }); items = []; say(""); render(); changed(); },
      setDisabled: function (d) { disabled = d; render(); },
      error: say
    };
  }
  window.Attach = { mount: mount, shrink: shrink };
})();
