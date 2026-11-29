/* Theme: "system" | "light" | "dark". Loaded in <head> (blocking, tiny) so there is no flash. */
(function () {
  var KEY = "me2u_theme", root = document.documentElement;
  function read() { try { return localStorage.getItem(KEY) || "system"; } catch (e) { return "system"; } }
  function apply(t) {
    if (t === "light" || t === "dark") root.setAttribute("data-theme", t); else root.removeAttribute("data-theme");
    var dark = t === "dark" || (t !== "light" && window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches);
    var m = document.querySelector('meta[name="theme-color"]:not([media])');
    if (!m) { m = document.createElement("meta"); m.name = "theme-color"; document.head.appendChild(m); }
    m.content = dark ? "#0b0c26" : "#f4f3ff";
  }
  window.Theme = {
    get: read,
    set: function (t) { try { localStorage.setItem(KEY, t); } catch (e) {} apply(t); document.dispatchEvent(new CustomEvent("themechange", { detail: t })); },
    isDark: function () { var t = read(); return t === "dark" || (t !== "light" && matchMedia("(prefers-color-scheme: dark)").matches); }
  };
  apply(read());
  if (window.matchMedia) { try { matchMedia("(prefers-color-scheme: dark)").addEventListener("change", function () { if (read() === "system") apply("system"); }); } catch (e) {} }
})();
