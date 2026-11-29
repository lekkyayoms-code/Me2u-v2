#!/usr/bin/env python3
"""CSP / security-header test. Serves the project with the REAL headers from `_headers` (parsed, not copied) and loads every
page in headless Chromium, failing on any Content-Security-Policy violation or JavaScript error.
Supabase is still MOCKED (tests/mock-supabase.js is served in place of the jsDelivr bundle). Run: python3 tests/csp-test.py"""
import http.server, threading, os, re, socketserver, sys
from playwright.sync_api import sync_playwright
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
MOCK = open(os.path.join(os.path.dirname(__file__), "mock-supabase.js")).read()

def parse_headers(path):
    """Cloudflare/Netlify `_headers` format: a path line, then indented `Name: value` lines."""
    rules, cur = [], None
    for line in open(path).read().splitlines():
        if not line.strip(): continue
        if not line.startswith((" ", "\t")): cur = (line.strip(), {}); rules.append(cur)
        else:
            k, v = line.strip().split(":", 1); cur[1][k.strip()] = v.strip()
    return rules
RULES = parse_headers(os.path.join(ROOT, "_headers"))
def headers_for(p):
    out = {}
    for pat, hs in RULES:
        rx = "^" + re.escape(pat).replace(r"\*", ".*") + "$"
        if re.match(rx, p): out.update(hs)
    return out

class H(http.server.SimpleHTTPRequestHandler):
    def __init__(s, *a, **k): super().__init__(*a, directory=ROOT, **k)
    def do_GET(s):
        s.req_path = s.path.split("?")[0]
        if s.req_path.startswith("/u/"): s.path = "/u.html"
        elif s.req_path.startswith("/join/"): s.path = "/index.html"
        if s.req_path == "/assets/js/config.js":   # same substitution configure.sh would do
            b = open(os.path.join(ROOT, "assets/js/config.js")).read().replace("YOUR_SUPABASE_URL", "https://test-project.supabase.co").replace("YOUR_SUPABASE_ANON_KEY", "sb_publishable_TEST_ONLY").encode()
            s.send_response(200); s.send_header("Content-Type", "application/javascript"); s.send_header("Content-Length", str(len(b))); s.end_headers(); s.wfile.write(b); return
        return super().do_GET()
    def end_headers(s):
        for k, v in headers_for(getattr(s, "req_path", s.path)).items(): s.send_header(k, v)
        super().end_headers()
    def log_message(s, *a): pass
socketserver.TCPServer.allow_reuse_address = True
srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), H); BASE = f"http://127.0.0.1:{srv.server_address[1]}"
threading.Thread(target=srv.serve_forever, daemon=True).start()
res = []
def T(name, ok, info=""): res.append(ok); print(("PASS  " if ok else "FAIL  ") + name + ((" - " + info) if info and not ok else ""))

# 1. The header file itself
h = headers_for("/index.html")
csp = h.get("Content-Security-Policy", "")
T("_headers: CSP present on every page", bool(csp))
T("_headers: CSP forbids inline scripts (no 'unsafe-inline' / 'unsafe-eval' anywhere)", "unsafe-inline" not in csp and "unsafe-eval" not in csp)
T("_headers: frame-ancestors none + X-Frame-Options DENY", "frame-ancestors 'none'" in csp and h.get("X-Frame-Options") == "DENY")
T("_headers: nosniff, no-referrer, HSTS present", h.get("X-Content-Type-Options") == "nosniff" and h.get("Referrer-Policy") == "no-referrer" and "max-age" in h.get("Strict-Transport-Security", ""))
T("_headers: service worker and manifest are revalidated (no-cache)", headers_for("/sw.js").get("Cache-Control") == "no-cache" and headers_for("/manifest.webmanifest").get("Cache-Control") == "no-cache")
T("_headers: connect-src is limited to self + *.supabase.co", re.search(r"connect-src ([^;]*)", csp).group(1).strip() == "'self' https://*.supabase.co")

with sync_playwright() as p:
    b = p.chromium.launch()
    def run(path, logged):
        ctx = b.new_context(viewport={"width": 390, "height": 800}, service_workers="block")
        def route(r):
            u = r.request.url
            if "cdn.jsdelivr.net" in u: return r.fulfill(body=MOCK, content_type="application/javascript")
            if "fonts.googleapis" in u: return r.fulfill(body="", content_type="text/css")
            if "fonts.gstatic" in u: return r.fulfill(body="", content_type="font/woff2")
            if "supabase.co" in u: return r.fulfill(status=200, body="{}", content_type="application/json")
            r.continue_()
        ctx.route("**/*", route)
        ctx.add_init_script(f"sessionStorage.setItem('mock_logged','{1 if logged else 0}');")
        ctx.add_init_script("window.__MOCK={rpcs:{get_public_profile:function(){return {data:[{display_name:'Amara',prompt:'Ask me anything',accepting:true,avatar_url:null,badge_name:'Supporter',theme:'theme:sunset',border:'border:none',decoration:'decoration:hearts',effect:'effect:none'}],error:null}},get_my_referral_summary:function(){return {data:{code:'AMARA7Q4',qualified:0,pending:0,month:0,show_on_leaderboard:true,tiers:[],badges:[],catalog:[],appearance:{theme:'theme:default',border:'border:none',decoration:'decoration:none',effect:'effect:none'}},error:null}},get_leaderboard:function(){return {data:[],error:null}},get_my_referrals:function(){return {data:[],error:null}}}};")
        ctx.add_init_script("window.__csp=[];document.addEventListener('securitypolicyviolation',function(e){window.__csp.push(e.violatedDirective+' '+e.blockedURI)});")
        pg = ctx.new_page(); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
        resp = pg.goto(BASE + path, wait_until="networkidle"); pg.wait_for_timeout(500)
        viol = pg.evaluate("window.__csp"); ctx.close()
        return resp, viol, errs
    for path, logged in [("/index.html", False), ("/dashboard.html", True), ("/dashboard.html#inbox", True), ("/dashboard.html#rewards", True), ("/dashboard.html#share", True),
                         ("/u/abc12345", False), ("/privacy.html", False), ("/terms.html", False), ("/offline.html", False), ("/404.html", False)]:
        resp, viol, errs = run(path, logged)
        T(f"{path}: served with CSP header", bool(resp.headers.get("content-security-policy")))
        T(f"{path}: no CSP violations", not viol, str(viol))
        T(f"{path}: no JavaScript errors", not errs, str(errs[:2]))
    b.close()
print(f"\n{sum(res)}/{len(res)} passed"); sys.exit(0 if all(res) else 1)
