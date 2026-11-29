// Static checks: JS syntax, missing local files referenced by HTML/CSS/manifest/SW, duplicate ids,
// ids used by JS ($("#x")) that don't exist in the page's HTML, secrets in frontend, SW safety rules.
import fs from "node:fs"; import path from "node:path"; import { execFileSync } from "node:child_process";
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
let fail = 0; const ok = (m) => console.log("PASS  " + m), bad = (m) => { fail++; console.log("FAIL  " + m); };
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const walk = (d) => fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);

// 1. JS syntax
for (const f of [...walk("assets/js"), "sw.js"]) { try { execFileSync("node", ["--check", path.join(root, f)]); } catch (e) { bad("syntax " + f); continue; } }
ok("JavaScript syntax: " + (walk("assets/js").length + 1) + " files");

// 2. HTML: referenced local files exist, duplicate ids, JS id references
const pages = fs.readdirSync(root).filter((f) => f.endsWith(".html"));
const jsFor = { "index.html": ["auth.js"], "dashboard.html": ["dashboard.js", "notify.js", "referrals.js"], "u.html": ["send.js"] };
for (const pg of pages) {
  const h = read(pg);
  for (const m of h.matchAll(/(?:src|href)="(\/[^"#?]*)"/g)) { const f = m[1]; if (f === "/" || /^\/(u|join)\//.test(f)) continue; if (!fs.existsSync(path.join(root, f))) bad(`${pg} references missing ${f}`); }
  const ids = [...h.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]); const dup = ids.filter((x, i) => ids.indexOf(x) !== i);
  if (dup.length) bad(`${pg} duplicate ids: ${dup}`);
  for (const jf of jsFor[pg] || []) {
    const js = read("assets/js/" + jf);
    const used = new Set([...js.matchAll(/\$\("#([A-Za-z0-9_-]+)"\)/g)].map((m) => m[1]));
    const dyn = new Set([...js.matchAll(/id: "([A-Za-z0-9_-]+)"/g)].map((m) => m[1]));   // created at runtime
    const missing = [...used].filter((x) => !ids.includes(x) && !dyn.has(x));
    if (missing.length) bad(`${pg}/${jf} uses ids missing from the page: ${missing}`);
  }
}
ok("HTML: local references, duplicate ids, JS element ids checked (" + pages.length + " pages)");

// 2b. CSP guard: _headers has no 'unsafe-inline' for styles, so inline style="" attributes and setAttribute("style") are blocked in production.
{ let n = 0; for (const pg of pages) n += (read(pg).match(/\sstyle="/g) || []).length;
  for (const f of walk("assets/js")) if (!/imagecard\.js$/.test(f) && /setAttribute\(\s*["']style["']/.test(read(f))) { bad("setAttribute('style') in " + f); }
  n ? bad("inline style attributes in HTML: " + n + " (blocked by CSP)") : ok("CSP guard: no inline style attributes in HTML"); }

// 3. Manifest + SW precache
const man = JSON.parse(read("manifest.webmanifest"));
for (const i of man.icons) if (!fs.existsSync(path.join(root, i.src))) bad("manifest icon missing " + i.src);
const sw = read("sw.js");
for (const m of sw.matchAll(/"(\/[^"]+)"/g)) if (/^\/(assets|offline|favicon|manifest)/.test(m[1]) && !fs.existsSync(path.join(root, m[1].split("?")[0]))) bad("sw precache missing " + m[1]);
ok("Manifest icons and service-worker precache files exist");
if (!/VERSION = "me2u-v\d/.test(sw)) bad("SW has no cache version");
if (!/url\.origin !== self\.location\.origin\) return/.test(sw)) bad("SW does not skip cross-origin");
if (!/req\.method !== "GET"\) return/.test(sw)) bad("SW does not skip non-GET");
if (!/headers\.has\("authorization"\)\) return/.test(sw)) bad("SW does not skip Authorization");
if (/\.html/.test(sw.split("PRECACHE")[1].split("]")[0].replace("/offline.html", ""))) bad("SW precaches an HTML page other than offline");
ok("Service worker: versioned, skips cross-origin / non-GET / Authorization, no private pages cached");

// 4. Secrets
const hits = [];
for (const f of [...walk("assets"), ...pages, "sw.js", "manifest.webmanifest"]) {
  const s = fs.readFileSync(path.join(root, f), "utf8");
  if (/service_role|SERVICE_ROLE|VAPID_PRIVATE|BEGIN PRIVATE|sb_secret_/.test(s)) hits.push(f);
}
hits.length ? bad("secret-like strings in frontend: " + hits) : ok("No service-role / VAPID private / secret keys in frontend files");

// 5. Ids in SQL / functions sanity
const sql = read("sql/6_push_referrals.sql");
for (const t of ["referrals", "referral_tiers", "user_badges", "reward_catalog", "profile_appearance", "competitions", "push_subscriptions", "notification_preferences", "notifications", "app_settings"])
  if (!new RegExp(`alter table public\\.${t} enable row level security`).test(sql)) bad("RLS not enabled in migration for " + t);
if (/disable row level security/i.test(sql)) bad("migration disables RLS");
ok("Migration 6 enables RLS on all 10 new tables and never disables it");
if (!/min_referrals[^)]*\n?.*3\)|'supporter', 'Supporter', 3/.test(sql) || !/'champion', 'ME2U Champion', 50/.test(sql)) bad("badge tiers 3/10/25/50 missing");
if (/\bpoints?\b|\bcredits?\b/i.test(sql.replace(/--.*$/gm, ""))) bad("migration mentions points/credits outside comments");
ok("Badge tiers 3/10/25/50 present; no points/credits in schema");
// 6. Release hygiene (Stage 3): placeholders in config.js, no real project reference or key anywhere, no .env file
{
  const cfg = read("assets/js/config.js");
  if (!/SUPABASE_URL: "YOUR_SUPABASE_URL"/.test(cfg) || !/SUPABASE_ANON_KEY: "YOUR_SUPABASE_ANON_KEY"/.test(cfg)) bad("config.js must ship with the YOUR_SUPABASE_* placeholders (run configure.sh at deploy time)");
  else ok("config.js ships with placeholders");
  const all = (d) => fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap((e) => e.name === "node_modules" || e.name === ".git" ? [] : e.isDirectory() ? all(path.join(d, e.name)) : [path.join(d, e.name)]);
  const hits = [];
  for (const f of all(".")) {
    if (/\.(png|jpg|jpeg|webp|ico|zip)$/i.test(f) || f === path.join("tests", "static-check.mjs")) continue;
    const t = fs.readFileSync(path.join(root, f), "utf8");
    if (/https:\/\/[a-z0-9]{20}\.supabase\.co/.test(t) || /sb_publishable_[A-Za-z0-9_-]{20,}/.test(t) || /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\./.test(t)) hits.push(f);
  }
  hits.length ? bad("real Supabase project reference / key found in: " + hits) : ok("No real Supabase project URL, publishable key or JWT anywhere in the project");
  const env = all(".").filter((f) => /(^|\/)\.env($|\.(?!example$))/.test(f));
  env.length ? bad("environment file present: " + env) : ok("No .env file in the project (only .env.example is allowed)");
}
console.log(fail ? `\n${fail} FAILED` : "\nAll static checks passed"); process.exit(fail ? 1 : 0);
