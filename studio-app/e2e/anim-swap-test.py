"""Browser test: thumbnails, 'used in' badges, search, 'In this scene' tab, and Swap picture (this scene / every scene). Start anim-server.mjs first."""
import os
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw
BASE = "http://localhost:8890"
KEY = open("/home/claude/brighttrails-site/studio-app/src/api.ts").read().split('const KEY = "')[1].split('"')[0]
res = []
def ok(name, cond, extra=""):
    res.append(bool(cond)); print(("PASS " if cond else "FAIL ") + name, extra)
d = "/tmp/e2e/swap"; os.makedirs(d, exist_ok=True)
Image.new("RGB", (941, 1672), (200, 140, 60)).save(f"{d}/room1.png")
for n, c in [("mika-star", (200, 40, 40)), ("mika-clean", (40, 160, 60)), ("jun", (60, 80, 200))]:
    im = Image.new("RGBA", (146, 415), (0, 0, 0, 0)); ImageDraw.Draw(im).rectangle([30, 20, 116, 410], fill=c + (255,)); im.save(f"{d}/{n}.png")
with sync_playwright() as pw:
    b = pw.chromium.launch(); ctx = b.new_context(viewport={"width": 1200, "height": 1200}); pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
    pg.add_init_script(f"sessionStorage.setItem('{KEY}','test')")
    pg.goto(BASE + "/studio/"); pg.wait_for_timeout(1500)
    pg.get_by_role("tab", name="Animation Studio").click(); pg.wait_for_timeout(500)
    pg.get_by_label("New film").fill("Swap Test"); pg.get_by_role("button", name="+ Create").click(); pg.wait_for_timeout(800)
    pg.get_by_role("button", name="5 Make the film").click(); pg.wait_for_timeout(300)
    pg.get_by_label("Choose room picture").set_input_files(f"{d}/room1.png")
    pg.get_by_label("Choose cut-outs").set_input_files([f"{d}/mika-star.png", f"{d}/mika-clean.png", f"{d}/jun.png"]); pg.wait_for_timeout(700)
    lst = pg.get_by_test_id("cutout-list")
    # open the Other tab so every picture shows
    lst.get_by_role("button", name="Other cut-outs (3)").click(); pg.wait_for_timeout(200)
    ok("every cut-out shows a thumbnail", lst.locator("img").count() == 3, lst.locator("img").count())
    ok("unused pictures say so", lst.get_by_test_id("used-badge").filter(has_text="not used yet").count() == 3)
    pg.get_by_role("button", name="+ Put mika-star.png in the scene").click(); pg.wait_for_timeout(200)
    pg.get_by_role("button", name="+ Put jun.png in the scene").click(); pg.wait_for_timeout(200)
    ok("pictures in the scene are marked", lst.get_by_test_id("used-badge").filter(has_text="in this scene").count() == 2)
    ok("In this scene tab counts them", lst.get_by_role("button", name="In this scene (2)").count() == 1)
    lst.get_by_role("button", name="In this scene (2)").click(); pg.wait_for_timeout(150)
    ok("In this scene tab lists only those", lst.get_by_role("button", name="+ Put mika-star.png in the scene").count() == 1 and lst.get_by_role("button", name="+ Put mika-clean.png in the scene").count() == 0)
    # search
    pg.get_by_label("Search cut-outs").fill("CLEAN"); pg.wait_for_timeout(150)
    ok("search finds a picture in any tab, ignoring case", lst.get_by_role("button", name="+ Put mika-clean.png in the scene").count() == 1 and lst.get_by_role("button", name="+ Put jun.png in the scene").count() == 0)
    pg.get_by_label("Search cut-outs").fill("zzz"); pg.wait_for_timeout(150)
    ok("search with no match says so", pg.get_by_text("No picture matches that.").count() >= 1)
    pg.get_by_label("Search cut-outs").fill("")
    # second scene with the star Mika
    pg.get_by_role("button", name="Copy this scene").click(); pg.wait_for_timeout(400)
    ok("the copy is the current scene", pg.get_by_role("button", name="Scene 1 copy", exact=True).first.get_attribute("aria-pressed") == "true")
    lst.get_by_role("button", name="Other cut-outs (3)").click(); pg.wait_for_timeout(150)
    ok("another scene shows where else a picture is used", lst.get_by_test_id("used-badge").filter(has_text="in this scene").count() == 2)
    # swap in this scene only
    pg.get_by_role("button", name="mika-star.png", exact=True).last.click(); pg.wait_for_timeout(150)
    pg.get_by_label("Left to right (type a number)", exact=True).fill("0.33"); pg.wait_for_timeout(150)
    pg.get_by_label("Size (height) (type a number)", exact=True).fill("0.31"); pg.wait_for_timeout(150)
    pg.get_by_role("button", name="Swap picture…").click(); pg.wait_for_timeout(150)
    ok("swap panel lists the other pictures only", pg.get_by_test_id("swap").get_by_role("button", name="Use mika-clean.png").count() == 1 and pg.get_by_test_id("swap").get_by_role("button", name="Use mika-star.png").count() == 0)
    ok("the 'everywhere' choice names the other scene count", "1 other scene" in pg.get_by_test_id("swap").inner_text())
    pg.get_by_test_id("swap").get_by_role("button", name="Use mika-clean.png").click(); pg.wait_for_timeout(250)
    ok("the character now uses the new picture", pg.get_by_role("button", name="mika-clean.png", exact=True).count() == 1 and pg.get_by_role("button", name="mika-star.png", exact=True).count() == 0)
    ok("place and size are kept", pg.get_by_label("Left to right (type a number)", exact=True).input_value() == "0.33" and pg.get_by_label("Size (height) (type a number)", exact=True).input_value() == "0.31", (pg.get_by_label("Left to right (type a number)", exact=True).input_value(), pg.get_by_label("Size (height) (type a number)", exact=True).input_value()))
    pg.get_by_role("button", name="Scene 1", exact=True).first.click(); pg.wait_for_timeout(250)
    ok("the other scene was not changed", pg.get_by_role("button", name="mika-star.png", exact=True).count() == 1)
    # swap in every scene
    pg.get_by_role("button", name="mika-star.png", exact=True).last.click(); pg.wait_for_timeout(150)
    pg.get_by_role("button", name="Swap picture…").click(); pg.wait_for_timeout(150)
    sw = pg.get_by_test_id("swap")
    ok("no other scene uses the star one now, so 'everywhere' is off", sw.get_by_role("checkbox").is_disabled())
    sw.get_by_role("button", name="Use mika-clean.png").click(); pg.wait_for_timeout(250)
    lst.get_by_role("button", name="Other cut-outs (3)").click(); pg.wait_for_timeout(150)
    ok("the old picture is now unused", lst.get_by_test_id("used-badge").filter(has_text="not used yet").count() == 1)
    ok("no page errors", not errs, errs[:3])
    b.close()
print(f"{sum(res)}/{len(res)} passed")
