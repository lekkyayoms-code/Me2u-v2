/* App shell context for the dashboard: lets feature modules (notifications, rewards, profile cards) plug into
 * the dashboard without it knowing about each of them. No backend calls happen here.
 *   App.init(ctx)        called once by dashboard.js after the session and profile are loaded
 *   App.ready(fn)        run fn(ctx) as soon as the app is initialised (immediately if already)
 *   App.view(name, def)  register a hash view: def.onShow(param) is called each time it is opened
 *   App.on / App.emit    tiny event bus ("profile" fires after the profile or avatar changes)
 */
(function () {
  var ctx = null, waiters = [], views = {}, handlers = {};
  window.App = {
    views: views,
    init: function (c) { ctx = c; waiters.splice(0).forEach(function (f) { try { f(ctx); } catch (e) { console.error("[ME2U] module init failed", e); } }); },
    ready: function (f) { if (ctx) f(ctx); else waiters.push(f); },
    ctx: function () { return ctx; },
    view: function (name, def) { views[name] = def; },
    on: function (evt, fn) { (handlers[evt] = handlers[evt] || []).push(fn); },
    emit: function (evt, data) { (handlers[evt] || []).forEach(function (f) { try { f(data); } catch (e) { console.error(e); } }); },
    go: function (hash) { location.hash = hash; }
  };
})();
