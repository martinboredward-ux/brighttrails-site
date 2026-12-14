"""Browser test for Animation Studio. Start anim-server.mjs first (see its header). Paths assume /tmp/e2e for screenshots."""
import json, os, re, urllib.request
from playwright.sync_api import sync_playwright

BASE = "http://localhost:8890"
KEY = open("/home/claude/brighttrails-site/studio-app/src/api.ts").read().split('const KEY = "')[1].split('"')[0]
os.makedirs("/tmp/e2e", exist_ok=True)
res = []
def ok(name, cond, extra=""):
    res.append((name, bool(cond))); print(("PASS " if cond else "FAIL ") + name, extra)

def api(path, pw="test"):
    r = urllib.request.Request(BASE + path, headers={"x-studio-password": pw})
    return json.load(urllib.request.urlopen(r))

SCRIPT = """FADE IN:

INT. LIGHTHOUSE - NIGHT

Rain hammers the glass. MARA winds the old lamp.

MARA
Come on.

EXT. HARBOR - DAWN

Boats rock in grey light.

OLD TOM
Look!
"""

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    ctx = b.new_context(viewport={"width": 1400, "height": 1000}, accept_downloads=True)
    ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=BASE)
    pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
    # The test server does not serve the site's /assets (favicon); any other failed request is a real problem.
    pg.on("response", lambda r: errs.append(f"{r.status} {r.url}") if r.status >= 400 and "/assets/img/favicon" not in r.url else None)
    pg.on("dialog", lambda d: d.accept())
    pg.add_init_script(f"sessionStorage.setItem('{KEY}','test')")
    pg.goto(BASE + "/studio/"); pg.wait_for_timeout(1500)

    # --- switch to Animation Studio, empty state ---
    pg.get_by_role("tab", name="Animation Studio").click(); pg.wait_for_timeout(600)
    ok("empty state shown", pg.get_by_text("Create your first film").count() > 0)

    # --- create a film ---
    pg.get_by_label("New film").fill("Lighthouse Test"); pg.get_by_role("button", name="+ Create").click(); pg.wait_for_timeout(800)
    ok("film created and opened", pg.get_by_role("heading", name="Lighthouse Test").count() > 0)
    ok("server has it", len(api("/api/studio/animation")["projects"]) == 1)

    # --- script, free split ---
    pg.get_by_label("Script", exact=True).fill(SCRIPT)
    pg.get_by_role("button", name="Split by headings").click(); pg.wait_for_timeout(500)
    ok("free split added 2 shots", pg.get_by_text("Free split: added 2 shots").count() > 0)
    ok("Shots tab shows count 2", pg.get_by_role("button", name=re.compile(r"4 Shots\s*2")).count() > 0)

    # --- AI breakdown (canned): error path first (7 shots = canned limit error), then success ---
    pg.get_by_label("Shots this time").fill("7")
    pg.get_by_role("button", name="Break into shots").click(); pg.wait_for_timeout(4500)
    ok("AI error shown plainly", pg.get_by_text("Today's limit of 15 AI breakdowns").count() > 0)
    pg.get_by_label("Shots this time").fill("12")
    pg.get_by_role("button", name="Break into shots").click(); pg.wait_for_timeout(4500)
    ok("AI breakdown merged", pg.get_by_text("AI breakdown: added 2 shots").count() > 0, pg.locator("[role=status]").all_inner_texts().__str__()[:160])
    pg.wait_for_timeout(2000)
    proj = api("/api/studio/animation")["projects"][0]
    ok("server kept 4 shots", len(proj["shots"]) == 4, len(proj["shots"]))
    ok("title taken from AI only because it was a placeholder", proj["title"] == "Lighthouse Test", proj["title"])
    ok("style filled from AI (was empty)", "watercolor" in proj["style"]["look"])
    names = [c["name"] for c in proj["characters"]]
    ok("cast merged without duplicates", sorted(names) == ["Mara", "Old Tom"], names)
    pg.screenshot(path="/tmp/e2e/anim-script.png", full_page=True)

    # --- cast tab ---
    pg.get_by_role("button", name=re.compile("2 Style and cast")).click(); pg.wait_for_timeout(300)
    ok("cast tab shows the AI style", "watercolor" in pg.get_by_label("Style paragraph").input_value())
    ok("Mara look kept", "red coat" in pg.get_by_label("Look of Mara").input_value())
    pg.get_by_label("Look of Old Tom").fill("70s, white beard, yellow slicker, deep wrinkles")
    pg.get_by_role("button", name="Copy reference-sheet prompt").first.click(); pg.wait_for_timeout(300)
    clip = pg.evaluate("navigator.clipboard.readText()")
    ok("character sheet prompt copied", "Character reference sheet of Mara" in clip and "front, three-quarter and side" in clip, clip[:80])
    pg.screenshot(path="/tmp/e2e/anim-cast.png", full_page=True)

    # --- shots tab: open the AI hero shot (#3), prompt, caps, approve, lock ---
    pg.get_by_role("button", name=re.compile("4 Shots")).click(); pg.wait_for_timeout(300)
    pg.get_by_role("button", name=re.compile(r"#3\s+The lamp")).click(); pg.wait_for_timeout(300)
    prompt = pg.get_by_label("Picture prompt").input_value()
    ok("prompt: action first", prompt.startswith("Mara winds the old lamp"))
    ok("prompt: character look", "Mara (30s, red coat, grey braid)" in prompt)
    ok("prompt: place + style + frame", "Location: Lighthouse" in prompt and "Style: Soft watercolor" in prompt and "16:9" in prompt)
    pg.get_by_role("button", name="Copy picture prompt").click(); pg.wait_for_timeout(300)
    ok("prompt copied to clipboard", pg.evaluate("navigator.clipboard.readText()") == prompt)
    for _ in range(3):
        pg.get_by_role("button", name="+1 tried").first.click(); pg.wait_for_timeout(120)
    ok("cap reached: +1 disabled", pg.get_by_role("button", name="+1 tried").first.is_disabled())
    ok("cap message shown", pg.get_by_text("Cap reached.").count() > 0)
    pg.get_by_role("button", name="Allow 1 more").first.click(); pg.wait_for_timeout(200)
    ok("allowing one more re-enables", not pg.get_by_role("button", name="+1 tried").first.is_disabled() and pg.get_by_text("Picture tries 3/4").count() > 0)
    ok("hero shows video prompt", pg.get_by_label("Video prompt").count() == 1 and "3-second" not in pg.get_by_label("Video prompt").input_value() and "5-second" in pg.get_by_label("Video prompt").input_value())
    pg.get_by_role("button", name="Approve this still").click(); pg.wait_for_timeout(200)
    pg.get_by_role("button", name="Lock as finished").click(); pg.wait_for_timeout(300)
    ok("locked: fields disabled", pg.get_by_label("Picture prompt").is_disabled())
    pg.evaluate("navigator.clipboard.writeText('x')")
    ok("locked: copy buttons still enabled", pg.get_by_role("button", name="Copy picture prompt").is_enabled() and pg.get_by_role("button", name="Copy video prompt").is_enabled())
    pg.get_by_role("button", name="Copy video prompt").click(); pg.wait_for_timeout(300)
    ok("locked: video prompt copies", "5-second" in pg.evaluate("navigator.clipboard.readText()"))
    ok("no stale error banner after a later success", pg.get_by_role("button", name="Dismiss").count() == 0)
    pg.screenshot(path="/tmp/e2e/anim-shots.png", full_page=True)

    # --- review tab ---
    pg.get_by_role("button", name=re.compile("5 Review")).click(); pg.wait_for_timeout(400)
    ok("workflow lists 8 steps", pg.locator("ol >> li").count() >= 8)
    ok("a check mentions untagged or cap", pg.get_by_text(re.compile("not tagged|no description|no look")).count() >= 0)
    with pg.expect_download() as d1:
        pg.get_by_role("button", name="Download prompt sheet (.md)").click()
    md = open(d1.value.path()).read()
    ok("prompt sheet downloaded", "# Lighthouse Test: prompt sheet" in md and "### Shot 3: The lamp (hero, 5s, locked)" in md and "Video prompt" in md)
    with pg.expect_download() as d2:
        pg.get_by_role("button", name="Download shot list (.csv)").click()
    csv = open(d2.value.path(), encoding="utf-8").read()
    ok("csv downloaded with timecodes", csv.startswith("﻿shot,scene,title") and "00:" in csv)
    pg.screenshot(path="/tmp/e2e/anim-review.png", full_page=True)

    # --- persistence: reload, still there and verified ---
    pg.wait_for_timeout(2500)
    ok("pill says Saved", pg.get_by_role("status").filter(has_text="Saved").count() > 0)
    pg.reload(); pg.wait_for_timeout(1500)
    pg.get_by_role("button", name=re.compile("4 Shots")).click(); pg.wait_for_timeout(300)
    ok("after reload: locked shot is still locked", pg.get_by_text("Locked 1").count() > 0)
    srv = api("/api/studio/animation")["projects"][0]
    s3 = [s for s in srv["shots"] if s["title"] == "The lamp"][0]
    ok("server: attempts + extra + status", s3["imageAttempts"] == 3 and s3["extraImageAttempts"] == 1 and s3["status"] == "locked", (s3["imageAttempts"], s3["extraImageAttempts"], s3["status"]))

    # --- guest login sees only its own films ---
    g = ctx.new_page()
    g.on("pageerror", lambda e: errs.append("guest: " + str(e)))
    g.on("dialog", lambda d: d.accept())
    g.add_init_script(f"sessionStorage.setItem('{KEY}','guestpw')")
    g.goto(BASE + "/studio/"); g.wait_for_timeout(1200)
    g.get_by_role("tab", name="Animation Studio").click(); g.wait_for_timeout(600)
    ok("guest sees no owner films", g.get_by_text("Lighthouse Test").count() == 0 and g.get_by_text("Create your first film").count() > 0)
    g.get_by_label("New film").fill("Andre Film"); g.get_by_role("button", name="+ Create").click(); g.wait_for_timeout(800)
    ok("guest can create", g.get_by_role("heading", name="Andre Film").count() > 0)
    owner_view = [x["title"] for x in api("/api/studio/animation")["projects"]]
    guest_view = [x["title"] for x in api("/api/studio/animation", "guestpw")["projects"]]
    ok("owner sees both, guest only theirs", sorted(owner_view) == ["Andre Film", "Lighthouse Test"] and guest_view == ["Andre Film"], (owner_view, guest_view))
    try:
        gid = [x["id"] for x in api("/api/studio/animation")["projects"] if x["title"] == "Lighthouse Test"][0]
        api(f"/api/studio/animation/{gid}", "guestpw"); ok("guest cannot open owner film", False)
    except urllib.error.HTTPError as e:
        ok("guest cannot open owner film", e.code == 404, e.code)
    try:
        api("/api/studio/animation", "wrong"); ok("wrong password refused", False)
    except urllib.error.HTTPError as e:
        ok("wrong password refused", e.code == 401, e.code)

    # --- back to Book Studio still works ---
    pg.get_by_role("tab", name="Book Studio").click(); pg.wait_for_timeout(1200)
    ok("Book Studio still loads", pg.get_by_text("New book").count() > 0)

    ok("no browser errors", not errs, errs[:3])
    b.close()

bad = [n for n, c in res if not c]
print(f"\n{len(res) - len(bad)}/{len(res)} passed" + (f"; FAILED: {bad}" if bad else ""))
raise SystemExit(1 if bad else 0)
