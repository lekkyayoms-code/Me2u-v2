// Static SQL / Edge-Function / frontend contract checks. No database needed. Run: node tests/sql-contract-check.mjs
// This is TEXT analysis only: it cannot prove the SQL executes or behaves correctly (see STAGE-2-TESTING-REPORT.md).
import fs from "node:fs"; import path from "node:path";
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const walk = (d) => fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
let fail = 0; const ok = (m) => console.log("PASS  " + m), bad = (m) => { fail++; console.log("FAIL  " + m); };

const sqlFiles = fs.readdirSync(path.join(root, "sql")).filter((f) => /^\d+_.*\.sql$/.test(f) && !/_down|_tests/.test(f)).sort();
const all = sqlFiles.map((f) => read("sql/" + f)).join("\n");
const m8 = read("sql/8_push_security_hardening.sql");

// 1. Structure of every migration: balanced $$ blocks and parentheses (outside strings/comments, approximately)
for (const f of sqlFiles) {
  const s = read("sql/" + f); const dd = (s.match(/\$\$/g) || []).length;
  dd % 2 ? bad(`${f}: unbalanced $$ (${dd})`) : null;
  const stripped = s.replace(/\$\$[\s\S]*?\$\$/g, "").replace(/'(?:[^']|'')*'/g, "''").replace(/--.*$/gm, "");
  const o = (stripped.match(/\(/g) || []).length, c = (stripped.match(/\)/g) || []).length;
  o !== c ? bad(`${f}: unbalanced parentheses outside function bodies (${o} vs ${c})`) : null;
}
ok("SQL structure: $$ blocks and parentheses balanced in " + sqlFiles.length + " files");

// 2. Migration 8 is a single transaction with a self-check
/^\s*begin;/m.test(m8.replace(/^--.*$/gm, "")) && /commit;\s*$/.test(m8.trim()) ? ok("Migration 8 is wrapped in begin/commit") : bad("Migration 8 not wrapped in a transaction");
/migration 8 self-check failed/.test(m8) ? ok("Migration 8 has an in-transaction security self-check") : bad("self-check missing");

// 3. Every function created in migration 8 is locked down and granted only to service_role (except none are client-callable)
const fns = [...m8.matchAll(/create or replace function public\.(\w+)\(([^)]*)\)/g)].map((m) => ({ name: m[1], args: m[2] }));
for (const f of fns) {
  const rev = new RegExp(`revoke all on function public\\.${f.name}\\([^)]*\\) from public, anon, authenticated;`).test(m8);
  const gr = new RegExp(`grant execute on function public\\.${f.name}\\([^)]*\\) to service_role;`).test(m8);
  rev && gr ? null : bad(`function ${f.name}: missing revoke/grant (${rev}/${gr})`);
  /security definer set search_path = public/.test(m8.slice(m8.indexOf("function public." + f.name))) ? null : bad(`function ${f.name}: not security definer with fixed search_path`);
}
ok(`Migration 8: ${fns.length} functions, all SECURITY DEFINER + fixed search_path + revoked from public/anon/authenticated + granted to service_role`);

// 4. No duplicate object creation across migrations (tables, indexes, policies, constraints), ignoring "if not exists"/drop-first patterns
{ const names = {}; for (const f of sqlFiles) { const s = read("sql/" + f);
    for (const m of s.matchAll(/create (?:unique )?index (?:if not exists )?(?!on\b)([\w]+)/g)) (names["idx:" + m[1]] ||= []).push(f);
    for (const m of s.matchAll(/create table (?:if not exists )?public\.(\w+)/g)) (names["tbl:" + m[1]] ||= []).push(f); }
  const dup = Object.entries(names).filter(([, v]) => v.length > 1); dup.length ? bad("duplicate creation: " + JSON.stringify(dup)) : ok("No index or table is created in more than one migration"); }
// 4b. Policy created twice must be preceded by a drop (idempotent) in the same file
{ let issues = 0; for (const f of sqlFiles) { const s = read("sql/" + f); for (const m of s.matchAll(/create policy "([^"]+)" on ([\w.]+)/g)) { if (!new RegExp(`drop policy if exists "${m[1]}" on ${m[2].replace(".", "\\.")}`).test(s) && /^[5-9]/.test(f)) { issues++; bad(`${f}: policy "${m[1]}" has no preceding drop`); } } }
  if (!issues) ok("Every policy in migrations 5-8 is created idempotently (drop-if-exists first)"); }

// 5. Tables referenced by the Edge Functions exist in SQL
const fnDirs = fs.readdirSync(path.join(root, "supabase/functions")).filter((d) => fs.existsSync(path.join(root, "supabase/functions", d, "index.ts")));
const tables = new Set([...all.matchAll(/create table (?:if not exists )?public\.(\w+)/g)].map((m) => m[1]));
const rpcs = new Map([...all.matchAll(/create (?:or replace )?function public\.(\w+)\(([^)]*)\)/g)].map((m) => [m[1], m[2]]));
let miss = 0;
for (const d of fnDirs) { const s = read(`supabase/functions/${d}/index.ts`) + (d === "push-dispatch" ? read("supabase/functions/_shared/dispatch.ts") : "");
  for (const m of s.matchAll(/\.from\("(\w+)"\)/g)) if (!tables.has(m[1]) && m[1] !== "storage") { miss++; bad(`${d}: unknown table ${m[1]}`); }
  for (const m of s.matchAll(/(?:rpc|\.rpc)\(\s*"(\w+)"/g)) if (!rpcs.has(m[1])) { miss++; bad(`${d}: unknown rpc ${m[1]}`); } }
// push.ts too
for (const m of read("supabase/functions/_shared/push.ts").matchAll(/\.from\("(\w+)"\)/g)) if (!tables.has(m[1])) { miss++; bad("push.ts: unknown table " + m[1]); }
if (!miss) ok("Every table and RPC used by the Edge Functions exists in the migrations");

// 6. RPC parameter names used by Edge Functions match SQL definitions
{ let pm = 0; for (const d of [...fnDirs, "_shared"]) for (const f of fs.readdirSync(path.join(root, "supabase/functions", d)).filter((x) => x.endsWith(".ts"))) {
    const s = read(`supabase/functions/${d}/${f}`);
    for (const m of s.matchAll(/rpc\(\s*"(\w+)"\s*,\s*\{([^}]*)\}/g)) { const def = rpcs.get(m[1]); if (def === undefined) continue; const sqlParams = [...def.matchAll(/\b(p_\w+)\b/g)].map((x) => x[1]); const used = [...m[2].matchAll(/\b(p_\w+)\s*:/g)].map((x) => x[1]);
      for (const u of used) if (!sqlParams.includes(u)) { pm++; bad(`${d}/${f}: rpc ${m[1]} passes unknown parameter ${u}`); } } }
  // dispatch.ts passes params via object literals with dynamic names; checked above by regex for literal calls
  if (!pm) ok("RPC parameter names passed by Edge Functions exist in the SQL signatures"); }

// 7. Frontend RPC calls exist, and none of the service-only functions is reachable from the browser
const clientJs = walk("assets/js").map((f) => read(f)).join("\n");
const serviceOnly = fns.map((f) => f.name).concat(["qualify_all_pending_referrals", "prune_notifications", "consume_message_limits", "consume_profile_picture_limit", "after_referral_qualified"]);
let fe = 0; for (const m of clientJs.matchAll(/\.rpc\("(\w+)"/g)) { if (!rpcs.has(m[1])) { fe++; bad("frontend calls unknown rpc " + m[1]); } if (serviceOnly.includes(m[1])) { fe++; bad("frontend calls service-only rpc " + m[1]); } }
if (!fe) ok("Frontend RPC calls exist and none targets a service-only function");

// 8. Anything the client calls must be granted to authenticated/anon in SQL
for (const m of clientJs.matchAll(/\.rpc\("(\w+)"/g)) { if (!new RegExp(`grant execute on function public\\.${m[1]}\\([^)]*\\) to [^;]*(authenticated|anon)`).test(all)) bad("rpc " + m[1] + " is not granted to a client role"); }
ok("Every frontend RPC is granted to authenticated/anon");

// 9. Secrets / deployment safety
const hits = []; for (const f of [...walk("supabase"), ...walk("sql"), ...walk("scripts"), ...walk("assets"), "configure.sh", "_headers"]) { const s = read(f); if (/BEGIN (?:EC )?PRIVATE KEY|sb_secret_[A-Za-z0-9]|eyJhbGciOi[A-Za-z0-9_-]{30,}\.[A-Za-z0-9_-]{30,}|service_role\s*[:=]\s*["'][A-Za-z0-9]/.test(s)) hits.push(f); }
hits.length ? bad("secret-like strings: " + hits) : ok("No private keys, service-role keys or JWTs in source, SQL, scripts or assets");
{ const cfg = read("assets/js/config.js"); const on = [...cfg.matchAll(/enabled:\s*(true|false)/g)].map((m) => m[1]); on.every((x) => x === "false") ? ok("All CONFIG.BACKEND switches are still false (nothing activated without a deployed backend)") : bad("a feature switch is enabled: " + on); }

// 10. Edge Function hygiene
for (const d of fnDirs) { const s = read(`supabase/functions/${d}/index.ts`);
  /esm\.sh\/@supabase\/supabase-js@\d+\.\d+\.\d+"/.test(s) ? null : bad(`${d}: supabase-js import is not pinned to an exact version`);
  /_shared\/cors\.ts/.test(s) ? null : bad(`${d}: does not use the shared CORS origin`); }
ok("Edge Functions: supabase-js pinned and shared CORS helper used (checked per function)");
for (const d of ["push-dispatch", "cleanup-attachments"]) /safeEqual/.test(read(`supabase/functions/${d}/index.ts`)) ? null : bad(d + " does not use constant-time secret compare");
ok("Cron endpoints compare the secret in constant time");

console.log(fail ? `\n${fail} FAILED` : "\nall passed"); process.exit(fail ? 1 : 0);
