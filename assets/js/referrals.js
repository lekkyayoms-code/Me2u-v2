/* Rewards: referral link, progress, badges, history, leaderboard, monthly competition and unlockable looks.
 * Every number comes from SECURITY DEFINER database functions (get_my_referral_summary, get_my_referrals,
 * get_leaderboard, set_my_appearance). There are no points and no credits: only badges, profile looks and a
 * monthly competition whose prize text is configured on the server. Eligibility is enforced by the database. */
(function () {
  var el = UI.el, $ = UI.$, ctx = null, sum = null, tab = "overview", lbScope = "month";
  var BADGE_ICON = { supporter: "star", ambassador: "medal", legend: "trophy", champion: "trophy" };

  function refLink(code) { return location.origin + "/join/" + code; }
  function fetchSummary() {
    return ctx.sb.rpc("get_my_referral_summary").then(function (r) { if (r.error) { console.error("[ME2U] referral summary", r.error); return null; } sum = r.data; return sum; }, function () { return null; });
  }
  var quickAt = 0;
  function quick() { // light call used by Home; cached for 30 s
    if (!ctx || !Backend.referralsEnabled()) return Promise.resolve(null);
    if (sum && Date.now() - quickAt < 30000) return Promise.resolve(sum);
    quickAt = Date.now(); return fetchSummary();
  }
  function unlocked() {
    return (sum ? Promise.resolve(sum) : fetchSummary()).then(function (s) { return s ? (s.catalog || []).filter(function (c) { return c.unlocked && c.kind === "card_design"; }).map(function (c) { return c.key; }) : []; });
  }

  function skeleton(root) { root.textContent = ""; root.appendChild(el("div", { class: "sk w60" })); root.appendChild(el("div", { class: "sk b" })); root.appendChild(el("div", { class: "sk b" })); }
  function offState(root) {
    root.textContent = "";
    root.appendChild(el("h2", { text: "Rewards" }));
    root.appendChild(el("div", { class: "empty" }, [el("div", { class: "ico-bubble" }, [UI.icon("gift")]), el("h2", { text: "Coming soon" }), el("p", { class: "muted", text: "Invite friends to earn badges and unlock profile looks. This will switch on soon." })]));
  }

  function bar(value, max) { var pct = max ? Math.max(0, Math.min(100, value / max * 100)) : 0; return el("div", { class: "bar", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": String(max), "aria-valuenow": String(Math.min(value, max)) }, [el("i", { style: "width:" + pct + "%" })]); }

  /* ---------- overview ---------- */
  function overview(pane) {
    var link = refLink(sum.code);
    var card = el("div", { class: "card ref-card glass" });
    card.appendChild(el("h3", { text: "Invite friends" }));
    card.appendChild(el("p", { class: "muted", text: "When a friend joins with your link and their account qualifies, it counts. Only real, confirmed accounts count." }));
    card.appendChild(el("div", { class: "link" }, [el("span", { class: "grow", text: link })]));
    var row = el("div", { class: "row wrapx" });
    var cp = el("button", { class: "btn sm", type: "button" }, [UI.icon("copy"), "Copy"]); cp.onclick = function () { UI.copy(link).then(function (ok) { UI.toast(ok ? "Referral link copied" : "Couldn’t copy", ok ? "" : "error"); }); };
    var sh = el("button", { class: "btn alt sm", type: "button" }, [UI.icon("share"), "Share"]); sh.onclick = function () { Share.sheet({ url: link, name: ctx.profile().display_name, text: "Join me on ME2U and get your own anonymous message link", title: "Invite friends" }); };
    row.appendChild(cp); row.appendChild(sh); card.appendChild(row);
    card.appendChild(el("p", { class: "muted tiny mt8", text: "Your code: " + sum.code }));
    pane.appendChild(card);

    var stats = el("div", { class: "stats" }, [
      el("div", { class: "stat hot" }, [el("b", { text: String(sum.qualified) }), el("span", { text: "Successful" })]),
      el("div", { class: "stat" }, [el("b", { text: String(sum.pending) }), el("span", { text: "Pending" })]),
      el("div", { class: "stat" }, [el("b", { text: String(sum.month) }), el("span", { text: "This month" })])
    ]);
    pane.appendChild(stats);
    pane.appendChild(el("p", { class: "muted tiny center-text", text: "Pending referrals count once the new account is confirmed and has been around for a day." }));

    var prog = el("div", { class: "card" });
    prog.appendChild(el("h3", { text: "Badges" }));
    if (sum.next_tier) {
      prog.appendChild(el("p", { class: "muted", text: sum.next_tier.remaining + " more successful referral" + (sum.next_tier.remaining === 1 ? "" : "s") + " to earn " + sum.next_tier.name + "." }));
      prog.appendChild(bar(sum.qualified, sum.next_tier.min));
    } else prog.appendChild(el("p", { class: "muted", text: "You’ve earned every badge. Thank you for spreading the word." }));
    var earned = {}; (sum.badges || []).forEach(function (b) { earned[b.key] = true; });
    var wrap = el("div", { class: "badges" });
    (sum.tiers || []).forEach(function (t) {
      var on = !!earned[t.key];
      wrap.appendChild(el("div", { class: "bdg" + (on ? " on" : ""), "aria-label": t.name + (on ? ", earned" : ", locked: " + t.min + " referrals") }, [el("span", { class: "bic" }, [UI.icon(on ? (BADGE_ICON[t.key] || "star") : "lock")]), el("b", { text: t.name }), el("span", { text: on ? "Earned" : t.min + " referrals" })]));
    });
    prog.appendChild(wrap);
    pane.appendChild(prog);

    var cmp = el("div", { class: "card" });
    cmp.appendChild(el("h3", {}, [UI.icon("trophy"), " Monthly competition"]));
    var c = sum.competition;
    if (c) {
      cmp.appendChild(el("p", { class: "strong-p", text: c.title }));
      if (c.description) cmp.appendChild(el("p", { class: "muted", text: c.description }));
      cmp.appendChild(el("div", { class: "kv" }, [el("span", { text: "Prize" }), el("span", { text: c.prize || "To be announced" })]));
      cmp.appendChild(el("div", { class: "kv" }, [el("span", { text: "Ends" }), el("span", { text: new Date(c.ends_at).toLocaleDateString(undefined, { day: "numeric", month: "long" }) })]));
    } else cmp.appendChild(el("p", { class: "muted", text: "No competition is running right now. The leaderboard still tracks this month’s referrals." }));
    cmp.appendChild(el("div", { class: "kv" }, [el("span", { text: "Your rank this month" }), el("span", { text: sum.rank_month ? "#" + sum.rank_month : (sum.show_on_leaderboard ? "Not ranked yet" : "Hidden") })]));
    var go = el("button", { class: "btn alt sm mt8", type: "button", text: "View leaderboard" }); go.onclick = function () { setTab("board"); };
    cmp.appendChild(go);
    pane.appendChild(cmp);
  }

  /* ---------- leaderboard ---------- */
  async function board(pane) {
    var seg = el("div", { class: "tabs soft", role: "tablist", "aria-label": "Leaderboard period" });
    [["month", "This month"], ["all", "All time"]].forEach(function (x) {
      var b = el("button", { class: "tab" + (lbScope === x[0] ? " on" : ""), role: "tab", "aria-selected": lbScope === x[0] ? "true" : "false", type: "button", text: x[1] });
      b.onclick = function () { lbScope = x[0]; setTab("board"); }; seg.appendChild(b);
    });
    pane.appendChild(seg);
    var list = el("div", { class: "card lb-card", "aria-live": "polite" }, [el("div", { class: "sk b" })]);
    pane.appendChild(list);
    var r = await ctx.sb.rpc("get_leaderboard", { p_scope: lbScope, p_limit: 20 });
    list.textContent = "";
    if (r.error) { list.appendChild(el("p", { class: "muted center-text", text: "Couldn’t load the leaderboard." })); return; }
    var rows = r.data || [];
    if (!rows.length) { list.appendChild(el("div", { class: "empty" }, [el("div", { class: "ico-bubble" }, [UI.icon("trophy")]), el("h2", { text: "No one yet" }), el("p", { class: "muted", text: "Be the first to get a friend to join." })])); return; }
    rows.forEach(function (x) {
      var av = el("div", { class: "av sm" }); UI.setAvatar(av, x.display_name, x.avatar_url || ""); av.classList.add("sm");
      var rank = Number(x.rank);
      list.appendChild(el("div", { class: "lb" + (x.is_me ? " me" : "") }, [
        el("span", { class: "n" + (rank <= 3 ? " top" : ""), text: String(rank) }), av,
        el("span", { class: "who3" }, [el("b", { text: x.display_name + (x.is_me ? " (you)" : "") }), x.badge_name ? el("span", { class: "muted", text: x.badge_name }) : null]),
        el("b", { class: "cnt2", text: String(x.referrals) })
      ]));
    });
    var vis = el("label", { class: "switch mt12" }, []);
    var inp = el("input", { type: "checkbox" }); inp.checked = sum.show_on_leaderboard !== false;
    inp.onchange = async function () {
      inp.disabled = true;
      var u = await ctx.sb.from("profiles").update({ show_on_leaderboard: inp.checked }).eq("id", ctx.uid).select("id");
      inp.disabled = false;
      if (u.error || !u.data || !u.data.length) { inp.checked = !inp.checked; return UI.toast("Couldn’t save that", "error"); }
      sum.show_on_leaderboard = inp.checked; UI.toast(inp.checked ? "You appear on the leaderboard" : "You’re hidden from the leaderboard"); setTab("board");
    };
    vis.appendChild(el("span", {}, [el("strong", { text: "Show me on the leaderboard" }), el("br"), el("span", { class: "muted", text: "Your display name and picture are shown to other members." })]));
    vis.appendChild(inp); vis.appendChild(el("span", { class: "track", "aria-hidden": "true" }));
    pane.appendChild(el("div", { class: "card" }, [vis]));
  }

  /* ---------- history ---------- */
  async function history(pane) {
    var card = el("div", { class: "card" }, [el("h3", { text: "Referral history" }), el("div", { class: "sk b" })]);
    pane.appendChild(card);
    var r = await ctx.sb.rpc("get_my_referrals", { p_limit: 50, p_offset: 0 });
    card.textContent = ""; card.appendChild(el("h3", { text: "Referral history" }));
    if (r.error) { card.appendChild(el("p", { class: "muted", text: "Couldn’t load your referrals." })); return; }
    var rows = r.data || [];
    if (!rows.length) { card.appendChild(el("p", { class: "muted", text: "No referrals yet. Share your link to get started." })); return; }
    var LABEL = { pending: "Pending", qualified: "Counted", rejected: "Not counted" };
    rows.forEach(function (x) {
      card.appendChild(el("div", { class: "kv" }, [
        el("span", {}, [el("b", { text: x.display_name }), el("br"), el("span", { class: "muted tiny", text: "Joined " + new Date(x.joined_at).toLocaleDateString() })]),
        el("span", { class: "pill " + (x.status === "qualified" ? "on" : x.status === "rejected" ? "off" : ""), text: LABEL[x.status] || x.status })
      ]));
    });
  }

  /* ---------- looks (themes, borders, decorations, effects) ---------- */
  var KIND_LABEL = { theme: "Theme", border: "Border", decoration: "Decoration", effect: "Effect" };
  function looks(pane) {
    var sel = Object.assign({}, sum.appearance);
    var prev = el("div", { class: "card pub-card look-preview" }, []);
    function paintPreview() {
      var p = ctx.profile();
      prev.className = "card pub-card look-preview " + ["theme", "border", "decoration", "effect"].map(function (k) { return "lk-" + String(sel[k]).replace(":", "-"); }).join(" ");
      prev.textContent = "";
      var av = el("div", {}); UI.setAvatar(av, p.display_name, ctx.avatar()); av.classList.add("xl"); prev.appendChild(av);
      prev.appendChild(el("h2", { text: p.display_name }));
      prev.appendChild(el("span", { class: "prompt-bubble", text: p.prompt }));
      var top = (sum.badges || []).map(function (b) { return b.key; });
      var best = (sum.tiers || []).filter(function (t) { return top.indexOf(t.key) > -1; }).pop();
      if (best) prev.appendChild(el("span", { class: "badge-pill" }, [UI.icon(BADGE_ICON[best.key] || "star"), best.name]));
    }
    pane.appendChild(el("p", { class: "muted", text: "Choose how your public page looks. Locked options unlock with successful referrals." }));
    pane.appendChild(prev);
    var save = el("button", { class: "btn", type: "button", text: "Save look", disabled: true });
    var kinds = ["theme", "border", "decoration", "effect"];
    kinds.forEach(function (k) {
      var g = el("div", { class: "card" }, [el("h3", { text: KIND_LABEL[k] })]);
      var chips = el("div", { class: "chips", role: "radiogroup", "aria-label": KIND_LABEL[k] });
      (sum.catalog || []).filter(function (c) { return c.kind === k; }).forEach(function (c) {
        var b = el("button", { class: "chip" + (c.unlocked ? "" : " locked"), type: "button", role: "radio", "aria-checked": sel[k] === c.key ? "true" : "false", "aria-pressed": sel[k] === c.key ? "true" : "false" }, [c.unlocked ? null : UI.icon("lock"), c.name + (c.unlocked ? "" : " · " + c.min)]);
        if (!c.unlocked) b.setAttribute("aria-label", c.name + ", locked: unlocks at " + c.min + " referrals");
        b.onclick = function () {
          if (!c.unlocked) return UI.toast(c.name + " unlocks at " + c.min + " successful referrals.", "error");
          sel[k] = c.key; save.disabled = false;
          UI.$$(".chip", chips).forEach(function (x) { var on = x === b; x.setAttribute("aria-checked", on); x.setAttribute("aria-pressed", on); });
          paintPreview();
        };
        chips.appendChild(b);
      });
      g.appendChild(chips); pane.appendChild(g);
    });
    save.onclick = function () {
      UI.busy(save, "Saving…", async function () {
        var r = await ctx.sb.rpc("set_my_appearance", { p_theme: sel.theme, p_border: sel.border, p_decoration: sel.decoration, p_effect: sel.effect });
        if (r.error) { UI.toast(/not unlocked/i.test(r.error.message || "") ? "That option isn’t unlocked yet." : "Couldn’t save your look", "error"); return; }
        sum.appearance = Object.assign({}, sel); save.disabled = true; UI.toast("Look saved. Your public page is updated.");
      });
    };
    pane.appendChild(save);
    paintPreview();
  }

  /* ---------- shell ---------- */
  var TABS = [["overview", "Overview"], ["board", "Leaderboard"], ["history", "History"], ["looks", "Looks"]];
  var paneHost = null;
  function setTab(t) {
    tab = t; var root = $("#rewardsRoot");
    UI.$$(".rw-tabs .tab", root).forEach(function (b) { var on = b.dataset.t === t; b.classList.toggle("on", on); b.setAttribute("aria-selected", on); });
    paneHost.textContent = "";
    var fn = { overview: overview, board: board, history: history, looks: looks }[t];
    fn(paneHost);
  }
  async function show(param) {
    var root = $("#rewardsRoot");
    if (!Backend.referralsEnabled()) return offState(root);
    skeleton(root);
    var s = await fetchSummary(); quickAt = Date.now();
    if (!s) {
      root.textContent = ""; root.appendChild(el("h2", { text: "Rewards" }));
      var b = el("button", { class: "btn", type: "button", text: "Try again" }); b.onclick = function () { show(param); };
      root.appendChild(el("div", { class: "problem" }, [el("div", { class: "ico-bubble" }, [UI.icon("alert")]), el("h2", { text: "Couldn’t load rewards" }), el("p", { class: "muted", text: "Check your connection and try again." }), b])); return;
    }
    root.textContent = "";
    root.appendChild(el("h2", { text: "Rewards" }));
    root.appendChild(el("p", { class: "muted", text: "Invite friends. Earn badges and unlock looks for your profile." }));
    var tabs = el("div", { class: "tabs scroll rw-tabs", role: "tablist", "aria-label": "Rewards sections" });
    TABS.forEach(function (x) { var b = el("button", { class: "tab", role: "tab", type: "button", "data-t": x[0], text: x[1] }); b.onclick = function () { setTab(x[0]); }; tabs.appendChild(b); });
    root.appendChild(tabs);
    paneHost = el("div", { class: "rw-pane" }); root.appendChild(paneHost);
    setTab(param === "looks" ? "looks" : param === "leaderboard" ? "board" : tab);
  }

  window.Referrals = { quick: quick, unlocked: unlocked, _refLink: refLink };
  App.view("rewards", { onShow: function (param) { if (ctx) show(param); } });
  App.ready(function (c) { ctx = c; });
})();
