/* PWA: service worker registration, install experience, offline notice and update banner.
 * - Android Chrome: captures beforeinstallprompt and shows a real install button.
 * - Browsers without that event (iOS Safari, Firefox, desktop Safari): shows manual instructions.
 * - Never claims the app is installed unless the browser says so (appinstalled / standalone).
 * - The status sheet only reports real browser state (connection, display mode, service worker, install prompt).
 */
(function () {
  var APP_VERSION = "3.1.5";
  var deferred = null, listeners = [], reg = null, sw = "checking";
  var standalone = (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || window.navigator.standalone === true;
  function emit() { listeners.forEach(function (f) { try { f(); } catch (e) {} }); }
  function online() { return navigator.onLine !== false; }

  window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); deferred = e; emit(); });
  window.addEventListener("appinstalled", function () { deferred = null; standalone = true; try { localStorage.setItem("me2u_installed", "1"); } catch (e) {} emit(); if (window.UI) UI.toast("ME2U installed"); });
  try { matchMedia("(display-mode: standalone)").addEventListener("change", function () { standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true; emit(); }); } catch (e) {}

  /* ---- update banner ---- */
  function hideUpdate() { var h = document.getElementById("sys"); if (h) h.textContent = ""; }
  function showUpdate() {
    if (!window.UI) return;
    var h = document.getElementById("sys");
    if (!h) { h = UI.el("div", { id: "sys" }); document.body.appendChild(h); }
    h.textContent = "";
    var go = UI.el("button", { class: "btn sm", type: "button", text: "Update now" });
    go.onclick = function () {
      if (!reg || !reg.waiting) return;
      go.disabled = true;
      go.textContent = "Updating…";
      var reloaded = false;
      function reloadApp() {
        if (reloaded) return;
        reloaded = true;
        location.reload();
      }
      navigator.serviceWorker.addEventListener("controllerchange", reloadApp, { once: true });
      reg.waiting.postMessage("skipWaiting");
      setTimeout(function () {
        if (!reloaded && reg && reg.waiting) {
          go.disabled = false;
          go.textContent = "Try update again";
          UI.toast("Update is taking longer than expected.", "error");
        }
      }, 15000);
    };
    var x = UI.el("button", { class: "iconbtn", type: "button", "aria-label": "Dismiss" }, [UI.icon("close")]); x.onclick = hideUpdate;
    h.appendChild(UI.el("div", { class: "upd glass", role: "status" }, [
      UI.el("span", { class: "av" }, [UI.icon("refresh")]),
      UI.el("div", { class: "tx" }, [UI.el("b", { text: "Update available" }), UI.el("span", { text: "A new version of ME2U is ready." })]),
      go, x
    ]));
  }

  /* ---- service worker ---- */
  if (!("serviceWorker" in navigator)) sw = "unsupported";
  else if (location.protocol === "file:") sw = "file";
  else {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("/sw.js").then(function (r) {
        reg = r; sw = r.active ? "active" : "installing";
        r.addEventListener("updatefound", function () {
          var w = r.installing;
          if (w) w.addEventListener("statechange", function () {
            if (w.state === "installed" && navigator.serviceWorker.controller) showUpdate();
          });
        });
        navigator.serviceWorker.ready.then(function () {
          sw = "active";
          emit();
          if (reg && reg.waiting) showUpdate();
          reg && reg.update().catch(function () {});
        });
        document.addEventListener("visibilitychange", function () {
          if (document.visibilityState === "visible" && reg) {
            reg.update().then(function () {
              if (reg.waiting) showUpdate();
            }).catch(function () {});
          }
        });
        window.addEventListener("online", function () {
          if (reg) reg.update().catch(function () {});
        });
        setInterval(function () {
          if (reg && navigator.onLine !== false) reg.update().catch(function () {});
        }, 6 * 60 * 60 * 1000);
        emit();
      }).catch(function (e) { sw = "missing"; console.warn("[ME2U] service worker not registered", e); emit(); });
    });
  }

  /* ---- offline notice (real navigator.onLine state) ---- */
  var netbar = null;
  function paintNet() {
    if (!window.UI || !document.body) return;
    if (!netbar) {
      netbar = UI.el("div", { class: "netbar", id: "netbar", role: "status", hidden: true }, [UI.icon("wifioff"), UI.el("span", { text: "You are offline. Messages can't load or send until you reconnect." })]);
      document.body.insertBefore(netbar, document.body.firstChild);
    }
    netbar.hidden = online();
  }
  window.addEventListener("online", function () { paintNet(); if (window.UI) UI.toast("Back online"); emit(); });
  window.addEventListener("offline", function () { paintNet(); if (window.UI) UI.toast("You are offline", "error"); emit(); });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", paintNet); else paintNet();

  function platform() {
    var ua = navigator.userAgent || "";
    if (/iphone|ipad|ipod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "ios";
    if (/android/i.test(ua)) return "android";
    return "desktop";
  }
  var STEPS = {
    android: ["Open ME2U in Chrome.", "Open the browser menu, the three dots at the top right.", "Tap Install app or Add to Home screen, then confirm.", "ME2U appears with your other apps and opens full screen."],
    ios: ["Open ME2U in Safari.", "Tap the Share button, the square with an arrow pointing up.", "Scroll down and choose Add to Home Screen.", "Tap Add. ME2U appears on your home screen."],
    desktop: ["Open ME2U in Chrome or Edge.", "Look for the install icon at the right end of the address bar, or open the browser menu.", "Choose Install ME2U and confirm.", "In Safari on a Mac, use File, then Add to Dock."]
  };
  function capRow(icon, title, desc, status, tone) {
    return UI.el("div", { class: "cap" }, [UI.icon(icon), UI.el("div", { class: "tx" }, [UI.el("b", { text: title }), UI.el("span", { text: desc })]), UI.el("span", { class: "st " + (tone || ""), text: status })]);
  }

  function howTo() {
    var cur = platform(), body = UI.el("div", {}), rows = UI.el("div", { class: "card flat", style: "padding:4px 14px;margin-bottom:12px" }), tabs = UI.el("div", { class: "tabs", role: "tablist", "aria-label": "Device" }), list = UI.el("ol", { class: "steps" });
    rows.appendChild(capRow("phone", "Installed on this device", standalone ? "ME2U is running as an installed app." : "ME2U is running in a browser tab.", standalone ? "Installed" : "Not installed", standalone ? "ok" : ""));
    rows.appendChild(capRow("download", "One-tap install", deferred ? "Your browser is ready to install ME2U." : "Not offered by this browser right now. Use the steps below.", deferred ? "Ready" : "Manual", deferred ? "ok" : ""));
    function paint() {
      list.textContent = "";
      STEPS[cur].forEach(function (t) { list.appendChild(UI.el("li", {}, [UI.el("span", { text: t })])); });
      UI.$$(".tab", tabs).forEach(function (b) { var on = b.dataset.p === cur; b.classList.toggle("on", on); b.setAttribute("aria-selected", on); });
    }
    [["android", "Android Chrome"], ["ios", "iPhone Safari"], ["desktop", "Desktop"]].forEach(function (t) {
      var b = UI.el("button", { class: "tab", type: "button", role: "tab", "data-p": t[0], text: t[1] }); b.onclick = function () { cur = t[0]; paint(); }; tabs.appendChild(b);
    });
    body.appendChild(rows); body.appendChild(tabs); body.appendChild(list); paint();
    var buttons = [{ label: "Got it", cls: "alt" }];
    if (deferred && !standalone) buttons.unshift({ label: "Install ME2U", onClick: function () { PWA.install(); } });
    UI.sheet({ title: "Install ME2U", desc: "Its own icon, full screen, no address bar.", body: body, buttons: buttons });
  }

  function swText() {
    return ({
      checking: ["Checking for a service worker.", "Checking", ""],
      unsupported: ["This browser does not support service workers, so there is no offline page.", "Unavailable", ""],
      file: ["Not possible when the page is opened as a file. It needs HTTPS hosting.", "Needs hosting", "warn"],
      missing: ["No service worker could be registered here.", "Not active", "warn"],
      installing: ["Registered and installing.", "Installing", "warn"],
      active: ["Active. If a page cannot load without a connection, ME2U shows its offline page.", "Active", "ok"]
    })[sw];
  }
  function info() {
    var body = UI.el("div", {}), card = UI.el("div", { class: "card flat", style: "padding:4px 14px" }), t = swText();
    card.appendChild(capRow("refresh", "App version", "ME2U V2 version " + APP_VERSION, "Installed", "ok"));
    card.appendChild(capRow(online() ? "check" : "wifioff", "Connection", online() ? "You are online." : "You are offline. Messages can't load or send until you reconnect.", online() ? "Online" : "Offline", online() ? "ok" : "warn"));
    card.appendChild(capRow("phone", "Display mode", standalone ? "Opened as an installed app." : "Opened in a browser tab.", standalone ? "App" : "Browser", ""));
    card.appendChild(capRow("download", "Install prompt", deferred ? "Your browser can install ME2U with one tap." : "Not offered by this browser right now.", deferred ? "Ready" : "Manual", deferred ? "ok" : ""));
    card.appendChild(capRow("cloud", "Offline page", t[0], t[1], t[2]));
    body.appendChild(card);
    body.appendChild(UI.el("p", { class: "note", text: "Your inbox is never stored on this device for offline use. Messages always load fresh from the server." }));
    var chk = UI.el("button", { class: "btn alt", type: "button" }, [UI.icon("refresh"), "Check for updates"]);
    chk.onclick = function () {
      if (!reg) return UI.toast("No service worker is registered here, so there is nothing to check.", "error");
      UI.toast("Checking for updates");
      reg.update().then(function () {
        if (reg.waiting) showUpdate();
        else if (reg.installing) UI.toast("Update found. Downloading it now.");
        else UI.toast("You are on the latest version");
      }, function () { UI.toast("Could not check for updates. Are you offline?", "error"); });
    };
    body.appendChild(chk);
    UI.sheet({ title: "Offline and updates", desc: "What ME2U can do without a connection, and how updates arrive.", body: body, buttons: [{ label: "Close", cls: "alt" }] });
  }

  window.PWA = {
    isStandalone: function () { return standalone; },
    canPrompt: function () { return !!deferred; },
    onChange: function (f) { listeners.push(f); },
    /* One call for every "Install" button: native prompt if available, instructions otherwise. */
    install: function () {
      if (deferred) {
        var d = deferred; deferred = null; emit();
        d.prompt();
        return d.userChoice.then(function (c) { if (c.outcome !== "accepted") UI.toast("Install cancelled"); });
      }
      howTo(); return Promise.resolve();
    },
    howTo: howTo,
    info: info
  };
})();
