/* Profile picture chooser + cropper (gallery -> pan/zoom/rotate in a circle -> save).
 * Cropping/preview run fully in the browser. Saving goes through Backend.uploadProfilePicture,
 * which only reports success when the server confirms. */
(function () {
  var el = UI.el, SIZE = 512;

  function open(o) { // o: {name, currentUrl, onSaved(url), onRemoved()}
    var L = (window.CONFIG && CONFIG.LIMITS) || {}, MAXB = L.maxProfilePictureBytes || 2097152;
    var img = null, rot = 0, zoom = 1, ox = 0, oy = 0, minZoom = 1, V = 280;
    var file = el("input", { type: "file", accept: "image/jpeg,image/png,image/webp", class: "sr", tabindex: "-1", "aria-hidden": "true" });
    var cv = el("canvas", { class: "crop-cv", width: V * 2, height: V * 2, "aria-label": "Drag to position your picture", tabindex: "0" });
    var stage = el("div", { class: "crop-stage" }, [cv, el("div", { class: "crop-mask", "aria-hidden": "true" })]);
    var slider = el("input", { type: "range", min: "1", max: "4", step: "0.01", value: "1", "aria-label": "Zoom", class: "range" });
    var rotBtn = el("button", { type: "button", class: "btn alt sm" }, [UI.icon("rotate"), "Rotate"]);
    var pick = el("button", { type: "button", class: "btn alt sm" }, [UI.icon("image"), "Choose from gallery"]);
    var info = el("p", { class: "muted center-text" });
    var msg = el("p", { class: "msg-line", role: "alert" });
    var empty = el("div", { class: "crop-empty" }, [el("div", { class: "av xl", id: "cropAv" }), el("p", { class: "muted", text: "Pick a picture from your phone’s gallery. You’ll be able to move and zoom it before saving." }), el("button", { type: "button", class: "btn", id: "cropPick" }, [UI.icon("image"), "Choose from gallery"])]);
    var editor = el("div", { hidden: true }, [stage, el("div", { class: "crop-ctl" }, [slider, rotBtn]), pick]);
    var body = el("div", {}, [file, empty, editor, info, msg]);
    UI.setAvatar(UI.$("#cropAv", empty), o.name, o.currentUrl);
    if (!Backend.profilePicturesEnabled()) body.insertBefore(el("div", { class: "banner" }, [el("b", { text: "Heads up: " }), "saving profile pictures isn’t switched on for this server yet, so you can preview but not save."]), file);

    var sheet = UI.sheet({ title: "Profile picture", desc: "Shown on your dashboard and public ME2U page.", body: body, buttons: [
      { label: "Cancel", cls: "alt" },
      { label: "Save picture", keepOpen: true, onClick: save }
    ] });
    var saveBtn = UI.$$(".btns .btn", sheet.box)[1]; saveBtn.disabled = true;

    function draw() {
      var g = cv.getContext("2d"), S = cv.width;
      g.fillStyle = "#222"; g.fillRect(0, 0, S, S);
      if (!img) return;
      g.save(); g.translate(S / 2 + ox * 2, S / 2 + oy * 2); g.rotate(rot * Math.PI / 2); g.scale(zoom * 2, zoom * 2);
      g.drawImage(img, -img.width / 2, -img.height / 2); g.restore();
    }
    function fit() {
      var w = rot % 2 ? img.height : img.width, h = rot % 2 ? img.width : img.height;
      minZoom = Math.max(V / w, V / h); zoom = minZoom; slider.min = String(minZoom); slider.max = String(minZoom * 4); slider.value = String(zoom); ox = oy = 0;
    }
    function clamp() {
      var w = (rot % 2 ? img.height : img.width) * zoom, h = (rot % 2 ? img.width : img.height) * zoom;
      var mx = Math.max(0, (w - V) / 2), my = Math.max(0, (h - V) / 2);
      ox = Math.max(-mx, Math.min(mx, ox)); oy = Math.max(-my, Math.min(my, oy));
    }
    async function loadFile(f) {
      msg.textContent = "";
      if (!f) return;
      if (!/^image\/(jpeg|png|webp)$/.test(f.type)) { msg.className = "msg-line err"; msg.textContent = "Please choose a JPG, PNG or WEBP picture."; return; }
      try { img = window.createImageBitmap ? await createImageBitmap(f, { imageOrientation: "from-image" }) : await new Promise(function (r, j) { var i = new Image(); i.onload = function () { r(i); }; i.onerror = j; i.src = URL.createObjectURL(f); }); }
      catch (e) { msg.className = "msg-line err"; msg.textContent = "That picture couldn’t be opened."; return; }
      rot = 0; fit(); draw(); empty.hidden = true; editor.hidden = false; saveBtn.disabled = false;
      info.textContent = "Drag to reposition. Use the slider to zoom.";
    }
    file.onchange = function () { loadFile(file.files[0]); file.value = ""; };
    UI.$("#cropPick", empty).onclick = pick.onclick = function () { file.click(); };
    slider.oninput = function () { zoom = parseFloat(slider.value); clamp(); draw(); };
    rotBtn.onclick = function () { rot = (rot + 1) % 4; fit(); draw(); };

    var drag = null;
    cv.onpointerdown = function (e) { drag = { x: e.clientX, y: e.clientY, ox: ox, oy: oy }; try { cv.setPointerCapture(e.pointerId); } catch (x) {} };
    cv.onpointermove = function (e) { if (!drag) return; ox = drag.ox + (e.clientX - drag.x); oy = drag.oy + (e.clientY - drag.y); clamp(); draw(); };
    cv.onpointerup = cv.onpointercancel = function () { drag = null; };
    cv.onkeydown = function (e) { var d = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }[e.key]; if (d) { e.preventDefault(); ox += d[0]; oy += d[1]; clamp(); draw(); } };

    async function render() { // final square crop
      var out = document.createElement("canvas"); out.width = out.height = SIZE;
      var g = out.getContext("2d"), k = SIZE / V;
      g.fillStyle = "#fff"; g.fillRect(0, 0, SIZE, SIZE);
      g.translate(SIZE / 2 + ox * k, SIZE / 2 + oy * k); g.rotate(rot * Math.PI / 2); g.scale(zoom * k, zoom * k);
      g.drawImage(img, -img.width / 2, -img.height / 2);
      for (var q = 0.9; q >= 0.5; q -= 0.1) { var b = await new Promise(function (r) { out.toBlob(r, "image/jpeg", q); }); if (b && b.size <= MAXB) return b; }
      return null;
    }
    async function save(close, btn) {
      msg.className = "msg-line"; msg.textContent = "";
      if (!Backend.profilePicturesEnabled()) { msg.className = "msg-line err"; msg.textContent = "Profile pictures aren’t switched on yet, so this can’t be saved."; return; }
      btn.disabled = true; btn.textContent = "Uploading…";
      var blob = await render();
      if (!blob) { btn.disabled = false; btn.textContent = "Save picture"; msg.className = "msg-line err"; msg.textContent = "That picture is too large even after compressing."; return; }
      var r = await Backend.uploadProfilePicture(blob, function (p) { btn.textContent = "Uploading " + Math.round(p * 100) + "%"; });
      btn.disabled = false; btn.textContent = "Save picture";
      if (!r.ok) { msg.className = "msg-line err"; msg.textContent = r.error || "Upload failed. Please try again."; return; }
      close(); UI.toast("Profile picture updated"); if (o.onSaved) o.onSaved(r.url + (r.url.indexOf("?") < 0 ? "?v=" + Date.now() : ""));
    }
  }

  async function remove(o) {
    var ok = await UI.confirm({ title: "Remove profile picture?", text: "Your default avatar will be shown instead.", confirmLabel: "Remove", danger: true });
    if (!ok) return;
    var r = await Backend.removeProfilePicture();
    if (!r.ok) return UI.toast(r.error || "Couldn’t remove the picture", "error");
    UI.toast("Picture removed"); if (o && o.onRemoved) o.onRemoved();
  }
  window.Avatar = { open: open, remove: remove };
})();
