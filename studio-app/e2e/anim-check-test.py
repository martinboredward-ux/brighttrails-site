"""Browser test: title card scene and the Check my scene panel. Start anim-server.mjs first."""
import os
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw
BASE = "http://localhost:8890"
KEY = open("/home/claude/brighttrails-site/studio-app/src/api.ts").read().split('const KEY = "')[1].split('"')[0]
res = []
def ok(name, cond, extra=""):
    res.append(bool(cond)); print(("PASS " if cond else "FAIL ") + name, extra)
d = "/tmp/e2e/check"; os.makedirs(d, exist_ok=True)
Image.new("RGB", (941, 1672), (200, 140, 60)).save(f"{d}/room1.png")
for n, c in [("girl", (60, 120, 200, 255)), ("boy", (200, 60, 60, 255))]:
    im = Image.new("RGBA", (146, 415), (0, 0, 0, 0)); ImageDraw.Draw(im).rectangle([30, 20, 116, 410], fill=c); im.save(f"{d}/{n}.png")
with sync_playwright() as pw:
    b = pw.chromium.launch(); ctx = b.new_context(viewport={"width": 1200, "height": 1500}); pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.add_init_script(f"sessionStorage.setItem('{KEY}','test')")
    pg.goto(BASE + "/studio/"); pg.wait_for_timeout(1500)
    pg.get_by_role("tab", name="Animation Studio").click(); pg.wait_for_timeout(500)
    pg.get_by_label("New film").fill("Check Test"); pg.get_by_role("button", name="+ Create").click(); pg.wait_for_timeout(800)
    pg.get_by_role("button", name="5 Make the film").click(); pg.wait_for_timeout(300)
    panel = pg.get_by_test_id("scene-check")
    ok("empty scene: panel says no room and no characters", "No room picture yet." in panel.inner_text() and "No characters in this scene yet." in panel.inner_text())
    pg.get_by_label("Choose room picture").set_input_files(f"{d}/room1.png")
    pg.get_by_label("Choose cut-outs").set_input_files([f"{d}/girl.png", f"{d}/boy.png"]); pg.wait_for_timeout(500)
    pg.get_by_role("button", name="+ Put girl.png in the scene").click(); pg.wait_for_timeout(200)
    pg.get_by_label("Left to right (type a number)", exact=True).fill("0.3"); pg.get_by_label("Up and down (feet) (type a number)", exact=True).fill("0.7"); pg.wait_for_timeout(200)
    ok("good scene: looks good", "looks good" in panel.inner_text(), panel.inner_text())
    pg.get_by_label("Up and down (feet) (type a number)", exact=True).fill("0.9"); pg.wait_for_timeout(200)
    ok("feet in the bottom fifth are flagged", "bottom fifth" in panel.inner_text() and "girl:" in panel.inner_text(), panel.inner_text())
    pg.get_by_label("Up and down (feet) (type a number)", exact=True).fill("0.7"); pg.wait_for_timeout(200)
    pg.get_by_role("button", name="+ Put boy.png in the scene").click(); pg.wait_for_timeout(200)
    pg.get_by_label("Left to right (type a number)", exact=True).fill("0.32"); pg.get_by_label("Up and down (feet) (type a number)", exact=True).fill("0.72"); pg.wait_for_timeout(200)
    ok("two characters on top of each other are flagged", "overlap" in panel.inner_text(), panel.inner_text())
    # title card
    pg.get_by_role("button", name="+ Add a title card at the end").click(); pg.wait_for_timeout(800)
    ok("title card scene added, last and selected", pg.get_by_role("button", name="Title card", exact=True).get_attribute("aria-pressed") == "true")
    ok("it has its own background picture", pg.get_by_text("Room: title-card-background.png").count() == 1)
    ok("it has a caption ready", pg.get_by_label("Caption 1 text").input_value().startswith("Find the book"), pg.get_by_label("Caption 1 text").input_value())
    ok("it is 4 seconds long", float(pg.get_by_label("Length (type a number)", exact=True).input_value()) == 4)
    ok("the checker notes the card has no characters yet", "No characters in this scene yet." in panel.inner_text())
    ok("it lists scene 1 as having something to look at", "Scene 1" in panel.inner_text() and "(1)" in panel.inner_text(), panel.inner_text())
    panel.get_by_role("button", name="Scene 1").click(); pg.wait_for_timeout(300)
    ok("clicking that scene name jumps to it", pg.get_by_role("button", name="Scene 1", exact=True).get_attribute("aria-pressed") == "true")
    ok("page errors", not errs, errs[:3])
    b.close()
print(f"{sum(res)}/{len(res)} passed")
