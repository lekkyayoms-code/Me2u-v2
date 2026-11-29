#!/bin/sh
# Copies ONLY the files the website needs into ./dist, so sql/, supabase/, tests/, scripts/, docs/ and *.md are never published.
# Use as the Cloudflare Pages build command (`sh scripts/build-web.sh`) with output directory `dist`.
# Run `sh configure.sh ...` first (or let the host run it) - the placeholders in assets/js/config.js are copied as they are.
set -e
cd "$(dirname "$0")/.."
rm -rf dist && mkdir dist
cp index.html dashboard.html u.html profile-preview.html privacy.html terms.html offline.html 404.html sw.js manifest.webmanifest robots.txt favicon.svg _headers _redirects dist/
cp -R assets dist/assets
# Sanity: every local file referenced by the pages must exist in dist.
node -e '
const fs=require("fs"),path=require("path");let bad=0;
for(const f of fs.readdirSync("dist").filter(x=>x.endsWith(".html"))){const h=fs.readFileSync(path.join("dist",f),"utf8");
 for(const m of h.matchAll(/(?:src|href)="(\/[^"#?]*)"/g)){const p=m[1];if(p==="/"||/^\/(u|join)\//.test(p))continue;if(!fs.existsSync(path.join("dist",p))){console.error("missing in dist:",f,p);bad++;}}}
if(bad)process.exit(1);console.log("dist ok: "+fs.readdirSync("dist").length+" top-level entries");'
if grep -q "YOUR_SUPABASE" dist/assets/js/config.js; then echo "NOTE: dist/assets/js/config.js still contains placeholders - run configure.sh before deploying."; fi
