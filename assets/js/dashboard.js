(async function () {
  var $ = UI.$, el = UI.el, PAGE = 30, RETENTION = (CONFIG.LIMITS && CONFIG.LIMITS.messageRetentionDays) || 30;
  var uid, user, p, link, avatarUrl = "";
  var items = [], total = 0, filter = "all", order = "desc", query = "", loading = false, lastLoad = 0, reported = {}, stats = { total: 0, unread: 0, week: 0 };
  var selecting = false, selected = {}, searchT = 0, reqId = 0;

  var VIEW_IDS = ["boot", "fatal", "v-home", "v-inbox", "v-msg", "v-share", "v-rewards", "v-notifications", "v-profile", "v-settings", "v-account"];
  function show(id) { VIEW_IDS.forEach(function (s) { $("#" + s).hidden = s !== id; }); }
  function fatal(msg) { $("#fatalTxt").textContent = msg; show("fatal"); }
  ["#out", "#out2"].forEach(function (id) { $(id).appendChild(UI.icon("logout")); $(id).appendChild(document.createTextNode("Log out")); });
  $("#out").onclick = $("#out2").onclick = $("#fatalOut").onclick = $("#menuOut").onclick = logout;
  async function logout() { try { await sb.auth.signOut(); } catch (e) {} location.href = "/index.html"; }
  $("#fatalRetry").onclick = function () { location.reload(); };
  $("#refresh").appendChild(UI.icon("refresh"));
  $("#qClear").appendChild(UI.icon("close"));
  $("#installHide").appendChild(UI.icon("close"));
  $("#bellIc").appendChild(UI.icon("bell"));
  $("#pushCardIc").appendChild(UI.icon("bell"));
  $("#msgBack").appendChild(UI.icon("back")); $("#msgBack").appendChild(document.createTextNode("Inbox"));
  UI.$$("[data-ic]").forEach(function (n) { n.appendChild(UI.icon(n.dataset.ic)); });
  UI.$$("[data-ic-l]").forEach(function (n) { n.insertBefore(UI.icon(n.dataset.icL), n.firstChild); });
  function withIcon(sel, icon, label) { var n = $(sel); n.appendChild(UI.icon(icon)); if (label) n.appendChild(document.createTextNode(label)); }
  withIcon("#copy", "copy"); withIcon("#share", "share"); withIcon("#qrBtn", "qr"); withIcon("#preview", "eye");
  withIcon("#fab", "plus"); $("#fab svg").setAttribute("class", "i lg"); withIcon("#accBack", "back");
  withIcon("#pfCopy", "copy", "Copy link"); withIcon("#pfQr", "qr", "QR code"); withIcon("#pfPublic", "eye", "Preview public page"); withIcon("#pfCards", "image", "Make a profile card");
  function paintThemeIcon() { var tg = $("#themeToggle"); tg.textContent = ""; tg.appendChild(UI.icon(Theme.isDark() ? "sun" : "moon")); }
  paintThemeIcon(); document.addEventListener("themechange", paintThemeIcon);
  $("#themeToggle").onclick = function () { Theme.set(Theme.isDark() ? "light" : "dark"); };
  $("#openProfileCard").appendChild(UI.icon("qr")); $("#openProfileCard").appendChild(document.createTextNode("Create profile card"));
  $("#openStudio").appendChild(UI.icon("palette")); $("#openStudio").appendChild(document.createTextNode("Open Card Studio"));
  $("#avEdit").appendChild(UI.icon("camera"));
  $("#bulkAll").appendChild(UI.icon("checkall")); $("#bulkRead").appendChild(UI.icon("check")); $("#bulkDel").appendChild(UI.icon("trash")); $("#bulkX").appendChild(UI.icon("close"));
  UI.$$(".setrow .ic").forEach(function (n, i) { n.appendChild(UI.icon(["install"][i])); });

  // ---- avatar menu ----------------------------------------------------------------
  var menu = $("#pmenu"), avBtn = $("#topAv");
  function openMenu() { menu.hidden = false; avBtn.setAttribute("aria-expanded", "true"); }
  function closeMenu() { if (menu.hidden) return; menu.hidden = true; avBtn.setAttribute("aria-expanded", "false"); }
  avBtn.onclick = function (e) { e.stopPropagation(); if (menu.hidden) openMenu(); else closeMenu(); };
  document.addEventListener("click", function (e) { if (!menu.hidden && !menu.contains(e.target) && !avBtn.contains(e.target)) closeMenu(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeMenu(); });
  menu.addEventListener("click", function (e) { if (e.target.closest("a,button")) closeMenu(); });

  // ---- quick actions (bottom-nav button, desktop sidebar) ---------------------------------
  function quickActions() {
    var sh, body = el("div", {});
    function row(icon, title, fn) {
      var r = el("button", { class: "listrow", type: "button" }, [el("span", { class: "ic" }, [UI.icon(icon)]), el("span", { class: "tx" }, [el("b", { text: title })]), UI.icon("chevron")]);
      r.onclick = function () { sh.close(); setTimeout(fn, 200); };
      body.appendChild(r);
    }
    row("copy", "Copy my link", function () { $("#copy").onclick(); });
    row("share", "Share my link", function () { $("#share").onclick(); });
    row("image", "Share a profile card", function () { location.hash = "#share"; });
    row("palette", "Open Card Studio", function () { $("#openStudio").onclick(); });
    row("qr", "Show QR code", function () { $("#qrBtn").onclick(); });
    row("gift", "Invite a friend", function () { location.hash = "#rewards"; });
    if (!PWA.isStandalone()) row("install", "Install ME2U", function () { PWA.install(); });
    sh = UI.sheet({ title: "Quick actions", body: body });
  }
  $("#fab").onclick = $("#sideQuick").onclick = quickActions;
  $("#qaStudio").onclick = function () { $("#openStudio").onclick(); };

  // ---- session & profile ------------------------------------------------------
  var s;
  try { s = await sb.auth.getSession(); } catch (e) { return fatal("Network problem. Check your connection and try again."); }
  if (!s.data.session) { location.href = "/index.html"; return; }
  user = s.data.session.user; uid = user.id;
  sb.auth.onAuthStateChange(function (ev) { if (ev === "SIGNED_OUT") location.href = "/index.html"; });

  var pr;
  try { pr = await sb.from("profiles").select("*").eq("id", uid).single(); } catch (e) { pr = { error: e }; }
  if (pr.error || !pr.data) { console.error("[ME2U] profile load failed", pr.error); return fatal("We couldn't load your profile. Please try again."); }
  p = pr.data; link = location.origin + "/u/" + p.slug; avatarUrl = Backend.avatarUrlOf(p);

  // ---- views --------------------------------------------------------------------
  var VIEWS = ["home", "inbox", "msg", "share", "rewards", "notifications", "profile", "settings", "account"];
  var TITLES = { home: "Home", inbox: "Inbox", msg: "Message", share: "Share", rewards: "Rewards", notifications: "Notifications", profile: "Profile", settings: "Settings", account: "Account" };
  var NAVMAP = { msg: "inbox", notifications: "", profile: "home", account: "settings" };
  function parseHash() { var h = (location.hash || "").slice(1), i = h.indexOf("/"); return i < 0 ? { v: h, param: "" } : { v: h.slice(0, i), param: h.slice(i + 1) }; }
  function currentView() { var v = parseHash().v; return VIEWS.indexOf(v) < 0 ? "home" : v; }
  function route() {
    var r = parseHash(), v = currentView();
    show("v-" + v); closeMenu();
    var nav = Object.prototype.hasOwnProperty.call(NAVMAP, v) ? NAVMAP[v] : v;
    UI.$$(".bnav [data-v], .side [data-v]").forEach(function (a) { var on = a.dataset.v === nav; a.classList.toggle("on", on); if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
    document.title = (stats.unread ? "(" + stats.unread + ") " : "") + TITLES[v] + " | ME2U";
    if (v !== "inbox" && selecting) exitSelect();
    window.scrollTo(0, 0);
    if (v === "home") loadHome();
    if (v === "inbox" && Date.now() - lastLoad > 30000) refresh(true);
    if (v === "msg") showMsg(r.param);
    var d = App.views[v]; if (d && d.onShow) { try { d.onShow(r.param); } catch (e) { console.error("[ME2U] view failed", v, e); } }
  }
  window.addEventListener("hashchange", route);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && currentView() === "inbox" && Date.now() - lastLoad > 30000) refresh(true);
    if (!document.hidden) App.emit("visible");
  });

  // ---- avatars --------------------------------------------------------------------
  function paintAvatars() {
    UI.setAvatar($("#topAv"), p.display_name, avatarUrl); $("#topAv").classList.add("sm");
    UI.setAvatar($("#shAv"), p.display_name, avatarUrl); $("#shAv").classList.add("lg");
    UI.setAvatar($("#hmAv"), p.display_name, avatarUrl); $("#hmAv").classList.add("lg");
    UI.setAvatar($("#pvAv"), p.display_name, avatarUrl); $("#pvAv").classList.add("lg");
    UI.setAvatar($("#setAv"), p.display_name, avatarUrl); $("#setAv").classList.add("xl");
    $("#setName").textContent = p.display_name;
    $("#avRemove").hidden = !avatarUrl || !Backend.profilePicturesEnabled();
    $("#avNote").textContent = Backend.profilePicturesEnabled() ? "Visible on your dashboard and public ME2U page. It stays until you change or remove it." : "Profile pictures will be available once the server side is switched on. You can already preview and crop one.";
    $("#hello").textContent = p.display_name;
    var hr = new Date().getHours(); $("#hmSub").textContent = hr < 12 ? "Good morning" : hr < 18 ? "Good afternoon" : "Good evening";
    $("#pvName").textContent = p.display_name; $("#pvPrompt").textContent = p.prompt;
  }
  function pickAvatar() { Avatar.open({ name: p.display_name, currentUrl: avatarUrl, onSaved: function (url) { avatarUrl = url; paintAvatars(); renderShare(); App.emit("profile"); } }); }
  $("#avChange").onclick = $("#avEdit").onclick = pickAvatar;
  $("#avRemove").onclick = function () { Avatar.remove({ onRemoved: function () { avatarUrl = ""; paintAvatars(); renderShare(); App.emit("profile"); } }); };

  // ---- share / link -------------------------------------------------------------
  function shareText() { return "Send me an anonymous message on ME2U"; }
  $("#linkTxt").textContent = link;
  $("#qaPublic").href = "/profile-preview.html"; $("#pfPublic").href = "/profile-preview.html";
  function showQr() { Share.qrSheet({ url: link, name: p.display_name }); }
  $("#qrBtn").onclick = $("#pfQr").onclick = $("#menuQr").onclick = function () { closeMenu(); showQr(); };
  $("#pfCopy").onclick = function () { $("#copy").onclick(); };
  $("#copy").onclick = function () { UI.copy(link).then(function (ok) { UI.toast(ok ? "Link copied" : "Couldn't copy. Select the link and copy it.", ok ? "" : "error"); }); };
  $("#share").onclick = function () { Share.sheet({ url: link, name: p.display_name, text: shareText(), title: "Share your link" }); };
  function renderShare() {
    paintAvatars();
    $("#shName").textContent = p.display_name;
    var st = $("#shStatus"); st.className = "pill " + (p.accepting ? "on" : "off"); st.textContent = p.accepting ? "Accepting messages" : "Paused";
    var host = $("#sharePanel"); host.textContent = "";
    host.appendChild(Share.panel({ url: link, name: p.display_name, text: shareText() }));
    $("#preview").href = "/profile-preview.html";
    $("#hello").textContent = p.display_name;
  }

  // ---- stats ----------------------------------------------------------------------
  function cnt(q) { return q.then(function (r) { return r.error ? null : (r.count || 0); }, function () { return null; }); }
  async function refreshStats() {
    var wk = new Date(Date.now() - 7 * 864e5).toISOString();
    var base = function () { return sb.from("messages").select("id", { count: "exact", head: true }); };
    var r = await Promise.all([cnt(base()), cnt(base().eq("is_read", false)), cnt(base().gte("created_at", wk))]);
    if (r[0] != null) stats.total = r[0]; if (r[1] != null) stats.unread = r[1]; if (r[2] != null) stats.week = r[2];
    $("#stTotal").textContent = stats.total; $("#stNew").textContent = stats.unread; $("#stWeek").textContent = stats.week;
    $("#hmUnread").textContent = stats.unread; $("#hmTotal").textContent = stats.total; $("#hmWeek").textContent = stats.week;
    ["#badge", "#badgeSide"].forEach(function (id) { var b = $(id); b.hidden = !stats.unread; b.textContent = stats.unread > 99 ? "99+" : stats.unread; });
    $("#markAll").hidden = !stats.unread;
    document.title = (stats.unread ? "(" + stats.unread + ") " : "") + TITLES[currentView()] + " | ME2U";
    try { if (navigator.setAppBadge) { stats.unread ? navigator.setAppBadge(stats.unread) : navigator.clearAppBadge(); } } catch (e) {} // app-icon badge where the OS supports it (local only, not a push)
  }

  // ---- messages ---------------------------------------------------------------------
  function skeleton() {
    var l = $("#list"); l.textContent = "";
    for (var i = 0; i < 3; i++) l.appendChild(el("div", { class: "sk b" }));
  }
  function likePattern(q) { return "%" + q.replace(/[\\%_]/g, function (c) { return "\\" + c; }) + "%"; }
  async function fetchPage(reset) {
    if (loading && !reset) return;
    var my = ++reqId; loading = true;
    if (reset) { items = []; skeleton(); $("#more").hidden = true; }
    var qb = sb.from("messages").select("*", { count: "exact" });
    if (filter === "unread") qb = qb.eq("is_read", false); else if (filter === "read") qb = qb.eq("is_read", true);
    if (query) qb = qb.ilike("body", likePattern(query));
    var from = items.length;
    var r; try { r = await qb.order("created_at", { ascending: order === "asc" }).range(from, from + PAGE - 1); } catch (e) { r = { error: e }; }
    if (my !== reqId) return;                       // a newer request replaced this one
    loading = false; lastLoad = Date.now();
    if (r.error) { console.error("[ME2U] messages load failed", r.error); if (reset) renderError(); else UI.toast("Couldn't load more messages", "error"); return; }
    var page = r.data || [];
    await signAttachments(page);
    items = items.concat(page); total = r.count == null ? items.length : r.count;
    renderList();
  }
  // Message attachments live in a private bucket; create short-lived recipient-session URLs (1 hour).
  async function signAttachments(page) {
    for (var mi = 0; mi < page.length; mi++) {
      var aa = Backend.attachmentsOf(page[mi]);
      for (var ai = 0; ai < aa.length; ai++) {
        if (!aa[ai].url && aa[ai].path) {
          var signed = await sb.storage.from("message-attachments").createSignedUrl(aa[ai].path, 3600);
          if (!signed.error && signed.data) aa[ai].url = signed.data.signedUrl;
        }
      }
      page[mi][(CONFIG.BACKEND.fields || {}).messageAttachments || "attachments"] = aa;
    }
  }
  function refresh() { return Promise.all([refreshStats(), fetchPage(true)]); }

  function renderError() {
    var l = $("#list"); l.textContent = "";
    var b = el("button", { class: "btn", type: "button", text: "Try again" }); b.onclick = function () { fetchPage(true); };
    var ic = el("div", { class: "ico-bubble" }, [UI.icon("alert")]);
    l.appendChild(el("div", { class: "problem" }, [ic, el("h2", { text: "Couldn't load messages" }), el("p", { class: "muted", text: "Check your connection and try again." }), b]));
  }

  function renderEmpty() {
    var box = el("div", { class: "empty" });
    if (query) {
      box.appendChild(el("div", { class: "ico-bubble" }, [UI.icon("search")]));
      box.appendChild(el("h2", { text: "No matches" })); box.appendChild(el("p", { class: "muted", text: "Nothing found for “" + query + "”." }));
    } else if (filter === "all") {
      var b = el("button", { class: "btn sm", type: "button", text: "Share my link" }); b.onclick = $("#share").onclick;
      box.appendChild(el("div", { class: "slip", text: "Say what you really think. Nobody sees your name." }));
      box.appendChild(el("h2", { text: "No messages yet" }));
      box.appendChild(el("p", { class: "muted", text: "Copy your link and share it. New messages show up here." }));
      box.appendChild(b);
    } else if (filter === "unread") {
      box.appendChild(el("div", { class: "ico-bubble" }, [UI.icon("check")]));
      box.appendChild(el("h2", { text: "You're all caught up" })); box.appendChild(el("p", { class: "muted", text: "No unread messages." }));
    } else {
      box.appendChild(el("div", { class: "ico-bubble" }, [UI.icon("inbox")]));
      box.appendChild(el("h2", { text: "Nothing read yet" })); box.appendChild(el("p", { class: "muted", text: "Messages you mark as read show up here." }));
    }
    return box;
  }

  function highlight(text) { // safe highlighting: builds nodes, never innerHTML
    var frag = document.createDocumentFragment();
    if (!query) { frag.appendChild(document.createTextNode(text)); return frag; }
    var low = text.toLowerCase(), q = query.toLowerCase(), i = 0, j;
    while ((j = low.indexOf(q, i)) > -1) { frag.appendChild(document.createTextNode(text.slice(i, j))); frag.appendChild(el("mark", { text: text.slice(j, j + q.length) })); i = j + q.length; }
    frag.appendChild(document.createTextNode(text.slice(i)));
    return frag;
  }

  /* Message pictures. They are deleted by the backend after RETENTION days, so a missing picture is normal:
     show a calm placeholder instead of a broken image. */
  function attachments(m) {
    var list = Backend.attachmentsOf(m); if (!list.length) return null;
    var old = (Date.now() - new Date(m.created_at).getTime()) > RETENTION * 864e5;
    var wrap = el("div", { class: "atts" });
    list.forEach(function (a, i) {
      function gone() { wrap.replaceChild(el("div", { class: "att att-gone" }, [UI.icon("image"), el("span", { text: old ? "Picture deleted after " + RETENTION + " days" : "Picture unavailable" })]), cell); }
      var img = el("img", { alt: "Picture " + (i + 1) + " attached to this message", loading: "lazy", decoding: "async", referrerpolicy: "no-referrer" });
      var cell = el("button", { class: "att", type: "button", "aria-label": "Open picture " + (i + 1) }, [img]);
      img.onerror = gone; img.src = a.url;
      cell.onclick = function () { UI.sheet({ title: "Picture", body: el("div", { class: "lightbox" }, [el("img", { src: a.url, alt: "Picture attached to message" })]), buttons: [{ label: "Close", cls: "alt" }] }); };
      wrap.appendChild(cell);
    });
    return wrap;
  }

  function card(m) {
    var d = el("article", { class: "msg" + (m.is_read ? "" : " unread") + (selected[m.id] ? " sel" : ""), "data-id": m.id });
    var who = el("span", { class: "who2" }, [m.is_read ? UI.icon("user") : el("span", { class: "dot", title: "Unread" }), "Anonymous", m.is_read ? null : el("span", { class: "newtag", text: "NEW" })]);
    var when = el("time", { datetime: m.created_at, title: new Date(m.created_at).toLocaleString(), text: UI.ago(m.created_at) });
    d.appendChild(el("div", { class: "meta" }, [who, when]));
    var bodyEl = el("div", { class: "body" + (selecting ? "" : " tap") }, [highlight(m.body)]);
    if (!selecting) bodyEl.onclick = function () { if (String(window.getSelection && window.getSelection())) return; location.hash = "#msg/" + m.id; };
    d.appendChild(bodyEl);
    var at = attachments(m); if (at) d.appendChild(at);

    if (selecting) {
      var cb = el("button", { class: "msg-check", type: "button", role: "checkbox", "aria-checked": selected[m.id] ? "true" : "false", "aria-label": "Select message from " + UI.ago(m.created_at) }, [UI.icon("check")]);
      cb.onclick = function (e) { e.stopPropagation(); toggleSel(m); };
      d.appendChild(cb); d.onclick = function () { toggleSel(m); }; d.style.cursor = "pointer";
      return d;
    }
    var acts = el("div", { class: "acts" });
    function act(label, icon, fn, o) { var b = el("button", { class: "act " + ((o && o.cls) || ""), type: "button", disabled: o && o.dis }, [UI.icon(icon), label]); b.onclick = function () { fn(b); }; acts.appendChild(b); }
    act("Open", "open", function () { location.hash = "#msg/" + m.id; });
    if (!m.is_read) act("Mark read", "check", function (b) { markRead(m, b); }, { cls: "primary" });
    act("Card", "palette", function () { ImageCard.open({ text: m.body, name: p.display_name, prompt: p.prompt, url: link, createdAt: m.created_at }); });
    act("Copy", "copy", function () { UI.copy(m.body).then(function (ok) { UI.toast(ok ? "Message copied" : "Couldn't copy", ok ? "" : "error"); }); });
    act(reported[m.id] ? "Reported" : "Report", "flag", function () { reportMsg(m); }, { dis: !!reported[m.id] });
    act("Delete", "trash", function () { del(m); }, { cls: "bad" });
    d.appendChild(acts);
    return d;
  }

  function renderList() {
    var l = $("#list"); l.textContent = "";
    l.classList.toggle("selecting", selecting);
    $("#cnt").textContent = stats.unread ? "(" + stats.unread + " new)" : "";
    if (!items.length) l.appendChild(renderEmpty());
    items.forEach(function (m) { l.appendChild(card(m)); });
    $("#more").hidden = items.length >= total;
    var rt = $("#retention"); rt.hidden = !Backend.messageAttachmentsEnabled(); rt.textContent = "Pictures sent with messages are deleted automatically after " + RETENTION + " days.";
    syncBulk();
  }

  async function markRead(m, btn) {
    btn.disabled = true;
    var r = await sb.from("messages").update({ is_read: true }).eq("id", m.id).select("id");
    if (r.error || !r.data || !r.data.length) { btn.disabled = false; return UI.toast("Couldn't mark as read", "error"); }
    m.is_read = true;
    if (filter === "unread") items = items.filter(function (x) { return x !== m; }), total = Math.max(0, total - 1);
    await refreshStats(); renderList();
  }
  async function markAll() {
    var btn = $("#markAll"); btn.disabled = true;
    var r = await sb.from("messages").update({ is_read: true }).eq("recipient_id", uid).eq("is_read", false).select("id");
    btn.disabled = false;
    if (r.error) return UI.toast("Couldn't mark all as read", "error");
    UI.toast((r.data ? r.data.length : 0) + " marked as read");
    refresh();
  }
  async function del(m) {
    var ok = await UI.confirm({ title: "Delete this message?", text: "It will be removed for good, including any pictures. This can't be undone.", confirmLabel: "Delete", danger: true });
    if (!ok) return false;
    var r = await sb.from("messages").delete().eq("id", m.id).select("id");
    if (r.error || !r.data || !r.data.length) { UI.toast("Couldn't delete the message", "error"); return false; }
    items = items.filter(function (x) { return x.id !== m.id; }); total = Math.max(0, total - 1);
    UI.toast("Message deleted");
    await refreshStats(); renderList();
    return true;
  }

  var REASONS = ["Harassment or bullying", "Threats", "Hate speech", "Sexual content", "Spam"];
  function reportMsg(m) {
    var picked = "", chips = el("div", { class: "chips reasons", role: "group", "aria-label": "Reason" });
    REASONS.forEach(function (rs) {
      var c = el("button", { class: "chip", type: "button", "aria-pressed": "false", text: rs });
      c.onclick = function () { picked = picked === rs ? "" : rs; UI.$$(".chip", chips).forEach(function (x) { x.setAttribute("aria-pressed", x.textContent === picked); }); };
      chips.appendChild(c);
    });
    var ta = el("textarea", { maxlength: "150", placeholder: "Add details (optional)", "aria-label": "Details", "data-autofocus": "" });
    UI.sheet({
      title: "Report this message", desc: "We keep a copy of the message and your reason for review.",
      body: el("div", {}, [chips, ta]),
      buttons: [{ label: "Cancel", cls: "alt" }, { label: "Send report", keepOpen: true, onClick: async function (close, btn) {
        btn.disabled = true;
        var reason = (picked + (picked && ta.value.trim() ? ": " : "") + ta.value.trim()).slice(0, 200);
        var r = await sb.from("reports").insert({ message_id: m.id, reporter_id: uid, reason: reason, body_copy: m.body });
        if (r.error) { btn.disabled = false; return UI.toast("Couldn't send the report", "error"); }
        reported[m.id] = true; close(); UI.toast("Reported. Thanks for flagging it."); renderList(); if (currentView() === "msg" && curMsg === m.id) renderDetail(m);
      } }]
    });
  }

  // ---- bulk selection ------------------------------------------------------------
  function selIds() { return Object.keys(selected).filter(function (k) { return selected[k]; }); }
  function syncBulk() {
    var n = selIds().length;
    $("#bulkbar").hidden = !selecting;
    $("#bulkN").textContent = n + " selected";
    $("#bulkRead").disabled = !n; $("#bulkDel").disabled = !n;
    $("#selectToggle").textContent = selecting ? "Done" : "Select";
    $("#selectToggle").hidden = !items.length && !selecting;
  }
  function enterSelect() { selecting = true; selected = {}; renderList(); }
  function exitSelect() { selecting = false; selected = {}; renderList(); }
  function toggleSel(m) { selected[m.id] = !selected[m.id]; var n = $('[data-id="' + m.id + '"]'); if (n) { n.classList.toggle("sel", !!selected[m.id]); var cb = $(".msg-check", n); if (cb) cb.setAttribute("aria-checked", !!selected[m.id]); } syncBulk(); }
  $("#selectToggle").onclick = function () { selecting ? exitSelect() : enterSelect(); };
  $("#bulkX").onclick = exitSelect;
  $("#bulkAll").onclick = function () { var all = items.length && selIds().length === items.length; items.forEach(function (m) { selected[m.id] = !all; }); renderList(); };
  $("#bulkRead").onclick = async function () {
    var ids = selIds(); if (!ids.length) return;
    var r = await sb.from("messages").update({ is_read: true }).in("id", ids).select("id");
    if (r.error) return UI.toast("Couldn't mark them as read", "error");
    UI.toast((r.data ? r.data.length : 0) + " marked as read"); exitSelect(); refresh();
  };
  $("#bulkDel").onclick = async function () {
    var ids = selIds(); if (!ids.length) return;
    var ok = await UI.confirm({ title: "Delete " + ids.length + " message" + (ids.length > 1 ? "s" : "") + "?", text: "They will be removed for good, including any pictures. This can't be undone.", confirmLabel: "Delete " + ids.length, danger: true });
    if (!ok) return;
    var r = await sb.from("messages").delete().in("id", ids).select("id");
    if (r.error) return UI.toast("Couldn't delete the messages", "error");
    var gone = r.data ? r.data.length : 0;
    UI.toast(gone + " deleted" + (gone < ids.length ? " (" + (ids.length - gone) + " could not be deleted)" : ""), gone < ids.length ? "error" : "");
    exitSelect(); refresh();
  };

  // ---- search / filters / sort -----------------------------------------------------
  $("#q").oninput = function () {
    var v = this.value.trim(); $("#qClear").hidden = !this.value;
    clearTimeout(searchT); searchT = setTimeout(function () { if (v !== query) { query = v; selecting = false; selected = {}; fetchPage(true); } }, 300);
  };
  $("#qClear").onclick = function () { $("#q").value = ""; $("#qClear").hidden = true; query = ""; fetchPage(true); $("#q").focus(); };
  $("#markAll").onclick = markAll;
  $("#refresh").onclick = function () { refresh().then(function () { UI.toast("Up to date"); }); };
  $("#more").onclick = function () { fetchPage(false); };
  $("#sort").onclick = function () { order = order === "desc" ? "asc" : "desc"; this.textContent = order === "desc" ? "Newest first" : "Oldest first"; fetchPage(true); };
  UI.$$("#filters .tab").forEach(function (t) {
    t.onclick = function () {
      filter = t.dataset.f; selecting = false; selected = {};
      UI.$$("#filters .tab").forEach(function (x) { var on = x === t; x.classList.toggle("on", on); x.setAttribute("aria-selected", on); });
      fetchPage(true);
    };
  });

  // ---- settings -------------------------------------------------------------------------
  var IDEAS = ["Send me an anonymous message", "Ask me anything", "What do you really think of me?", "Tell me something honest", "Say something nice"];
  function syncCounts() { $("#dnN").textContent = $("#dn").value.length + "/40"; $("#prN").textContent = $("#pr").value.length + "/120"; }
  function dirty() { return $("#dn").value.trim() !== p.display_name || $("#pr").value.trim() !== p.prompt || $("#ac").checked !== p.accepting; }
  function syncSettings() {
    syncCounts(); $("#save").disabled = !dirty();
    $("#pvName").textContent = $("#dn").value.trim() || p.display_name; $("#pvPrompt").textContent = $("#pr").value.trim();
    $("#acHint").textContent = $("#ac").checked ? "People can send you messages." : "Your page shows a paused notice.";
  }
  function fillSettings() {
    $("#dn").value = p.display_name; $("#pr").value = p.prompt; $("#ac").checked = p.accepting;
    $("#acEmail").textContent = user.email || ""; $("#signedAs").textContent = "Signed in as " + (user.email || ""); $("#acSlug").textContent = p.slug;
    $("#acSince").textContent = p.created_at ? new Date(p.created_at).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }) : "";
    syncSettings();
  }
  IDEAS.forEach(function (t) {
    var c = el("button", { class: "chip", type: "button", text: t }); c.onclick = function () { $("#pr").value = t; syncSettings(); };
    $("#chips").appendChild(c);
  });
  ["#dn", "#pr", "#ac"].forEach(function (s) { $(s).oninput = $(s).onchange = function () { $(s).setAttribute("aria-invalid", "false"); $("#setMsg").textContent = ""; syncSettings(); }; });
  $("#setForm").onsubmit = async function (e) {
    e.preventDefault();
    var msg = $("#setMsg"), dn = $("#dn").value.trim(), pt = $("#pr").value.trim();
    msg.className = "msg-line err";
    if (!dn) { $("#dn").setAttribute("aria-invalid", "true"); msg.textContent = "Display name can't be empty."; $("#dn").focus(); return; }
    if (!pt) { $("#pr").setAttribute("aria-invalid", "true"); msg.textContent = "Prompt can't be empty."; $("#pr").focus(); return; }
    var btn = $("#save"); btn.disabled = true; btn.textContent = "Saving…";
    var r = await sb.from("profiles").update({ display_name: dn, prompt: pt, accepting: $("#ac").checked }).eq("id", uid).select().single();
    btn.textContent = "Save changes";
    if (r.error || !r.data) { msg.textContent = "Couldn't save: " + ((r.error && r.error.message) || "unknown error"); syncSettings(); return; }
    p = r.data; avatarUrl = Backend.avatarUrlOf(p) || avatarUrl; msg.textContent = ""; UI.toast("Saved"); fillSettings(); renderShare(); App.emit("profile");
  };

  // App & appearance
  $("#themeHost").appendChild(UI.themeControl());
  function syncInstallUI() {
    var inst = PWA.isStandalone();
    $("#rowInstall").hidden = inst;
    $("#installSub").textContent = PWA.canPrompt() ? "One tap to add it to your home screen" : "See how to add it to your home screen";
    $("#installCard").hidden = inst || localStorage.getItem("me2u_install_hide") === "1";
  }
  $("#rowInstall").onclick = $("#installBtn").onclick = function () { PWA.install(); };
  $("#rowPwa").onclick = function () { PWA.info(); };
  function syncPwaSub() { $("#pwaSub").textContent = navigator.onLine === false ? "Offline now. See what still works" : "Online. See what works offline"; }
  window.addEventListener("online", syncPwaSub); window.addEventListener("offline", syncPwaSub); syncPwaSub();
  $("#rowRecover").onclick = async function () {
    var ok = await UI.confirm({ title: "Send a password reset link?", text: "We will email a reset link to " + (user.email || "your account address") + ". Your current password keeps working until you choose a new one.", confirmLabel: "Send link" });
    if (!ok) return;
    var r; try { r = await sb.auth.resetPasswordForEmail(user.email, { redirectTo: location.origin + "/index.html" }); } catch (x) { r = { error: x }; }
    if (r.error) UI.toast(UI.authError(r.error), "error"); else UI.toast("Reset link sent. Check your inbox.");
  };
  $("#installHide").onclick = function () { try { localStorage.setItem("me2u_install_hide", "1"); } catch (e) {} $("#installCard").hidden = true; };
  PWA.onChange(syncInstallUI); syncInstallUI();

  // ---- home -------------------------------------------------------------------------------
  function miniCard(m) {
    var d = el("a", { class: "msg mini" + (m.is_read ? "" : " unread"), href: "#msg/" + m.id });
    d.appendChild(el("div", { class: "meta" }, [el("span", { class: "who2" }, [m.is_read ? UI.icon("user") : el("span", { class: "dot" }), "Anonymous"]), el("time", { datetime: m.created_at, text: UI.ago(m.created_at) })]));
    d.appendChild(el("div", { class: "body clamp" }, [document.createTextNode(m.body)]));
    return d;
  }
  async function loadHome() {
    var box = $("#homeLatest");
    refreshStats();
    if (window.Referrals && Backend.referralsEnabled()) {
      Referrals.quick().then(function (s) {
        $("#hmRefs").textContent = s ? s.qualified : "–";
        $("#hmRewardsSub").textContent = s ? (s.qualified + " joined" + (s.next_tier ? " · " + s.next_tier.remaining + " more for " + s.next_tier.name : " · all badges earned")) : "Invite friends";
        var bar = $("#hmRefBar"); bar.hidden = !s;
        if (s) $("#hmRefFill").style.width = Math.min(100, s.next_tier && s.next_tier.min ? (s.qualified / s.next_tier.min) * 100 : 100) + "%";
        var have = {}; ((s && s.badges) || []).forEach(function (b) { have[b.key] = true; });
        var top = ""; ((s && s.tiers) || []).slice().sort(function (x, y) { return x.min - y.min; }).forEach(function (t) { if (have[t.key]) top = t.name; });
        var hb = $("#hmBadge"); hb.hidden = !top; hb.textContent = top;
      });
    } else { $("#hmRefs").textContent = "–"; $("#hmRewardsSub").textContent = Backend.referralsEnabled() ? "Invite friends" : "Coming soon"; }
    var r; try { r = await sb.from("messages").select("*").order("created_at", { ascending: false }).limit(3); } catch (e) { r = { error: e }; }
    if (currentView() !== "home") return;
    box.textContent = "";
    if (r.error) { box.appendChild(el("p", { class: "muted center-text", text: "Couldn’t load your latest messages." })); return; }
    var rows = r.data || [];
    if (!rows.length) {
      var b = el("button", { class: "btn sm", type: "button", text: "Share my link" }); b.onclick = $("#share").onclick;
      box.appendChild(el("div", { class: "empty" }, [el("div", { class: "slip", text: "Say what you really think. Nobody sees your name." }), el("h2", { text: "No messages yet" }), el("p", { class: "muted", text: "Share your link. New messages show up here." }), b]));
      return;
    }
    await signAttachments(rows);
    rows.forEach(function (m) { box.appendChild(miniCard(m)); });
  }

  // ---- message detail -----------------------------------------------------------------------
  var curMsg = "";
  async function showMsg(id) {
    var box = $("#msgDetail"); curMsg = id; box.textContent = "";
    box.appendChild(el("div", { class: "sk b" }));
    function missing(text) {
      box.textContent = "";
      var b = el("a", { class: "btn alt sm", href: "#inbox", text: "Back to inbox" });
      box.appendChild(el("div", { class: "empty" }, [el("div", { class: "ico-bubble" }, [UI.icon("inbox")]), el("h2", { text: text || "Message not found" }), el("p", { class: "muted", text: "It may have been deleted." }), b]));
    }
    if (!/^[0-9a-f-]{36}$/i.test(id || "")) return missing();
    var m = items.filter(function (x) { return x.id === id; })[0];
    if (!m) {
      var r; try { r = await sb.from("messages").select("*").eq("id", id).maybeSingle(); } catch (e) { r = { error: e }; }
      if (curMsg !== id) return;
      if (r.error) return missing("Couldn’t load this message");
      m = r.data; if (!m) return missing();
      await signAttachments([m]);
    }
    if (curMsg !== id || currentView() !== "msg") return;
    renderDetail(m);
    if (!m.is_read) {
      var u = await sb.from("messages").update({ is_read: true }).eq("id", m.id).select("id");
      if (!u.error && u.data && u.data.length) { m.is_read = true; items.forEach(function (x) { if (x.id === m.id) x.is_read = true; }); refreshStats(); }
    }
  }
  function renderDetail(m) {
    var box = $("#msgDetail"); box.textContent = "";
    var card2 = el("div", { class: "card detail" });
    card2.appendChild(el("div", { class: "slip big", text: m.body }));
    card2.appendChild(el("p", { class: "muted tiny mt12" }, [UI.icon("user"), " Anonymous · ", el("time", { datetime: m.created_at, text: new Date(m.created_at).toLocaleString() })]));
    var at = attachments(m); if (at) card2.appendChild(at);
    var acts = el("div", { class: "row wrapx mt12" });
    function b(label, icon, cls, fn) { var x = el("button", { class: "btn sm " + cls, type: "button" }, [UI.icon(icon), label]); x.onclick = fn; acts.appendChild(x); return x; }
    b("Make card", "palette", "", function () { ImageCard.open({ text: m.body, name: p.display_name, prompt: p.prompt, url: link, createdAt: m.created_at }); });
    b("Copy", "copy", "alt", function () { UI.copy(m.body).then(function (ok) { UI.toast(ok ? "Message copied" : "Couldn't copy", ok ? "" : "error"); }); });
    var rp = b(reported[m.id] ? "Reported" : "Report", "flag", "alt", function () { reportMsg(m); }); rp.disabled = !!reported[m.id];
    b("Delete", "trash", "alt bad-text", function () { del(m).then(function (ok) { if (ok) location.hash = "#inbox"; }); });
    card2.appendChild(acts);
    box.appendChild(card2);
    if (Backend.messageAttachmentsEnabled() && Backend.attachmentsOf(m).length) box.appendChild(el("p", { class: "note", text: "Pictures are deleted automatically after " + RETENTION + " days. The message text stays." }));
  }

  // ---- notes for modules ------------------------------------------------------------------------
  $("#openProfileCard").onclick = function () { ProfileCard.open({ name: p.display_name, prompt: p.prompt, url: link, avatarUrl: avatarUrl }); };
  $("#openStudio").onclick = function () {
    var txt = $("#studioText").value.trim() || p.prompt;
    ImageCard.open({ text: txt, name: p.display_name, prompt: p.prompt, url: link, createdAt: new Date().toISOString() });
  };

  // ---- go ---------------------------------------------------------------------------------
  App.init({
    sb: sb, uid: uid, user: user,
    profile: function () { return p; }, link: function () { return link; }, avatar: function () { return avatarUrl; },
    setProfile: function (np) { p = np; fillSettings(); renderShare(); App.emit("profile"); },
    refreshStats: refreshStats, stats: function () { return stats; }
  });
  fillSettings(); renderShare();
  route();
  if (["home", "inbox"].indexOf(currentView()) < 0) await refreshStats();
})();
