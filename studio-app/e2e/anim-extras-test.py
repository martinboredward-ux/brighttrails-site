"""Browser test: foreground picture (draws over characters), backup file save/open, record all scenes as one video. Start anim-server.mjs first."""
import os, subprocess, json
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw
BASE = "http://localhost:8890"
KEY = open("/home/claude/brighttrails-site/studio-app/src/api.ts").read().split('const KEY = "')[1].split('"')[0]
res = []
def setrange(pg, label, v):
    pg.get_by_label(label, exact=True).evaluate("(el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); }", str(v))
    pg.wait_for_timeout(150)
def ok(name, cond, extra=""):
    res.append(bool(cond)); print(("PASS " if cond else "FAIL ") + name, extra)
d = "/tmp/e2e/extras"; os.makedirs(d, exist_ok=True)
Image.new("RGB", (941, 1672), (200, 140, 60)).save(f"{d}/room1.png")
Image.new("RGB", (941, 1672), (60, 160, 90)).save(f"{d}/room2.png")
im = Image.new("RGBA", (146, 415), (0, 0, 0, 0)); ImageDraw.Draw(im).rectangle([30, 20, 116, 410], fill=(60, 120, 200, 255)); im.save(f"{d}/girl.png")
fg = Image.new("RGBA", (941, 1672), (0, 0, 0, 0)); ImageDraw.Draw(fg).rectangle([383, 1220, 558, 1464], fill=(255, 0, 255, 255)); fg.save(f"{d}/table_front.png")
with sync_playwright() as pw:
    b = pw.chromium.launch(); ctx = b.new_context(viewport={"width": 1100, "height": 1200}, accept_downloads=True); pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
    pg.on("dialog", lambda x: x.accept())
    pg.add_init_script(f"sessionStorage.setItem('{KEY}','test')")
    pg.goto(BASE + "/studio/"); pg.wait_for_timeout(1500)
    pg.get_by_role("tab", name="Animation Studio").click(); pg.wait_for_timeout(500)
    pg.get_by_label("New film").fill("Extras Test"); pg.get_by_role("button", name="+ Create").click(); pg.wait_for_timeout(800)
    pg.get_by_role("button", name="5 Make the film").click(); pg.wait_for_timeout(300)
    pg.get_by_label("Choose room picture").set_input_files(f"{d}/room1.png")
    pg.get_by_label("Choose cut-outs").set_input_files([f"{d}/girl.png"]); pg.wait_for_timeout(500)
    pg.get_by_role("button", name="+ Put girl.png in the scene").click(); pg.wait_for_timeout(300)
    pix = lambda fx, fy: pg.evaluate("""([fx,fy]) => { const c = document.querySelector('canvas[aria-label="Film preview"]'); const d = c.getContext('2d').getImageData(Math.round(c.width*fx), Math.round(c.height*fy), 1, 1).data; return [d[0],d[1],d[2]]; }""", [fx, fy])
    ok("before foreground: sprite pixel is blue", pix(0.5, 0.79)[2] > 150 and pix(0.5, 0.79)[0] < 120, pix(0.5, 0.79))
    pg.get_by_label("Choose foreground picture").set_input_files(f"{d}/table_front.png"); pg.wait_for_timeout(500)
    ok("foreground name shown", pg.get_by_text("In front: table_front.png").count() == 1)
    p1 = pix(0.5, 0.79); ok("foreground draws OVER the character (magenta)", p1[0] > 200 and p1[1] < 60 and p1[2] > 200, p1)
    p2 = pix(0.5, 0.66); ok("above the foreground the character is still blue", p2[2] > 150 and p2[0] < 120, p2)
    p3 = pix(0.1, 0.1); ok("rest of the room unchanged", p3[0] > 150 and p3[1] > 100 and p3[2] < 100, p3)
    # --- scene 2 with its own room, then a backup ---
    pg.get_by_role("button", name="+ New empty scene").click(); pg.wait_for_timeout(300)
    ok("a new scene has no foreground", pg.get_by_text("Choose a foreground picture (optional)").count() == 1)
    pg.get_by_label("Choose room picture").set_input_files(f"{d}/room2.png"); pg.wait_for_timeout(300)
    pg.get_by_label("Length", exact=True).fill("1"); pg.wait_for_timeout(100)
    pg.get_by_role("button", name="Scene 1", exact=True).first.click(); pg.wait_for_timeout(300)
    pg.get_by_label("Length", exact=True).fill("1"); pg.wait_for_timeout(100)
    ok("record-all button shows the joined length with the default fade (1.5 s)", pg.get_by_role("button", name="Record all 2 scenes as one video (1.5s)").count() == 1)
    setrange(pg, "Fade between scenes", 0)
    ok("fade 0: hard cut, 2 s", pg.get_by_role("button", name="Record all 2 scenes as one video (2s)").count() == 1)
    with pg.expect_download(timeout=30000) as dl:
        pg.get_by_role("button", name="Save a backup file").click()
    bp = "/tmp/e2e/extras/backup.zip"; dl.value.save_as(bp)
    ok("backup downloaded and named", os.path.getsize(bp) > 3000 and dl.value.suggested_filename == "extras-test-film-backup.zip", (dl.value.suggested_filename, os.path.getsize(bp)))
    # --- break things, then open the backup ---
    pg.get_by_role("button", name="Scene 2", exact=True).first.click(); pg.wait_for_timeout(200)
    pg.get_by_role("button", name="Delete this scene").click(); pg.wait_for_timeout(200)
    pg.get_by_role("button", name="Remove foreground").click(); pg.wait_for_timeout(200)
    ok("after deleting: one scene, no foreground", pg.get_by_role("button", name="Scene 2", exact=True).first.count() == 0 and pg.get_by_text("Choose a foreground picture (optional)").count() == 1)
    pg.get_by_label("Open backup file").set_input_files(bp); pg.wait_for_timeout(1500)
    ok("backup opened: both scenes back", pg.get_by_role("button", name="Scene 1", exact=True).first.count() == 1 and pg.get_by_role("button", name="Scene 2", exact=True).first.count() == 1)
    ok("backup opened: foreground back", pg.get_by_text("In front: table_front.png").count() == 1 or pg.get_by_role("button", name="Scene 1", exact=True).first.get_attribute("aria-pressed") == "true")
    pg.get_by_role("button", name="Scene 1", exact=True).first.click(); pg.wait_for_timeout(400)
    ok("scene 1 foreground restored", pg.get_by_text("In front: table_front.png").count() == 1)
    p4 = pix(0.5, 0.79); ok("restored foreground draws over the character", p4[0] > 200 and p4[1] < 60, p4)
    pg.get_by_role("button", name="girl.png", exact=True).click(); pg.wait_for_timeout(200)
    ok("backup kept the cut-out and layer", abs(float(pg.get_by_label("Left to right (type a number)", exact=True).input_value()) - 0.5) < 0.01)
    pg.get_by_label("Open backup file").set_input_files(f"{d}/room1.png"); pg.wait_for_timeout(1200)
    ok("a non-backup file is refused with a plain message", pg.get_by_text("not a film backup").count() >= 1)
    ok("refusal leaves the film alone", pg.get_by_role("button", name="Scene 2", exact=True).first.count() == 1)
    # --- record all scenes ---
    with pg.expect_download(timeout=60000) as dl2:
        pg.get_by_role("button", name="Record all 2 scenes as one video (2s)").click()
    vp = "/tmp/e2e/extras/all.mp4"; dl2.value.save_as(vp)
    info = json.loads(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration:stream=width,height", "-of", "json", vp], capture_output=True, text=True).stdout)
    dur = float(info["format"]["duration"]); st = info["streams"][0]
    ok("all-scenes video named and sized", "all-scenes" in dl2.value.suggested_filename and st["width"] == 1080 and st["height"] == 1920, (dl2.value.suggested_filename, st))
    ok("all-scenes video is about 2 s (both scenes)", 1.7 < dur < 2.6, dur)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", "0.4", "-i", vp, "-frames:v", "1", "/tmp/e2e/extras/a.png"]); subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", "1.6", "-i", vp, "-frames:v", "1", "/tmp/e2e/extras/b.png"])
    a = Image.open("/tmp/e2e/extras/a.png").convert("RGB").getpixel((60, 60)); bb = Image.open("/tmp/e2e/extras/b.png").convert("RGB").getpixel((60, 60))
    ok("first half shows room 1 (orange)", a[0] > a[1] > 0 and a[0] > 150, a)
    ok("second half shows room 2 (green)", bb[1] > bb[0] and bb[1] > 100, bb)
    # --- with a fade ---
    setrange(pg, "Fade between scenes", 0.5); pg.wait_for_timeout(100)
    with pg.expect_download(timeout=60000) as dl3:
        pg.get_by_role("button", name="Record all 2 scenes as one video (1.5s)").click()
    vp3 = "/tmp/e2e/extras/fade.mp4"; dl3.value.save_as(vp3)
    j3 = json.loads(subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v", "-count_frames", "-show_entries", "stream=nb_read_frames,r_frame_rate:format=duration", "-of", "json", vp3], capture_output=True, text=True).stdout)
    ok("faded video: 36 frames (2 x 24 - 12 overlap), 24 fps, 1.5 s", int(j3["streams"][0]["nb_read_frames"]) == 36 and j3["streams"][0]["r_frame_rate"] == "24/1" and abs(float(j3["format"]["duration"]) - 1.5) < 0.05, j3)
    def px(t):
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", str(t), "-i", vp3, "-frames:v", "1", "/tmp/e2e/extras/p.png"]); return Image.open("/tmp/e2e/extras/p.png").convert("RGB").getpixel((60, 60))
    first, mid, last = px(0.2), px(0.75 - 0.02), px(1.4)
    ok("fade: starts on room 1 (orange)", first[0] > first[1] + 40, first)
    ok("fade: middle is a mix of both rooms", mid[0] > 80 and mid[1] > 100 and abs(mid[0] - mid[1]) < 70 and mid[0] < 190 and mid[1] < 190, mid)
    ok("fade: ends on room 2 (green)", last[1] > last[0] + 40, last)
    ok("page errors", not errs, errs[:3])
    b.close()
print(f"{sum(res)}/{len(res)} passed")
