// Syntax-only check of every Edge Function .ts file (no type checking, no Deno). Needs the `typescript` npm package
// (npm i -D typescript, or set NODE_PATH). Prints SKIP and exits 0 when it is not installed.
const fs = require("fs"), path = require("path");
let ts; try { ts = require("typescript"); } catch { console.log("SKIP  typescript package not installed; Edge Function syntax not checked"); process.exit(0); }
const root = path.resolve(__dirname, "..", "supabase", "functions"), files = [];
(function walk(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); fs.statSync(p).isDirectory() ? walk(p) : p.endsWith(".ts") && files.push(p); } })(root);
let bad = 0;
for (const f of files) {
  const r = ts.transpileModule(fs.readFileSync(f, "utf8"), { reportDiagnostics: true, compilerOptions: { target: "ES2022", module: "ESNext" }, fileName: f });
  if ((r.diagnostics || []).length) { bad++; console.log("FAIL  " + path.relative(root, f)); }
}
console.log(bad ? `${bad} file(s) with syntax errors` : `PASS  Edge Function TypeScript syntax: ${files.length} files`);
process.exit(bad ? 1 : 0);
