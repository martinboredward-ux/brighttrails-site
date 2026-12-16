"""Browser test: remembered standard sizes and depth. Start anim-server.mjs first."""
import os
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw
BASE = "http://localhost:8890"
KEY = open("/home/claude/brighttrails-site/studio-app/src/api.ts").read().split('const KEY = "')[1].split('"')[0]
res = []
def ok(name, cond, extra=""):
    res.append(bool(cond)); print(("PASS " if cond else "FAIL ") + name, extra)
d = "/tmp/e2e/sizes"; os.makedirs(d, exist_ok=True)
Image.new("RGB", (941, 1672), (200, 140, 60)).save(f"{d}/room1.png")
for n, c in [("girl", (60, 120, 200, 255)), ("boy", (200, 60, 60, 255))]:
    im = Image.new("RGBA", (146, 415), (0, 0, 0, 0)); ImageDraw.Draw(im).rectangle([30, 20, 116, 410], fill=c); im.save(f"{d}/{n}.png")
with sync_playwright() as pw:
    b = pw.chromium.launch(); ctx = b.new_context(viewport={"width": 1100, "height": 1400}); pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.add_init_script(f"sessionStorage.setItem('{KEY}','test')")
    pg.goto(BASE + "/studio/"); pg.wait_for_timeout(1500)
    pg.get_by_role("tab", name="Animation Studio").click(); pg.wait_for_timeout(500)
    pg.get_by_label("New film").fill("Sizes Test"); pg.get_by_role("button", name="+ Create").click(); pg.wait_for_timeout(800)
    pg.get_by_role("button", name="5 Make the film").click(); pg.wait_for_timeout(300)
    pg.get_by_label("Choose room picture").set_input_files(f"{d}/room1.png")
    pg.get_by_label("Choose cut-outs").set_input_files([f"{d}/girl.png", f"{d}/boy.png"]); pg.wait_for_timeout(500)
    num = lambda label: float(pg.get_by_label(f"{label} (type a number)", exact=True).input_value())
    setn = lambda label, v: (pg.get_by_label(f"{label} (type a number)", exact=True).fill(str(v)), pg.wait_for_timeout(150))
    pg.get_by_role("button", name="+ Put girl.png in the scene").click(); pg.wait_for_timeout(200)
    ok("a new character starts at the usual default size", abs(num("Size (height)") - 0.22) < 0.001, num("Size (height)"))
    ok("standard size shows as not set", pg.get_by_text("Standard size for girl.png: not set").count() == 1)
    setn("Size (height)", 0.28)
    pg.get_by_role("button", name="Remember this size").click(); pg.wait_for_timeout(200)
    ok("remembered size is shown", pg.get_by_text("Standard size for girl.png: 0.28").count() == 1)
    # a second scene: she arrives at her standard size
    pg.get_by_role("button", name="+ New empty scene").click(); pg.wait_for_timeout(300)
    pg.get_by_label("Choose room picture").set_input_files(f"{d}/room1.png"); pg.wait_for_timeout(300)
    pg.get_by_role("button", name="+ Put girl.png in the scene").click(); pg.wait_for_timeout(200)
    ok("in a new scene she arrives at her remembered size", abs(num("Size (height)") - 0.28) < 0.001, num("Size (height)"))
    pg.get_by_role("button", name="+ Put boy.png in the scene").click(); pg.wait_for_timeout(200)
    ok("a character with no remembered size gets the default", abs(num("Size (height)") - 0.22) < 0.001)
    # change her size in scene 2 and push it to every scene
    pg.get_by_role("button", name="girl.png", exact=True).first.click(); pg.wait_for_timeout(150)
    setn("Size (height)", 0.3)
    pg.get_by_role("button", name="Use this size in every scene").click(); pg.wait_for_timeout(200)
    ok("standard size updated by 'every scene'", pg.get_by_text("Standard size for girl.png: 0.3").count() == 1)
    pg.get_by_role("button", name="Scene 1", exact=True).first.click(); pg.wait_for_timeout(300)
    pg.get_by_role("button", name="girl.png", exact=True).first.click(); pg.wait_for_timeout(150)
    ok("scene 1's girl changed to 0.3 too", abs(num("Size (height)") - 0.3) < 0.001, num("Size (height)"))
    # depth
    ok("depth is off by default, no horizon line", pg.get_by_test_id("film-horizon").count() == 0)
    setn("Up and down (feet)", 0.6); setn("Size (height)", 0.25)
    setn("Up and down (feet)", 0.4)
    ok("with depth off, moving up does not change size", abs(num("Size (height)") - 0.25) < 0.001, num("Size (height)"))
    pg.get_by_label("Depth: shrink a character").check(); pg.wait_for_timeout(200)
    ok("horizon line shows when depth is on", pg.get_by_test_id("film-horizon").count() == 1)
    ok("horizon slider appears at 0.2", abs(num("Horizon (where the ground ends)") - 0.2) < 0.001)
    setn("Up and down (feet)", 0.6)  # depth on: 0.4 -> 0.6 grows by (0.4/0.2)
    s1 = num("Size (height)")
    ok("depth on: moving down makes her bigger by the ratio", abs(s1 - 0.25 * (0.4 / 0.2)) < 0.01, s1)
    setn("Up and down (feet)", 0.4)
    ok("and back up returns her size", abs(num("Size (height)") - 0.25) < 0.01, num("Size (height)"))
    setn("Size (height)", 0.2)
    ok("typing a size still wins", abs(num("Size (height)") - 0.2) < 0.001 and abs(num("Up and down (feet)") - 0.4) < 0.001)
    # drag in the preview resizes too
    pv = pg.get_by_label("Film preview"); pv.scroll_into_view_if_needed(); box = pv.bounding_box()
    at = lambda fx, fy: (box["x"] + box["width"] * fx, box["y"] + box["height"] * fy)
    before = num("Size (height)")
    pg.mouse.click(*at(0.5, 0.8)); pg.wait_for_timeout(200)   # click empty spot: feet to (0.5, 0.8)
    after = num("Size (height)")
    ok("clicking a lower spot with depth on makes her bigger", after > before * 1.5, (before, after))
    # backup keeps remembered sizes
    with pg.expect_download() as dl:
        pg.get_by_role("button", name="Save a backup file").click()
    path = dl.value.path()
    import zipfile, json
    j = json.loads(zipfile.ZipFile(path).read("film.json"))
    ok("backup file holds the standard sizes", abs(j.get("sizes", {}).get("girl.png", 0) - 0.3) < 0.001, j.get("sizes"))
    ok("backup file holds depth settings", any(sc["settings"].get("depth") for sc in j["scenes"]))
    ok("page errors", not errs, errs[:3])
    b.close()
print(f"{sum(res)}/{len(res)} passed")
