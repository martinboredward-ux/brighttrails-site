"""Browser test: guide grid on the preview, drag a character, type numbers, space out evenly. Start anim-server.mjs first."""
import os
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw
BASE = "http://localhost:8890"
KEY = open("/home/claude/brighttrails-site/studio-app/src/api.ts").read().split('const KEY = "')[1].split('"')[0]
res = []
def ok(name, cond, extra=""):
    res.append(bool(cond)); print(("PASS " if cond else "FAIL ") + name, extra)
d = "/tmp/e2e/guide"; os.makedirs(d, exist_ok=True)
Image.new("RGB", (941, 1672), (200, 140, 60)).save(f"{d}/room1.png")
im = Image.new("RGBA", (146, 415), (0, 0, 0, 0)); ImageDraw.Draw(im).rectangle([30, 20, 116, 410], fill=(60, 120, 200, 255)); im.save(f"{d}/girl.png")
im = Image.new("RGBA", (146, 415), (0, 0, 0, 0)); ImageDraw.Draw(im).rectangle([30, 20, 116, 410], fill=(200, 60, 60, 255)); im.save(f"{d}/boy.png")
with sync_playwright() as pw:
    b = pw.chromium.launch(); ctx = b.new_context(viewport={"width": 1100, "height": 1300}); pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.add_init_script(f"sessionStorage.setItem('{KEY}','test')")
    pg.goto(BASE + "/studio/"); pg.wait_for_timeout(1500)
    pg.get_by_role("tab", name="Animation Studio").click(); pg.wait_for_timeout(500)
    pg.get_by_label("New film").fill("Guide Test"); pg.get_by_role("button", name="+ Create").click(); pg.wait_for_timeout(800)
    pg.get_by_role("button", name="5 Make the film").click(); pg.wait_for_timeout(300)
    pg.get_by_label("Choose room picture").set_input_files(f"{d}/room1.png")
    pg.get_by_label("Choose cut-outs").set_input_files([f"{d}/girl.png", f"{d}/boy.png"]); pg.wait_for_timeout(500)
    pv = pg.get_by_label("Film preview"); pv.scroll_into_view_if_needed(); pg.wait_for_timeout(200)
    box = pv.bounding_box()
    at = lambda fx, fy: (box["x"] + box["width"] * fx, box["y"] + box["height"] * fy)
    num = lambda label: float(pg.get_by_label(f"{label} (type a number)", exact=True).input_value())
    ok("guide grid is shown by default", pg.get_by_test_id("film-guide").count() == 1)
    ok("guide has the phone-caption warning", pg.get_by_text("phone buttons and captions cover this").count() == 1)
    pg.get_by_role("button", name="+ Put girl.png in the scene").click(); pg.wait_for_timeout(200)
    pg.mouse.click(*at(0.2, 0.7)); pg.wait_for_timeout(200)
    ok("click on empty spot moves the picked character there", abs(num("Left to right") - 0.2) < 0.02 and abs(num("Up and down (feet)") - 0.7) < 0.02, (num("Left to right"), num("Up and down (feet)")))
    ok("guide marks her feet with her numbers", pg.get_by_test_id("film-guide").get_by_text("girl 0.2, 0.7").count() == 1 or pg.get_by_test_id("film-guide").get_by_text("girl 0.2, 0.7", exact=False).count() >= 1)
    pg.get_by_role("button", name="+ Put boy.png in the scene").click(); pg.wait_for_timeout(200)
    pg.mouse.click(*at(0.8, 0.7)); pg.wait_for_timeout(200)
    ok("second character placed", abs(num("Left to right") - 0.8) < 0.02, num("Left to right"))
    # drag the first character (grab her body, not her feet) 0.1 to the right
    pg.mouse.move(*at(0.2, 0.62)); pg.mouse.down(); pg.mouse.move(*at(0.25, 0.62), steps=3); pg.mouse.move(*at(0.3, 0.62), steps=3); pg.mouse.up(); pg.wait_for_timeout(200)
    ok("dragging picks the character under the pointer and moves it", abs(num("Left to right") - 0.3) < 0.02 and abs(num("Up and down (feet)") - 0.7) < 0.02, (num("Left to right"), num("Up and down (feet)")))
    ok("dragging leaves the other character alone", pg.get_by_test_id("film-guide").get_by_text("boy 0.8, 0.7").count() >= 1)
    # type numbers
    pg.get_by_label("Left to right (type a number)", exact=True).fill("0.55"); pg.wait_for_timeout(200)
    ok("typing a number moves the character", abs(num("Left to right") - 0.55) < 0.001 and pg.get_by_test_id("film-guide").get_by_text("girl 0.55, 0.7").count() >= 1)
    pg.get_by_label("Size (height) (type a number)", exact=True).fill("0.27"); pg.wait_for_timeout(200)
    ok("typing a size works", abs(num("Size (height)") - 0.27) < 0.001)
    pg.get_by_label("Size (height) (type a number)", exact=True).fill("5"); pg.wait_for_timeout(200)
    ok("a number too big is held to the slider's limit (0.8)", abs(num("Size (height)") - 0.8) < 0.001, num("Size (height)"))
    # spread out evenly
    pg.get_by_role("button", name="Space everyone out evenly (left to right)").click(); pg.wait_for_timeout(200)
    g = pg.get_by_test_id("film-guide")
    ok("spread out: 0.16 and 0.84, order kept, heights kept", g.get_by_text("girl 0.16, 0.7").count() >= 1 and g.get_by_text("boy 0.84, 0.7").count() >= 1)
    # the guide is not in the picture
    c = pg.evaluate("""() => { const c = document.querySelector('canvas[aria-label="Film preview"]'); const d = c.getContext('2d').getImageData(Math.round(c.width*0.5), Math.round(c.height*0.1), 1, 1).data; return [d[0],d[1],d[2]]; }""")
    ok("the guide is only on top of the preview, not drawn into the film", c[0] > 150 and c[2] < 110, c)
    pg.get_by_label("Show guide", exact=False).uncheck(); pg.wait_for_timeout(150)
    ok("guide can be hidden", pg.get_by_test_id("film-guide").count() == 0)
    ok("page errors", not errs, errs[:3])
    b.close()
print(f"{sum(res)}/{len(res)} passed")
