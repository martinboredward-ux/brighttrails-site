"""Browser test: background music mixed into the recorded MP4. Start anim-server.mjs first."""
import os, subprocess, json
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw
BASE = "http://localhost:8890"
KEY = open("/home/claude/brighttrails-site/studio-app/src/api.ts").read().split('const KEY = "')[1].split('"')[0]
res = []
def ok(name, cond, extra=""):
    res.append(bool(cond)); print(("PASS " if cond else "FAIL ") + name, extra)
d = "/tmp/e2e/check"; os.makedirs(d, exist_ok=True)
Image.new("RGB", (941, 1672), (200, 140, 60)).save(f"{d}/room1.png")
im = Image.new("RGBA", (146, 415), (0, 0, 0, 0)); ImageDraw.Draw(im).rectangle([30, 20, 116, 410], fill=(60, 120, 200, 255)); im.save(f"{d}/girl.png")
with sync_playwright() as pw:
    b = pw.chromium.launch(); ctx = b.new_context(viewport={"width": 1200, "height": 1500}, accept_downloads=True); pg = ctx.new_page()
    errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.add_init_script(f"sessionStorage.setItem('{KEY}','test')")
    pg.goto(BASE + "/studio/"); pg.wait_for_timeout(1500)
    pg.get_by_role("tab", name="Animation Studio").click(); pg.wait_for_timeout(500)
    pg.get_by_label("New film").fill("Music Test"); pg.get_by_role("button", name="+ Create").click(); pg.wait_for_timeout(800)
    pg.get_by_role("button", name="5 Make the film").click(); pg.wait_for_timeout(300)
    pg.get_by_label("Choose room picture").set_input_files(f"{d}/room1.png")
    pg.get_by_label("Choose cut-outs").set_input_files([f"{d}/girl.png"]); pg.wait_for_timeout(400)
    pg.get_by_role("button", name="+ Put girl.png in the scene").click(); pg.wait_for_timeout(200)
    m = pg.get_by_test_id("music")
    ok("starts with no music", "No music." in m.inner_text())
    pg.get_by_label("Choose music").set_input_files(f"{d}/music.wav"); pg.wait_for_timeout(300)
    ok("music name shown and volume appears", "music.wav" in m.inner_text() and m.get_by_label("Music volume", exact=False).count() >= 1)
    pg.get_by_label("Length (type a number)", exact=True).fill("2"); pg.wait_for_timeout(200)
    with pg.expect_download(timeout=120000) as dl:
        pg.get_by_role("button", name="Record 2s video").click()
    path = f"{d}/with-music.mp4"; dl.value.save_as(path); pg.wait_for_timeout(500)
    info = json.loads(subprocess.check_output(["ffprobe", "-v", "error", "-show_streams", "-of", "json", path]))
    kinds = [s["codec_type"] for s in info["streams"]]
    ok("video has a video and an audio stream", "video" in kinds and "audio" in kinds, kinds)
    a = [s for s in info["streams"] if s["codec_type"] == "audio"]
    dur = float(a[0].get("duration", 0)) if a else 0
    ok("audio is about 2 seconds", 1.8 <= dur <= 2.3, dur)
    vol = subprocess.run(["ffmpeg", "-v", "info", "-i", path, "-af", "volumedetect", "-f", "null", "-"], capture_output=True, text=True).stderr
    ok("audio is not silent", "mean_volume" in vol and "-inf" not in vol.split("mean_volume:")[1].split("\n")[0], vol.split("mean_volume:")[1].split("\n")[0] if "mean_volume" in vol else "")
    # backup round trip
    with pg.expect_download() as bd: pg.get_by_role("button", name="Save a backup file").click()
    bp = f"{d}/m.zip"; bd.value.save_as(bp)
    ok("backup contains the music file", "music.wav" in subprocess.check_output(["unzip", "-l", bp]).decode())
    m.get_by_role("button", name="Remove music").click(); pg.wait_for_timeout(200)
    ok("remove music works", "No music." in m.inner_text())
    ok("page errors", not errs, errs[:3])
    b.close()
print(f"{sum(res)}/{len(res)} passed")
