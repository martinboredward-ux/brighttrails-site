"""Browser test: the video AI pack zip (start/end pictures, prompt, notes). Start anim-server.mjs first."""
import os, zipfile, io
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw
BASE = "http://localhost:8890"
KEY = open("/home/claude/brighttrails-site/studio-app/src/api.ts").read().split('const KEY = "')[1].split('"')[0]
res = []
def ok(name, cond, extra=""):
    res.append(bool(cond)); print(("PASS " if cond else "FAIL ") + name, extra)
d = "/tmp/e2e/pack"; os.makedirs(d, exist_ok=True)
Image.new("RGB", (941, 1672), (200, 140, 60)).save(f"{d}/room1.png")
im = Image.new("RGBA", (146, 415), (0, 0, 0, 0)); ImageDraw.Draw(im).rectangle([30, 20, 116, 410], fill=(200, 40, 40, 255)); im.save(f"{d}/Mika_Reyes_walking_11.png")
with sync_playwright() as pw:
    b = pw.chromium.launch(); ctx = b.new_context(viewport={"width": 1200, "height": 1200}, accept_downloads=True); pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
    pg.add_init_script(f"sessionStorage.setItem('{KEY}','test')")
    pg.goto(BASE + "/studio/"); pg.wait_for_timeout(1500)
    pg.get_by_role("tab", name="Animation Studio").click(); pg.wait_for_timeout(500)
    pg.get_by_label("New film").fill("Pack Test"); pg.get_by_role("button", name="+ Create").click(); pg.wait_for_timeout(800)
    pg.get_by_role("button", name="5 Make the film").click(); pg.wait_for_timeout(300)
    card = pg.get_by_test_id("video-pack")
    ok("pack button is off until there is a room", card.get_by_role("button", name="Make the pack for this scene").is_disabled())
    pg.get_by_label("Choose room picture").set_input_files(f"{d}/room1.png")
    pg.get_by_label("Choose cut-outs").set_input_files([f"{d}/Mika_Reyes_walking_11.png"]); pg.wait_for_timeout(600)
    pg.get_by_role("button", name="+ Put Mika_Reyes_walking_11.png in the scene").click(); pg.wait_for_timeout(300)
    ok("one scene: no 'all scenes' button", card.get_by_role("button", name=" scenes").count() == 0)
    with pg.expect_download(timeout=30000) as dl:
        card.get_by_role("button", name="Make the pack for this scene").click()
    path = dl.value.path(); z = zipfile.ZipFile(path); names = z.namelist(); print(names)
    ok("file name ends with video-ai-pack.zip", dl.value.suggested_filename.endswith("video-ai-pack.zip"), dl.value.suggested_filename)
    ok("README, all-prompts and a scene folder", "README.txt" in names and "all-prompts.txt" in names and any(n.endswith("/start.png") for n in names))
    start = [n for n in names if n.endswith("/start.png")][0]; end = start.replace("start", "end")
    s = Image.open(io.BytesIO(z.read(start))); e = Image.open(io.BytesIO(z.read(end)))
    ok("start and end pictures are 1080x1920", s.size == (1080, 1920) and e.size == (1080, 1920), (s.size, e.size))
    ok("the pictures show the room (orange) and the character (red)", s.convert("RGB").getpixel((50, 50)) != (27, 27, 27) and any(s.convert("RGB").getpixel((x, y))[0] > 150 and s.convert("RGB").getpixel((x, y))[1] < 80 for x in range(300, 800, 20) for y in range(900, 1700, 20)))
    prompt = z.read(start.replace("start.png", "prompt.txt")).decode()
    ok("prompt names the character in plain words", "Mika Reyes walking" in prompt and "9:16" in prompt, prompt[:90])
    ok("notes file exists", start.replace("start.png", "notes.txt") in names)
    ok("no page errors", not errs, errs[:3])
    b.close()
print(f"{sum(res)}/{len(res)} passed")
