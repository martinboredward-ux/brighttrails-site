"""Browser test: captions, copy characters from the previous scene, record a range of scenes. Start anim-server.mjs first."""
import os, subprocess, json
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw
BASE = "http://localhost:8890"
KEY = open("/home/claude/brighttrails-site/studio-app/src/api.ts").read().split('const KEY = "')[1].split('"')[0]
res = []
def ok(name, cond, extra=""):
    res.append(bool(cond)); print(("PASS " if cond else "FAIL ") + name, extra)
d = "/tmp/e2e/caps"; os.makedirs(d, exist_ok=True)
Image.new("RGB", (941, 1672), (200, 140, 60)).save(f"{d}/room1.png")
im = Image.new("RGBA", (146, 415), (0, 0, 0, 0)); ImageDraw.Draw(im).rectangle([30, 20, 116, 410], fill=(60, 120, 200, 255)); im.save(f"{d}/girl.png")
white_in = """([y0, y1]) => { const c = document.querySelector('canvas[aria-label="Film preview"]'); const g = c.getContext('2d'); const a = Math.round(c.height*y0), b = Math.round(c.height*y1); const dt = g.getImageData(0, a, c.width, Math.max(1, b-a)).data; let n = 0; for (let i = 0; i < dt.length; i += 4) if (dt[i] > 240 && dt[i+1] > 240 && dt[i+2] > 240) n++; return n; }"""
with sync_playwright() as pw:
    b = pw.chromium.launch(); ctx = b.new_context(viewport={"width": 1200, "height": 1500}, accept_downloads=True); pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.add_init_script(f"sessionStorage.setItem('{KEY}','test')")
    pg.goto(BASE + "/studio/"); pg.wait_for_timeout(1500)
    pg.get_by_role("tab", name="Animation Studio").click(); pg.wait_for_timeout(500)
    pg.get_by_label("New film").fill("Caps Test"); pg.get_by_role("button", name="+ Create").click(); pg.wait_for_timeout(800)
    pg.get_by_role("button", name="5 Make the film").click(); pg.wait_for_timeout(300)
    pg.get_by_label("Choose room picture").set_input_files(f"{d}/room1.png")
    pg.get_by_label("Choose cut-outs").set_input_files([f"{d}/girl.png"]); pg.wait_for_timeout(500)
    pg.get_by_role("button", name="+ Put girl.png in the scene").click(); pg.wait_for_timeout(200)
    pg.get_by_label("Length (type a number)", exact=True).fill("2"); pg.wait_for_timeout(150)
    # --- captions ---
    ok("no caption button problems: Add a caption exists", pg.get_by_role("button", name="+ Add a caption").count() == 1)
    pg.get_by_role("button", name="+ Add a caption").click(); pg.wait_for_timeout(150)
    pg.get_by_label("Caption 1 text").fill("Theo found a blue button!"); pg.wait_for_timeout(150)
    ok("new caption starts at 0 and lasts about 2 s (held to the film length)", float(pg.get_by_label("Caption 1 starts (seconds)").input_value()) == 0 and float(pg.get_by_label("Caption 1 ends (seconds)").input_value()) == 2)
    pv = pg.get_by_label("Film preview"); pv.scroll_into_view_if_needed()
    pg.get_by_label("Time", exact=True).evaluate("(el) => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, '1'); el.dispatchEvent(new Event('input', { bubbles: true })); }"); pg.wait_for_timeout(250)
    above = pg.evaluate(white_in, [0.5, 0.78]); below = pg.evaluate(white_in, [0.8, 1.0])
    ok("caption text is drawn in the preview, above the phone zone", above > 30, above)
    ok("nothing white in the bottom fifth", below == 0, below)
    pg.get_by_label("Caption 1 ends (seconds)").fill("0.5"); pg.wait_for_timeout(250)
    ok("after its end time the caption is gone", pg.evaluate(white_in, [0.5, 0.78]) == 0)
    pg.get_by_label("Caption 1 ends (seconds)").fill("2"); pg.wait_for_timeout(250)
    ok("and back again", pg.evaluate(white_in, [0.5, 0.78]) > 30)
    # --- more scenes, copy characters ---
    pg.get_by_role("button", name="+ New empty scene").click(); pg.wait_for_timeout(300)
    pg.get_by_label("Choose room picture").set_input_files(f"{d}/room1.png"); pg.wait_for_timeout(300)
    pg.get_by_label("Length (type a number)", exact=True).fill("2"); pg.wait_for_timeout(150)
    ok("copy button offers 1 character from Scene 1", pg.get_by_role("button", name="Copy 1 character from “Scene 1”").count() == 1)
    pg.get_by_role("button", name="Copy 1 character from “Scene 1”").click(); pg.wait_for_timeout(250)
    ok("the character is now in scene 2", pg.get_by_role("button", name="girl.png", exact=True).count() >= 1 and pg.get_by_text("None yet.").count() == 0)
    ok("and the copy button is gone (nothing new to copy)", pg.get_by_role("button", name="Copy 1 character from “Scene 1”").count() == 0)
    ok("scene 2 has no captions (they belong to scene 1)", pg.get_by_label("Caption 1 text").count() == 0)
    pg.get_by_role("button", name="+ New empty scene").click(); pg.wait_for_timeout(300)
    pg.get_by_label("Choose room picture").set_input_files(f"{d}/room1.png"); pg.wait_for_timeout(300)
    pg.get_by_label("Length (type a number)", exact=True).fill("2"); pg.wait_for_timeout(150)
    # --- range ---
    ok("range pickers show with 3 scenes", pg.get_by_label("First scene to record").count() == 1 and pg.get_by_label("Last scene to record").count() == 1)
    pg.get_by_label("First scene to record").select_option("1"); pg.get_by_label("Last scene to record").select_option("2"); pg.wait_for_timeout(200)
    btn = pg.get_by_role("button", name="Record scenes 1 to 2 as one video", exact=False)
    ok("button names the range and shows the joined length", btn.count() == 1 and "(3.5s)" in btn.inner_text(), btn.inner_text() if btn.count() else "")
    with pg.expect_download(timeout=120000) as dl:
        btn.click()
    path = dl.value.path(); name = dl.value.suggested_filename
    ok("file is named for the range", "scenes-1-to-2" in name and name.endswith(".mp4"), name)
    info = json.loads(subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v", "-count_frames", "-show_entries", "stream=nb_read_frames,r_frame_rate", "-of", "json", path], capture_output=True, text=True).stdout)["streams"][0]
    ok("it holds exactly scenes 1 and 2 joined (48+48-12 = 84 frames at 24)", int(info["nb_read_frames"]) == 84 and info["r_frame_rate"] == "24/1", info)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", "1.0", "-i", path, "-frames:v", "1", f"{d}/f.png"])
    fr = Image.open(f"{d}/f.png").convert("RGB"); W, H = fr.size
    def whites(y0, y1):
        return sum(1 for y in range(int(H*y0), int(H*y1), 3) for x in range(0, W, 3) if min(fr.getpixel((x, y))) > 240)
    ok("the caption is burned into the recorded video", whites(0.5, 0.78) > 200, whites(0.5, 0.78))
    ok("and nothing is in the bottom fifth", whites(0.8, 1.0) == 0)
    ok("page errors", not errs, errs[:3])
    b.close()
print(f"{sum(res)}/{len(res)} passed")
