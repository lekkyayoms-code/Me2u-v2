/* ME2U service worker (V2).
 * CACHING (safe by design): only static, public, same-origin GET files are cached (CSS, JS, icons, offline page).
 * NEVER cached or touched: Supabase / any cross-origin request, non-GET requests (sending, auth, uploads),
 * requests carrying Authorization, and HTML pages (so inbox/dashboard content is never stored).
 * Navigations go to the network; offline users see /offline.html.
 * Static code files are network-first (so a new deploy is never mixed with old files); icons are cache-first.
 * PUSH: shows a notification for every push (never message text), opens the right dashboard view on click.
 * Bump VERSION on every release: old caches are deleted on activate. */
var VERSION = "me2u-v3.1.1";
var STATIC_CACHE = VERSION + "-static";
var PRECACHE = [
  "/offline.html", "/favicon.svg", "/manifest.webmanifest",
  "/assets/css/style.css",
  "/assets/js/config.js", "/assets/js/theme.js", "/assets/js/ui.js", "/assets/js/pwa.js",
  "/assets/icons/icon-192.png", "/assets/icons/icon-512.png", "/assets/icons/badge-96.png"
];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(STATIC_CACHE).then(function (c) { return c.addAll(PRECACHE); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf("me2u-") === 0 && k !== STATIC_CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("message", function (e) { if (e.data === "skipWaiting") self.skipWaiting(); });

self.addEventListener("fetch", function (e) {
  var req = e.request, url = new URL(req.url);
  if (req.method !== "GET") return;
  if (url.origin !== self.location.origin) return;
  if (req.headers.has("authorization")) return;
  if (req.mode === "navigate") {
    e.respondWith(fetch(req).catch(function () { return caches.match("/offline.html"); }));
    return;
  }
  var p = url.pathname;
  if (!/^\/(assets\/|favicon\.svg|manifest\.webmanifest)/.test(p)) return;
  if (/^\/assets\/icons\//.test(p)) {                     // icons: cache-first
    e.respondWith(caches.open(STATIC_CACHE).then(function (cache) {
      return cache.match(req).then(function (hit) {
        return hit || fetch(req).then(function (res) { if (res && res.ok) cache.put(req, res.clone()); return res; });
      });
    }));
    return;
  }
  e.respondWith(caches.open(STATIC_CACHE).then(function (cache) {   // css/js: network-first, cache fallback offline
    return fetch(req).then(function (res) { if (res && res.ok) cache.put(req, res.clone()); return res; })
      .catch(function () { return cache.match(req).then(function (hit) { return hit || Response.error(); }); });
  }));
});

/* ---------- Web Push ---------- */
self.addEventListener("push", function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = {}; }
  var title = typeof d.title === "string" && d.title ? d.title.slice(0, 80) : "ME2U";
  var body = typeof d.body === "string" ? d.body.slice(0, 200) : "You have something new on ME2U.";
  var url = typeof d.url === "string" && d.url.charAt(0) === "/" ? d.url : "/dashboard.html";
  e.waitUntil(Promise.all([
    self.registration.showNotification(title, {
      body: body, icon: "/assets/icons/icon-192.png", badge: "/assets/icons/badge-96.png",
      tag: typeof d.tag === "string" ? d.tag : "me2u", renotify: true, data: { url: url }
    }),
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (cs) { cs.forEach(function (c) { c.postMessage({ type: "push-received" }); }); })
  ]));
});

self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  var raw = (e.notification.data && e.notification.data.url) || "/dashboard.html", target;
  try { var u = new URL(raw, self.location.origin); target = u.origin === self.location.origin ? u.href : self.location.origin + "/dashboard.html"; }
  catch (x) { target = self.location.origin + "/dashboard.html"; }
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (cs) {
    for (var i = 0; i < cs.length; i++) {
      var c = cs[i];
      if (c.url.indexOf(self.location.origin + "/dashboard.html") === 0 && "focus" in c) {
        return c.focus().then(function (f) { var h = new URL(target).hash; try { f.postMessage({ type: "navigate", hash: h }); } catch (x) {} return f.navigate ? f.navigate(target).catch(function () {}) : null; });
      }
    }
    return self.clients.openWindow(target);
  }));
});

/* A rotated subscription is re-registered by the page the next time ME2U opens (it holds the login session). */
self.addEventListener("pushsubscriptionchange", function (e) {
  e.waitUntil(self.clients.matchAll({ includeUncontrolled: true }).then(function (cs) { cs.forEach(function (c) { c.postMessage({ type: "push-received" }); }); }));
});
