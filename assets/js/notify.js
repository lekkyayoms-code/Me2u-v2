/* Notifications: real Web Push (subscription + preferences) and the in-app notification history.
 * Nothing here pretends to work: every success message follows a confirmed server response, and everything
 * is hidden/explained when the server side (migration 6 + push Edge Functions + VAPID) isn't switched on.
 * The private VAPID key never exists in the frontend; only the public key is read from config.js. */
(function () {
  var el = UI.el, $ = UI.$;
  var ctx = null, unread = 0, timer = 0, prefs = { push_new_message: true, push_referral: true, push_badge: true };
  var K_ON = "me2u_push_on", K_EP = "me2u_push_endpoint";

  function supported() { return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window; }
  function ios() { var ua = navigator.userAgent || ""; return /iphone|ipad|ipod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1); }
  function vapidKey() { return (CONFIG.BACKEND.notifications || {}).vapidPublicKey || ""; }
  function keyBytes(s) { var pad = "=".repeat((4 - s.length % 4) % 4), b = atob((s + pad).replace(/-/g, "+").replace(/_/g, "/")), out = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) out[i] = b.charCodeAt(i); return out; }
  function sameKey(sub) {
    try { var a = new Uint8Array(sub.options.applicationServerKey || []), b = keyBytes(vapidKey()); if (a.length !== b.length) return false; for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; } catch (e) { return false; }
  }
  function getReg() { return navigator.serviceWorker.ready; }
  function getSub() { return getReg().then(function (r) { return r.pushManager.getSubscription(); }); }

  async function status() {
    var s = { backend: Backend.notificationsEnabled(), supported: supported(), permission: "unsupported", subscribed: false, needsInstall: false };
    if (!s.supported) { s.needsInstall = ios() && !PWA.isStandalone(); return s; }
    s.permission = Notification.permission;
    try { var sub = await getSub(); s.subscribed = !!sub && s.permission === "granted"; } catch (e) {}
    return s;
  }

  async function enable() {
    if (!Backend.notificationsEnabled()) return { ok: false, error: "Notifications aren’t switched on for this server yet." };
    if (!supported()) return { ok: false, error: ios() && !PWA.isStandalone() ? "On iPhone, add ME2U to your Home Screen first, then turn notifications on." : "This browser doesn’t support push notifications." };
    var perm = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    if (perm !== "granted") return { ok: false, denied: perm === "denied", error: perm === "denied" ? "Notifications are blocked for ME2U. Allow them in your browser or phone settings, then try again." : "Permission wasn’t granted." };
    var reg = await getReg(), sub = await reg.pushManager.getSubscription();
    try {
      if (sub && !sameKey(sub)) { await sub.unsubscribe(); sub = null; }
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(vapidKey()) });
    } catch (e) { console.error("[ME2U] push subscribe failed", e); return { ok: false, error: "Couldn’t set up notifications on this device." }; }
    var j = sub.toJSON();
    var r = await Backend.pushRequest("subscribe", { subscription: { endpoint: j.endpoint, keys: j.keys } });
    if (!r.ok) { try { await sub.unsubscribe(); } catch (e) {} return { ok: false, error: r.error || "Couldn’t save your notification settings." }; }   // no half-enabled state
    try { localStorage.setItem(K_ON, "1"); localStorage.setItem(K_EP, j.endpoint); } catch (e) {}
    return { ok: true };
  }
  async function disable() {
    var err = "";
    try {
      var sub = await getSub();
      if (sub) {
        var r = await Backend.pushRequest("unsubscribe", { endpoint: sub.endpoint });
        if (!r.ok) err = r.error || "";
        await sub.unsubscribe();
      }
    } catch (e) { err = "Couldn’t turn notifications off completely."; }
    try { localStorage.removeItem(K_ON); localStorage.removeItem(K_EP); } catch (e) {}
    return err ? { ok: false, error: err } : { ok: true };
  }
  // Browsers occasionally rotate a push subscription. If the user had notifications on, quietly register the new one.
  async function sync() {
    try {
      if (!Backend.notificationsEnabled() || !supported() || Notification.permission !== "granted" || localStorage.getItem(K_ON) !== "1") return;
      var sub = await getSub();
      if (sub && sameKey(sub) && localStorage.getItem(K_EP) === sub.endpoint) return;
      await enable();
    } catch (e) { console.warn("[ME2U] push sync skipped", e); }
  }

  /* ---------- preferences (own row, RLS-protected) ---------- */
  async function loadPrefs() {
    var r = await ctx.sb.from("notification_preferences").select("push_new_message,push_referral,push_badge").maybeSingle();
    if (!r.error && r.data) prefs = r.data;
    return !r.error;
  }
  async function savePrefs(vals) {
    var up = Object.assign({ updated_at: new Date().toISOString() }, vals);
    var r = await ctx.sb.from("notification_preferences").update(up).eq("user_id", ctx.uid).select("user_id");
    if (!r.error && (!r.data || !r.data.length)) r = await ctx.sb.from("notification_preferences").insert(Object.assign({ user_id: ctx.uid }, vals)).select("user_id");
    return !r.error;
  }

  /* ---------- settings card ---------- */
  function sw(label, hint, checked, onChange) {
    var inp = el("input", { type: "checkbox" }); inp.checked = checked;
    inp.onchange = function () { onChange(inp); };
    return { node: el("label", { class: "switch" }, [el("span", {}, [el("strong", { text: label }), el("br"), el("span", { class: "muted", text: hint })]), inp, el("span", { class: "track", "aria-hidden": "true" })]), input: inp };
  }
  async function renderSettings() {
    var host = $("#notifSettings"); if (!host) return;
    host.textContent = "";
    host.appendChild(el("h3", { text: "Notifications" }));
    var st = await status();
    if (!st.backend) {
      host.appendChild(el("p", { class: "muted", text: "Push notifications aren’t switched on for this server yet, so ME2U can’t alert you when the app is closed." }));
      host.appendChild(el("p", { class: "muted tiny", text: "New messages still show as a number on the Inbox tab when you open ME2U." }));
      return;
    }
    if (!st.supported) {
      host.appendChild(el("p", { class: "muted", text: st.needsInstall ? "On iPhone and iPad, notifications work after you add ME2U to your Home Screen. Open the Share menu in Safari, choose “Add to Home Screen”, then open ME2U from there." : "This browser doesn’t support push notifications. Try Chrome on Android." }));
      if (st.needsInstall) { var hb = el("button", { class: "btn alt sm", type: "button", text: "How to install" }); hb.onclick = function () { PWA.howTo(); }; host.appendChild(hb); }
      return;
    }
    var msg = el("p", { class: "msg-line", role: "alert", "aria-live": "polite" });
    var main = sw("Notifications on this device", st.permission === "denied" ? "Blocked in your browser settings." : "Get an alert when something new happens.", st.subscribed, async function (inp) {
      inp.disabled = true; msg.className = "msg-line"; msg.textContent = "";
      var r = inp.checked ? await enable() : await disable();
      inp.disabled = false;
      if (!r.ok) { inp.checked = !inp.checked; msg.className = "msg-line err"; msg.textContent = r.error || "Something went wrong."; }
      else { UI.toast(inp.checked ? "Notifications turned on" : "Notifications turned off"); }
      renderSettings(); homeCard();
    });
    if (st.permission === "denied") main.input.disabled = true;
    host.appendChild(main.node); host.appendChild(msg);
    if (st.permission === "denied") host.appendChild(el("p", { class: "muted tiny", text: "To turn them on, allow notifications for this site in your browser or phone settings, then reload ME2U." }));

    if (st.subscribed) {
      await loadPrefs();
      [["push_new_message", "New messages", "Never shows the message itself."], ["push_referral", "Referrals", "When a friend you invited joins."], ["push_badge", "Badges", "When you unlock a new badge."]].forEach(function (c) {
        var s = sw(c[1], c[2], prefs[c[0]] !== false, async function (inp) {
          var v = {}; v[c[0]] = inp.checked; inp.disabled = true;
          var ok = await savePrefs(v); inp.disabled = false;
          if (!ok) { inp.checked = !inp.checked; UI.toast("Couldn’t save that setting", "error"); } else prefs[c[0]] = inp.checked;
        });
        host.appendChild(s.node);
      });
      var test = el("button", { class: "btn alt sm mt8", type: "button" }, [UI.icon("bell"), "Send a test notification"]);
      test.onclick = function () {
        UI.busy(test, "Sending…", async function () {
          var r = await Backend.pushRequest("test");
          UI.toast(r.ok ? "Test sent. It should appear in a few seconds." : (r.error || "The test failed"), r.ok ? "" : "error");
        });
      };
      host.appendChild(test);
    }
    host.appendChild(el("p", { class: "muted tiny mt8", text: "Notifications never include the text of a message or who sent it." }));
  }

  /* ---------- home prompt ---------- */
  async function homeCard() {
    var c = $("#pushCard"); if (!c) return;
    if (!Backend.notificationsEnabled() || !supported()) { c.hidden = true; return; }
    var st = await status();
    c.hidden = !(st.permission === "default" && !st.subscribed);
  }

  /* ---------- history ---------- */
  function setBadge(n) {
    unread = n; var b = $("#bellBadge"); if (!b) return;
    b.hidden = !n; b.textContent = n > 99 ? "99+" : String(n);
    var bell = $("#bell"); if (bell) bell.setAttribute("aria-label", n ? "Notifications, " + n + " unread" : "Notifications");
  }
  async function refreshCount() {
    if (!Backend.notificationsEnabled() || !ctx) return;
    try {
      var r = await ctx.sb.from("notifications").select("id", { count: "exact", head: true }).eq("is_read", false);
      if (!r.error) setBadge(r.count || 0);
    } catch (e) {}
  }
  var ICON = { message: "inbox", referral: "users", badge: "medal", system: "bell" };
  function target(url) { // only same-site dashboard hashes are followed
    try { var u = new URL(url, location.origin); if (u.origin === location.origin && u.pathname === "/dashboard.html" && /^#[a-z]+(\/[0-9a-f-]{36})?$/.test(u.hash)) return u.hash; } catch (e) {}
    return "#home";
  }
  async function showHistory() {
    var root = $("#notifRoot"); root.textContent = "";
    root.appendChild(el("h2", { text: "Notifications" }));
    if (!Backend.notificationsEnabled()) {
      root.appendChild(el("div", { class: "empty" }, [el("div", { class: "ico-bubble" }, [UI.icon("bell")]), el("h2", { text: "Not available yet" }), el("p", { class: "muted", text: "Notification history appears here once notifications are switched on for this server." })]));
      return;
    }
    var list = el("div", { class: "notif-list", "aria-live": "polite" }, [el("div", { class: "sk b" }), el("div", { class: "sk b" })]);
    var markAll = el("button", { class: "linkbtn", type: "button", text: "Mark all read" }), clear = el("button", { class: "linkbtn bad-text", type: "button", text: "Clear all" });
    root.appendChild(el("div", { class: "toolbar tight" }, [markAll, clear]));
    root.appendChild(list);
    var r = await ctx.sb.from("notifications").select("id,kind,title,body,url,is_read,created_at").order("created_at", { ascending: false }).limit(60);
    list.textContent = "";
    if (r.error) { list.appendChild(el("p", { class: "muted center-text", text: "Couldn’t load your notifications." })); markAll.hidden = clear.hidden = true; return; }
    var rows = r.data || [];
    function paint() {
      list.textContent = "";
      markAll.hidden = !rows.some(function (n) { return !n.is_read; }); clear.hidden = !rows.length;
      if (!rows.length) { list.appendChild(el("div", { class: "empty" }, [el("div", { class: "ico-bubble" }, [UI.icon("bell")]), el("h2", { text: "Nothing yet" }), el("p", { class: "muted", text: "New messages, referrals and badges will show up here." })])); return; }
      rows.forEach(function (n) {
        var open = el("button", { class: "notif-main", type: "button" }, [
          el("span", { class: "nic" }, [UI.icon(ICON[n.kind] || "bell")]),
          el("span", { class: "ntx" }, [el("b", { text: n.title }), el("span", { text: n.body }), el("time", { datetime: n.created_at, text: UI.ago(n.created_at) })]),
          n.is_read ? null : el("span", { class: "dot", title: "Unread" })
        ]);
        open.onclick = async function () {
          if (!n.is_read) { var u = await ctx.sb.from("notifications").update({ is_read: true }).eq("id", n.id).select("id"); if (!u.error) { n.is_read = true; refreshCount(); } }
          location.hash = target(n.url);
        };
        var del = el("button", { class: "iconbtn", type: "button", "aria-label": "Delete notification" }, [UI.icon("trash")]);
        del.onclick = async function () { var d = await ctx.sb.from("notifications").delete().eq("id", n.id).select("id"); if (d.error) return UI.toast("Couldn’t delete it", "error"); rows = rows.filter(function (x) { return x !== n; }); paint(); refreshCount(); };
        list.appendChild(el("div", { class: "notif" + (n.is_read ? "" : " unread") }, [open, del]));
      });
    }
    markAll.onclick = async function () { var u = await ctx.sb.from("notifications").update({ is_read: true }).eq("is_read", false).select("id"); if (u.error) return UI.toast("Couldn’t mark them read", "error"); rows.forEach(function (n) { n.is_read = true; }); paint(); refreshCount(); };
    clear.onclick = async function () {
      var ok = await UI.confirm({ title: "Clear all notifications?", text: "This removes your notification history. Messages are not affected.", confirmLabel: "Clear all", danger: true }); if (!ok) return;
      var ids = rows.map(function (n) { return n.id; }); var d = await ctx.sb.from("notifications").delete().in("id", ids).select("id");
      if (d.error) return UI.toast("Couldn’t clear them", "error"); rows = []; paint(); refreshCount();
    };
    paint();
  }

  window.Notify = { status: status, enable: enable, disable: disable, sync: sync, refreshCount: refreshCount, _keyBytes: keyBytes, _target: target };

  App.view("notifications", { onShow: function () { if (ctx) showHistory(); } });
  App.view("settings", { onShow: function () { if (ctx) renderSettings(); } });
  App.view("home", { onShow: function () { if (ctx) homeCard(); } });
  App.ready(function (c) {
    ctx = c;
    refreshCount(); sync(); homeCard();
    App.on("visible", refreshCount);
    timer = setInterval(function () { if (!document.hidden) refreshCount(); }, 60000);
    if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", function (e) { if (!e.data) return; if (e.data.type === "push-received") { refreshCount(); App.emit("visible"); } else if (e.data.type === "navigate" && /^#[a-z]+(\/[0-9a-f-]{36})?$/.test(e.data.hash || "")) location.hash = e.data.hash; });
  });
})();
