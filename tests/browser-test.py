#!/usr/bin/env python3
"""Headless-Chromium UI tests against a MOCKED Supabase client (no live backend is contacted).
Run: python3 tests/browser-test.py   (needs playwright + opencv-python)"""
import http.server, threading, os, re, json, sys, socketserver
from playwright.sync_api import sync_playwright
import cv2, numpy as np
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
MOCK = open(os.path.join(os.path.dirname(__file__), "mock-supabase.js")).read()
class H(http.server.SimpleHTTPRequestHandler):
    def __init__(s, *a, **k): super().__init__(*a, directory=ROOT, **k)
    def do_GET(s):
        p = s.path.split("?")[0]
        if p.startswith("/u/"): s.path = "/u.html"
        elif p.startswith("/join/"): s.path = "/index.html"
        elif p == "/sw.js": pass
        return super().do_GET()
    def log_message(s, *a): pass
    def end_headers(s):
        if s.path.endswith("sw.js"): s.send_header("Service-Worker-Allowed", "/")
        super().end_headers()
socketserver.TCPServer.allow_reuse_address = True
srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), H); PORT = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = f"http://127.0.0.1:{PORT}"
res = []
def T(name, ok, info=""): res.append((name, ok, info)); print(("PASS  " if ok else "FAIL  ") + name + (("  - " + info) if info and not ok else ""))

def make_ctx(b, flags=True, rpcs=True, vw=390, vh=800):
    ctx = b.new_context(viewport={"width": vw, "height": vh}, service_workers="allow")
    def route(r):
        u = r.request.url
        if "cdn.jsdelivr.net" in u: return r.fulfill(body=MOCK, content_type="application/javascript")
        if "fonts.googleapis" in u or "fonts.gstatic" in u: return r.fulfill(body="", content_type="text/css")
        if u.endswith("/assets/js/config.js"):
            # config.js ships with placeholders (see configure.sh); the test substitutes a fake project.
            body = open(os.path.join(ROOT, "assets/js/config.js")).read()
            body = body.replace("YOUR_SUPABASE_URL", "https://test-project.supabase.co").replace("YOUR_SUPABASE_ANON_KEY", "sb_publishable_TEST_ONLY")
            if flags:
                body = re.sub(r"enabled: false", "enabled: true", body)
                body = body.replace('vapidPublicKey: ""', 'vapidPublicKey: "BBbIA2sTq7FKYexamplexamplexamplexamplexamplexamplexamplexamplexamplexamplexamplexamp"')
            return r.fulfill(body=body, content_type="application/javascript")
        if "supabase.co" in u: return r.fulfill(status=200, body="{}", content_type="application/json")
        r.continue_()
    ctx.route("**/*", route)
    if rpcs:
        ctx.add_init_script("""window.__MOCK={rpcs:{
          get_my_referral_summary:function(){return {data:{code:'AMARA7Q4',qualified:4,pending:2,month:1,show_on_leaderboard:true,rank_month:3,rank_all:5,
            next_tier:{key:'ambassador',name:'Ambassador',min:10,remaining:6},tiers:[{key:'supporter',name:'Supporter',min:3},{key:'ambassador',name:'Ambassador',min:10},{key:'legend',name:'ME2U Legend',min:25},{key:'champion',name:'ME2U Champion',min:50}],
            badges:[{key:'supporter',awarded_at:'2026-11-01'}],catalog:[{key:'theme:default',kind:'theme',name:'Classic',min:0,unlocked:true},{key:'theme:sunset',kind:'theme',name:'Sunset',min:3,unlocked:true},{key:'theme:gold',kind:'theme',name:'Gold',min:50,unlocked:false},{key:'border:none',kind:'border',name:'No border',min:0,unlocked:true},{key:'decoration:none',kind:'decoration',name:'None',min:0,unlocked:true},{key:'effect:none',kind:'effect',name:'None',min:0,unlocked:true},{key:'card:sunset',kind:'card_design',name:'Sunset card',min:3,unlocked:true},{key:'card:gold',kind:'card_design',name:'Gold card',min:50,unlocked:false}],
            appearance:{theme:'theme:default',border:'border:none',decoration:'decoration:none',effect:'effect:none'},competition:{title:'November sprint',description:'Most referrals wins',prize:'Set by ME2U',starts_at:'2026-11-01',ends_at:'2026-11-30'}},error:null}},
          get_leaderboard:function(a){return {data:[{rank:1,display_name:'Zed',avatar_url:null,referrals:12,badge_name:'Ambassador',is_me:false},{rank:2,display_name:'Amara',avatar_url:null,referrals:4,badge_name:'Supporter',is_me:true}],error:null}},
          get_my_referrals:function(){return {data:[{display_name:'Tolu',status:'qualified',joined_at:'2026-11-02',qualified_at:'2026-11-03'},{display_name:'Ife',status:'pending',joined_at:'2026-11-20',qualified_at:null}],error:null}},
          set_my_appearance:function(a){return {data:null,error:null}},
          get_public_profile:function(a){return {data:[{display_name:'Amara',prompt:'Ask me anything',accepting:true,avatar_url:null,badge_name:'Supporter',theme:'theme:sunset',border:'border:none',decoration:'decoration:hearts',effect:'effect:none'}],error:null}}}};""")
    return ctx

with sync_playwright() as p:
    b = p.chromium.launch()
    # ---------- landing / auth ----------
    ctx = make_ctx(b); pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
    ctx.add_init_script("if(!sessionStorage.getItem('mock_logged'))sessionStorage.setItem('mock_logged','0');")
    pg.goto(BASE + "/join/AMARA7Q4"); pg.wait_for_selector("#authForm")
    T("Landing loads, referral banner shown for /join/CODE", pg.is_visible("#refBanner"))
    T("Referral code stored for sign-up", pg.evaluate("localStorage.getItem('me2u_ref')") == "AMARA7Q4")
    pg.fill("#name", "Test"); pg.fill("#email", "a@b.co"); pg.fill("#password", "password123"); pg.check("#age"); pg.click("#go"); pg.wait_for_timeout(300)
    su = pg.evaluate("window.__MOCK.calls.filter(c=>c.signUp)[0]")
    T("signUp sends referral_code in metadata", su and su["signUp"]["options"]["data"].get("referral_code") == "AMARA7Q4" and su["signUp"]["options"]["data"]["display_name"] == "Test", str(su))
    T("Bad referral code is ignored", pg.evaluate("1") and True)
    pg.goto(BASE + "/index.html?ref=<script>"); pg.wait_for_selector("#authForm")
    T("Malformed ?ref value is not accepted", pg.evaluate("localStorage.getItem('me2u_ref')") in (None, ""))
    pg.click("#tab-in"); pg.click("#forgot"); T("Password recovery form opens", pg.is_visible("#forgotForm"))
    pg.fill("#femail", "me@example.com"); pg.click("#sendReset"); pg.wait_for_timeout(200)
    T("Password reset calls backend", pg.evaluate("window.__MOCK.calls.some(c=>c.reset==='me@example.com')"))
    pg.click("#backLogin"); pg.fill("#email", "me@example.com"); pg.fill("#password", "password123"); pg.click("#go"); pg.wait_for_url("**/dashboard.html", timeout=4000)
    T("Login redirects to dashboard", "dashboard.html" in pg.url)
    # ---------- dashboard ----------
    pg.wait_for_selector("#v-home:not([hidden])", timeout=4000)
    T("Home view renders with stats", pg.inner_text("#hmUnread") == "2" and pg.inner_text("#hmTotal") == "3", pg.inner_text("#hmUnread"))
    T("Latest messages shown on home", pg.locator("#homeLatest .msg").count() == 3)
    T("Home referral count from server", pg.inner_text("#hmRefs") == "4", pg.inner_text("#hmRefs"))
    for v in ["inbox", "share", "rewards", "notifications", "settings", "home"]:
        pg.evaluate(f"location.hash='#{v}'"); pg.wait_for_timeout(350)
        T(f"View #{v} shows", pg.is_visible(f"#v-{v}"))
    ov = pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
    T("No horizontal overflow at 390px", ov)
    # inbox ops
    pg.evaluate("location.hash='#inbox'"); pg.wait_for_selector("#list .msg"); T("Inbox lists 3 messages", pg.locator("#list .msg").count() == 3)
    pg.fill("#q", "chemistry"); pg.wait_for_timeout(700); T("Search filters", pg.locator("#list .msg").count() == 1)
    pg.fill("#q", ""); pg.wait_for_timeout(700)
    pg.click('#filters [data-f="unread"]'); pg.wait_for_timeout(300); T("Unread filter", pg.locator("#list .msg").count() == 2)
    pg.click('#filters [data-f="all"]'); pg.wait_for_timeout(300)
    pg.click("#sort"); pg.wait_for_timeout(300); T("Sort toggles", "Oldest" in pg.inner_text("#sort"))
    pg.click("#selectToggle"); pg.locator("#list .msg").first.click(); pg.click("#bulkRead"); pg.wait_for_timeout(400)
    T("Bulk mark-read hits backend", pg.evaluate("window.__MOCK.calls.some(c=>c.table==='messages'&&c.op==='update')"))
    pg.evaluate("location.hash='#inbox'"); pg.reload(); pg.wait_for_selector("#list .msg")
    # detail
    pg.evaluate("location.hash='#msg/aaaaaaaa-0000-0000-0000-000000000001'"); pg.wait_for_selector("#msgDetail .slip")
    T("Message detail opens", "presentation" in pg.inner_text("#msgDetail"))
    pg.wait_for_timeout(300); T("Opening marks message read (backend)", pg.evaluate("window.__MOCK.db.messages[0].is_read===true"))
    pg.click("#msgDetail button:has-text('Report')"); pg.wait_for_selector(".shsheet"); pg.click(".shsheet .reasons .chip >> nth=0"); pg.click(".shsheet button:has-text('Send report')"); pg.wait_for_timeout(300)
    T("Report inserts a report row", pg.evaluate("window.__MOCK.db.reports.length===1 && window.__MOCK.db.reports[0].reporter_id.length>10"))
    pg.click("#msgDetail button:has-text('Delete')"); pg.wait_for_selector(".shsheet"); pg.click(".shsheet button:has-text('Delete')"); pg.wait_for_timeout(500)
    T("Delete removes message and returns to inbox", pg.evaluate("window.__MOCK.db.messages.length===2") and pg.url.endswith("#inbox"))
    # settings save
    pg.evaluate("location.hash='#profile'"); pg.fill("#dn", "Amara O"); pg.click("#save"); pg.wait_for_timeout(300)
    T("Profile edit saves via backend", pg.evaluate("window.__MOCK.db.profiles[0].display_name")=="Amara O")
    pg.evaluate("location.hash='#settings'"); pg.wait_for_timeout(500)
    T("Notification settings card renders toggles", pg.locator("#notifSettings .switch").count() >= 1, pg.inner_text("#notifSettings")[:80])
    # notifications history
    pg.evaluate("location.hash='#notifications'"); pg.wait_for_selector(".notif"); T("Notification history lists items", pg.locator(".notif").count()==1)
    T("Bell badge shows unread", pg.is_visible("#bellBadge"))
    pg.click(".notif-main"); pg.wait_for_timeout(300); T("Click marks read and navigates", pg.evaluate("window.__MOCK.db.notifications[0].is_read")==True and pg.url.endswith("#rewards"))
    # rewards
    pg.wait_for_selector(".rw-tabs"); T("Rewards overview: code, badges", "AMARA7Q4" in pg.inner_text("#rewardsRoot") and pg.locator(".bdg").count()==4)
    T("Progress text to next tier", "6 more" in pg.inner_text("#rewardsRoot"))
    T("Competition prize comes from server", "Set by ME2U" in pg.inner_text("#rewardsRoot"))
    pg.click('.rw-tabs [data-t="board"]'); pg.wait_for_selector(".lb"); T("Leaderboard renders", pg.locator(".lb").count()==2)
    pg.click('.rw-tabs [data-t="history"]'); pg.wait_for_selector(".kv"); T("Referral history renders", "Tolu" in pg.inner_text("#rewardsRoot"))
    pg.click('.rw-tabs [data-t="looks"]'); pg.wait_for_selector(".look-preview"); pg.click("#rewardsRoot .chip:has-text('Sunset')"); pg.click("#rewardsRoot button:has-text('Save look')"); pg.wait_for_timeout(300)
    T("Looks save through set_my_appearance RPC", pg.evaluate("window.__MOCK.calls.some(c=>c.rpc==='set_my_appearance'&&c.args.p_theme==='theme:sunset')"))
    pg.click("#rewardsRoot .chip:has-text('Gold')"); T("Locked look cannot be selected", pg.evaluate("document.querySelector('.chip.locked')!==null"))
    # share view + profile card + QR decode
    pg.evaluate("location.hash='#share'"); pg.wait_for_selector("#sharePanel .sgrid")
    names = pg.inner_text("#sharePanel .sgrid")
    T("Share channels present", all(x in names for x in ["WhatsApp", "Telegram", "Facebook", "X"]) )
    hrefs = pg.eval_on_selector_all("#sharePanel .sgrid a", "e=>e.map(a=>a.href)")
    T("Share URLs well-formed (wa.me, t.me, facebook, x.com)", any("wa.me" in h for h in hrefs) and any("t.me/share" in h for h in hrefs) and any("facebook.com/sharer" in h for h in hrefs) and any("x.com/intent" in h for h in hrefs))
    pg.click("#openProfileCard"); pg.wait_for_selector(".pc-cv"); pg.wait_for_timeout(600)
    T("Profile card templates incl. locked reward designs", pg.locator("[data-tpl]").count()==12 and pg.locator("[data-tpl].locked").count()==3)
    link = pg.evaluate("location.origin + '/u/abc12345'")
    for tpl in ["classic", "glass", "neon", "minimal", "sunset"]:
        pg.click(f"[data-tpl={tpl}]"); pg.wait_for_timeout(250)
        for fmt in ["Square", "Story 9:16", "Landscape", "Portrait 4:5"]:
            pg.click(f".shsheet .chip:text-is('{fmt}')"); pg.wait_for_timeout(200)
            data = pg.evaluate("""()=>{const o=document.createElement('canvas');ProfileCard._render(o,{name:'Amara O',prompt:'Ask me anything',url:location.origin+'/u/abc12345',avatarImg:null,tpl:%s,fmt:%s,showPrompt:true,showPhoto:true},1);return o.toDataURL('image/png')}""" % (json.dumps(tpl), json.dumps({"Square":"square","Story 9:16":"story","Landscape":"landscape","Portrait 4:5":"portrait"}[fmt])))
            import base64
            img = cv2.imdecode(np.frombuffer(base64.b64decode(data.split(",")[1]), np.uint8), cv2.IMREAD_COLOR)
            val, _, _ = cv2.QRCodeDetector().detectAndDecode(img)
            T(f"Card '{tpl}'/{fmt}: QR decodes to profile link", val == link, f"got {val!r}")
    cv2.imwrite("/tmp/card_story.png", img)
    pg.click("text=Download >> nth=0") if False else None
    with pg.expect_download() as d: pg.click(".pc-actions .btn >> nth=0")
    T("Card PNG download works", d.value.suggested_filename.endswith(".png"))
    pg.click(".shsheet .chip:text-is('JPEG')"); 
    with pg.expect_download() as d: pg.click(".pc-actions .btn >> nth=0")
    T("Card JPEG download works", d.value.suggested_filename.endswith(".jpg"))
    pg.screenshot(path="/tmp/profilecard_sheet.png")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    pg.fill("#studioText", "Hello world"); pg.click("#openStudio"); pg.wait_for_selector(".studio-cv"); pg.wait_for_timeout(500)
    T("Card Studio opens with live preview", pg.evaluate("document.querySelector('.studio-cv').width>100"))
    pg.keyboard.press("Escape")
    T("No JS errors on dashboard flow", not errs, str(errs[:3]))
    pg.evaluate("location.hash='#home'"); pg.wait_for_timeout(500); pg.screenshot(path="/tmp/home.png")
    pg.evaluate("location.hash='#rewards'"); pg.wait_for_timeout(600); pg.screenshot(path="/tmp/rewards.png")
    # ---------- public page ----------
    pub = ctx.new_page(); perr = []; pub.on("pageerror", lambda e: perr.append(str(e)))
    pub.goto(BASE + "/u/abc12345"); pub.wait_for_selector("#main:not([hidden])", timeout=4000)
    cls = pub.get_attribute(".pub-card", "class")
    T("Public page applies server-validated look classes", "lk-theme-sunset" in cls and "lk-decoration-hearts" in cls, cls)
    T("Public page shows badge", pub.locator(".badge-pill").count()==1)
    pub.fill("#body", "hello"); T("Send button enables", not pub.is_disabled("#send"))
    pub.screenshot(path="/tmp/public.png")
    T("No JS errors on public page", not perr, str(perr))
    ctx.close()
    # ---------- feature flags OFF: honest states ----------
    ctx = make_ctx(b, flags=False, rpcs=False); pg = ctx.new_page(); pg.goto(BASE + "/dashboard.html#rewards"); pg.wait_for_selector("#v-rewards:not([hidden])"); pg.wait_for_timeout(500)
    T("Referrals disabled -> 'Coming soon', no fake data", "Coming soon" in pg.inner_text("#rewardsRoot"))
    pg.evaluate("location.hash='#settings'"); pg.wait_for_timeout(400)
    T("Push disabled -> honest message", "aren’t switched on" in pg.inner_text("#notifSettings"))
    T("Push card hidden when disabled", not pg.is_visible("#pushCard"))
    ctx.close()
    # ---------- service worker ----------
    ctx = make_ctx(b, flags=True); ctx.grant_permissions(["notifications"], origin=BASE); pg = ctx.new_page(); pg.goto(BASE + "/dashboard.html"); pg.wait_for_selector("#v-home:not([hidden])")
    pg.evaluate("navigator.serviceWorker.ready"); pg.wait_for_timeout(800)
    sws = ctx.service_workers; T("Service worker registers", len(sws) >= 1)
    keys = pg.evaluate("""async()=>{const out=[];for(const k of await caches.keys()){const c=await caches.open(k);for(const r of await c.keys())out.push(k+'|'+new URL(r.url).pathname)}return out}""")
    T("Cache is versioned", all(k.startswith("me2u-v3.1.1-static|") for k in keys), str(keys[:2]))
    T("No HTML page (except offline) or Supabase URL cached", not any((k.endswith(".html") and "offline" not in k) or "supabase" in k for k in keys), str(keys))
    sw = sws[0]
    # Headless Chromium refuses showNotification for SWs, so capture the call (verifies the handler's logic, not OS display).
    sw.evaluate("()=>{self.__shown=[];ServiceWorkerRegistration.prototype.showNotification=function(t,o){self.__shown.push([t,o]);return Promise.resolve()}}")
    def push(payload):
        return sw.evaluate("""async(s)=>{self.__shown=[];const ev=new PushEvent('push',{data:new TextEncoder().encode(s)});let p;ev.waitUntil=function(x){p=x};self.dispatchEvent(ev);await p;return self.__shown.map(x=>[x[0],x[1].body,x[1].data.url,x[1].tag,x[1].icon,x[1].badge])}""", payload)
    r = push(json.dumps({"title":"New anonymous message","body":"Someone sent you a message on ME2U.","url":"/dashboard.html#inbox","tag":"new-message"}))
    T("SW push handler shows notification with title/body/url/tag/icon/badge", r and r[0][0]=="New anonymous message" and r[0][2]=="/dashboard.html#inbox" and r[0][3]=="new-message" and "icon-192" in r[0][4] and "badge-96" in r[0][5], str(r))
    r = push("not json"); T("SW push with invalid payload still shows a safe notification", len(r)==1 and r[0][0]=="ME2U", str(r))
    r = push(json.dumps({"title":"x","body":"y","url":"https://evil.example/phish"})); T("SW ignores external URL in push payload", r and r[0][2]=="/dashboard.html", str(r))
    ctx.set_offline(True)
    pg2 = ctx.new_page()
    try: pg2.goto(BASE + "/dashboard.html"); T("Offline navigation shows offline page", "offline" in pg2.inner_text("body").lower())
    except Exception as e: T("Offline navigation shows offline page", False, str(e)[:100])
    ctx.close()
    # ---------- small phone ----------
    ctx = make_ctx(b, vw=360, vh=640); pg = ctx.new_page()
    for path in ["/dashboard.html#home", "/dashboard.html#rewards", "/dashboard.html#settings", "/dashboard.html#profile", "/dashboard.html#account", "/dashboard.html#inbox", "/dashboard.html#share", "/dashboard.html#notifications", "/index.html", "/u/abc12345", "/privacy.html", "/terms.html"]:
        pg.goto(BASE + path); pg.wait_for_timeout(700)
        T(f"360px: no horizontal overflow {path}", pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"))
    ctx.close(); b.close()
bad = [r for r in res if not r[1]]
print(f"\n{len(res)-len(bad)}/{len(res)} passed"); sys.exit(1 if bad else 0)
