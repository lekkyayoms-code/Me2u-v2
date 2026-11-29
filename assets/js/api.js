/* Backend adapter: the ONLY place the frontend talks to server features that the backend developer
 * still has to build (message attachments, profile pictures). Everything else keeps using the
 * existing Supabase client exactly as before.
 *
 * Rules this file follows:
 *  - Nothing is reported as uploaded/saved unless the server answered with a 2xx.
 *  - If a feature switch in config.js (CONFIG.BACKEND.*.enabled) is off, calls fail fast with
 *    {code:"disabled"} so the UI can say so honestly. No fake success, ever.
 *  - Endpoint URLs / field names come from config.js. No endpoints or tables are invented here.
 */
(function () {
  var CFG = function () { return window.CONFIG || {}; };
  var B = function () { return CFG().BACKEND || {}; };

  function baseHeaders() {
    var k = CFG().SUPABASE_ANON_KEY, h = { apikey: k };
    if (/^eyJ/.test(k)) h.Authorization = "Bearer " + k;   // legacy JWT anon keys go in both headers; sb_publishable_ keys only as apikey
    return h;
  }

  /* XHR so we can report real upload progress (fetch cannot). */
  function post(url, body, headers, onProgress) {
    return new Promise(function (resolve) {
      var x = new XMLHttpRequest();
      x.open("POST", url);
      Object.keys(headers || {}).forEach(function (k) { x.setRequestHeader(k, headers[k]); });
      if (onProgress && x.upload) x.upload.onprogress = function (e) { if (e.lengthComputable) onProgress(e.loaded / e.total); };
      x.onload = function () { var j = {}; try { j = JSON.parse(x.responseText || "{}"); } catch (e) {} resolve({ ok: x.status >= 200 && x.status < 300, status: x.status, json: j }); };
      x.onerror = x.ontimeout = function () { resolve({ ok: false, status: 0, json: {}, network: true }); };
      x.timeout = 60000;
      x.send(body);
    });
  }

  var Backend = window.Backend = {
    messageAttachmentsEnabled: function () { return !!(B().messageAttachments && B().messageAttachments.enabled); },
    profilePicturesEnabled: function () { return !!(B().profilePictures && B().profilePictures.enabled && B().profilePictures.uploadUrl); },
    notificationsEnabled: function () { var n = B().notifications; return !!(n && n.enabled && n.subscribeUrl && n.vapidPublicKey); },
    referralsEnabled: function () { return !!(B().referrals && B().referrals.enabled); },

    /* Field readers (names are configurable in config.js). */
    avatarUrlOf: function (row) { var f = (B().fields || {}).profileAvatarUrl || "avatar_url"; return row && typeof row[f] === "string" ? row[f] : ""; },
    attachmentsOf: function (msg) {
      var f = (B().fields || {}).messageAttachments || "attachments", a = msg && msg[f];
      if (!Array.isArray(a)) return [];
      return a.map(function (x) { return typeof x === "string" ? { url: x } : x; }).filter(function (x) { return x && (typeof x.url === "string" || typeof x.path === "string"); }).slice(0, 2);
    },

    /* Anonymous send. files = [Blob/File]. Text-only messages use the existing JSON contract (minus Turnstile).
       Returns {ok, status, error}. Upload progress 0..1 is reported only for multipart sends. */
    sendMessage: async function (o) {
      var url = (B().messageAttachments && B().messageAttachments.sendUrl) || (CFG().SUPABASE_URL + "/functions/v1/send-message");
      var files = o.files || [];
      if (files.length && !Backend.messageAttachmentsEnabled()) return { ok: false, status: 0, code: "disabled", error: "Sending pictures isn’t switched on yet. Remove the pictures to send your text." };
      var r;
      if (files.length) {
        var fd = new FormData();
        fd.append("slug", o.slug); fd.append("body", o.body);
        files.forEach(function (f, i) { fd.append("attachments[]", f, f.name || ("picture-" + (i + 1))); });
        r = await post(url, fd, baseHeaders(), o.onProgress);              // browser sets multipart boundary
      } else {
        var h = baseHeaders(); h["Content-Type"] = "application/json";
        r = await post(url, JSON.stringify({ slug: o.slug, body: o.body }), h);
      }
      if (r.ok) return { ok: true, status: r.status };
      return { ok: false, status: r.status, network: r.network, error: r.json && r.json.error };
    },

    /* Profile picture upload for the signed-in owner. blob = cropped image. */
    uploadProfilePicture: async function (blob, onProgress) {
      if (!blob || blob.size > 500000) return { ok: false, error: "Profile pictures must not exceed 500 KB." };
      if (!Backend.profilePicturesEnabled()) return { ok: false, code: "disabled", error: "Profile pictures aren’t switched on yet." };
      var s = await sb.auth.getSession(), t = s.data && s.data.session && s.data.session.access_token;
      if (!t) return { ok: false, error: "Please log in again." };
      var fd = new FormData(); fd.append("file", blob, "profile.jpg");
      var h = { apikey: CFG().SUPABASE_ANON_KEY, Authorization: "Bearer " + t };
      var r = await post(B().profilePictures.uploadUrl, fd, h, onProgress);
      if (!r.ok) return { ok: false, status: r.status, error: (r.json && r.json.error) || (r.network ? "Network error." : "Upload failed.") };
      if (!r.json || typeof r.json.url !== "string") return { ok: false, error: "The server didn’t confirm the upload." };  // never assume success
      return { ok: true, url: r.json.url };
    },
    /* Web Push registration. action: "subscribe" | "unsubscribe" | "test". Success only on a real 2xx from the server. */
    pushRequest: async function (action, data) {
      var n = B().notifications || {};
      if (!Backend.notificationsEnabled()) return { ok: false, code: "disabled", error: "Notifications aren’t switched on yet." };
      var s = await sb.auth.getSession(), t = s.data && s.data.session && s.data.session.access_token;
      if (!t) return { ok: false, error: "Please log in again." };
      var body = Object.assign({ action: action }, data || {});
      var h = { apikey: CFG().SUPABASE_ANON_KEY, Authorization: "Bearer " + t, "Content-Type": "application/json" };
      var r = await post(n.subscribeUrl, JSON.stringify(body), h);
      return r.ok ? { ok: true, json: r.json } : { ok: false, status: r.status, error: (r.json && r.json.error) || (r.network ? "Network error. Check your connection." : "Something went wrong.") };
    },
    removeProfilePicture: async function () {
      var c = B().profilePictures || {};
      if (!Backend.profilePicturesEnabled() || !c.removeUrl) return { ok: false, code: "disabled", error: "Profile pictures aren’t switched on yet." };
      var s = await sb.auth.getSession(), t = s.data && s.data.session && s.data.session.access_token;
      if (!t) return { ok: false, error: "Please log in again." };
      var r = await post(c.removeUrl, null, { apikey: CFG().SUPABASE_ANON_KEY, Authorization: "Bearer " + t });
      return r.ok ? { ok: true } : { ok: false, error: (r.json && r.json.error) || "Couldn’t remove the picture." };
    }
  };
})();
