/* TEST-ONLY mock of @supabase/supabase-js. Used by browser-test.py. Not shipped to production pages. */
(function () {
  var S = window.__MOCK = window.__MOCK || {};
  S.calls = []; var __l=sessionStorage.getItem("mock_logged"); S.session = __l==="0" ? null : { access_token: "t", user: { id: "11111111-1111-1111-1111-111111111111", email: "me@example.com" } };
  var uid = "11111111-1111-1111-1111-111111111111";
  S.db = {
    profiles: [{ id: uid, slug: "abc12345", display_name: "Amara", prompt: "Ask me anything", accepting: true, created_at: "2026-01-01T00:00:00Z", avatar_url: null, referral_code: "AMARA7Q4", show_on_leaderboard: true }],
    messages: [
      { id: "aaaaaaaa-0000-0000-0000-000000000001", recipient_id: uid, body: "Your presentation was the best.", is_read: false, created_at: new Date(Date.now() - 120000).toISOString(), attachments: [] },
      { id: "aaaaaaaa-0000-0000-0000-000000000002", recipient_id: uid, body: "Thanks for the library fan!", is_read: true, created_at: new Date(Date.now() - 86400000 * 2).toISOString(), attachments: [] },
      { id: "aaaaaaaa-0000-0000-0000-000000000003", recipient_id: uid, body: "Chemistry trick please", is_read: false, created_at: new Date(Date.now() - 3600000).toISOString(), attachments: [] }],
    notifications: [{ id: "n1", kind: "referral", title: "New referral", body: "A friend joined.", url: "/dashboard.html#rewards", is_read: false, created_at: new Date().toISOString() }],
    notification_preferences: [], reports: []
  };
  function Q(table) {
    var q = { table: table, f: [], op: "select", payload: null, count: false, head: false, lim: null, ord: null, single: false, maybe: false };
    var api = {
      select: function (c, o) { if (q.op === "select" || true) { q.sel = c; } if (o && o.count) q.count = true; if (o && o.head) q.head = true; return api; },
      eq: function (c, v) { q.f.push(function (r) { return r[c] === v; }); return api; },
      in: function (c, v) { q.f.push(function (r) { return v.indexOf(r[c]) > -1; }); return api; },
      gte: function (c, v) { q.f.push(function (r) { return r[c] >= v; }); return api; },
      ilike: function (c, v) { var s = v.replace(/%/g, "").replace(/\\/g, "").toLowerCase(); q.f.push(function (r) { return String(r[c]).toLowerCase().indexOf(s) > -1; }); return api; },
      order: function (c, o) { q.ord = [c, o && o.ascending]; return api; },
      range: function (a, b) { q.rng = [a, b]; return api; }, limit: function (n) { q.lim = n; return api; },
      update: function (v) { q.op = "update"; q.payload = v; return api; }, delete: function () { q.op = "delete"; return api; },
      insert: function (v) { q.op = "insert"; q.payload = v; return api; },
      single: function () { q.single = true; return api; }, maybeSingle: function () { q.maybe = true; return api; },
      then: function (res, rej) { return Promise.resolve(run()).then(res, rej); }
    };
    function run() {
      S.calls.push({ table: table, op: q.op, payload: q.payload });
      var rows = (S.db[table] || []);
      if (q.op === "insert") { var n = Object.assign({ id: "new" + Math.random() }, q.payload); rows.push(n); S.db[table] = rows; return { data: [n], error: null }; }
      var m = rows.filter(function (r) { return q.f.every(function (f) { return f(r); }); });
      if (q.op === "update") { m.forEach(function (r) { Object.assign(r, q.payload); }); return q.single ? { data: m[0], error: null } : { data: m, error: null }; }
      if (q.op === "delete") { S.db[table] = rows.filter(function (r) { return m.indexOf(r) < 0; }); return { data: m, error: null }; }
      var total = m.length;
      if (q.ord) { m = m.slice().sort(function (a, b) { return (a[q.ord[0]] > b[q.ord[0]] ? 1 : -1) * (q.ord[1] ? 1 : -1); }); }
      if (q.rng) m = m.slice(q.rng[0], q.rng[1] + 1); if (q.lim) m = m.slice(0, q.lim);
      if (q.head) return { data: null, count: total, error: null };
      if (q.single) return m[0] ? { data: m[0], error: null } : { data: null, error: { message: "no rows" } };
      if (q.maybe) return { data: m[0] || null, error: null };
      return { data: m, count: q.count ? total : null, error: null };
    }
    return api;
  }
  S.rpcs = S.rpcs || {};
  window.supabase = { createClient: function () {
    return {
      auth: {
        getSession: function () { return Promise.resolve({ data: { session: S.session } }); },
        onAuthStateChange: function () { return { data: { subscription: {} } }; },
        signOut: function () { sessionStorage.setItem("mock_logged","0"); S.session = null; return Promise.resolve({}); },
        signUp: function (a) { S.calls.push({ signUp: a }); return Promise.resolve({ data: { session: null, user: { identities: [{}] } }, error: null }); },
        signInWithPassword: function (a) { S.calls.push({ signIn: a }); sessionStorage.setItem("mock_logged","1"); S.session = { access_token: "t", user: { id: uid, email: a.email } }; return Promise.resolve({ data: { session: S.session }, error: null }); },
        resetPasswordForEmail: function (e) { S.calls.push({ reset: e }); return Promise.resolve({ error: null }); },
        updateUser: function () { return Promise.resolve({ error: null }); }
      },
      from: Q,
      rpc: function (name, args) { S.calls.push({ rpc: name, args: args }); var f = S.rpcs[name]; return Promise.resolve(f ? f(args) : { data: null, error: { message: "unknown rpc" } }); },
      storage: { from: function () { return { createSignedUrl: function (p) { return Promise.resolve({ data: { signedUrl: "https://x.supabase.co/signed/" + p }, error: null }); } }; } }
    };
  } };
})();
