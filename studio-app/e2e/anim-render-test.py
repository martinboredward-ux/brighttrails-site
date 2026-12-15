"""Browser test: frame-by-frame MP4 render (exact 24 fps, faster than real time) and the real-time fallback. Start anim-server.mjs first."""
import os, json, subprocess, time
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw
BASE = "http://localhost:8890"
KEY = open("/home/claude/brighttrails-site/studio-app/src/api.ts").read().split('const KEY = "')[1].split('"')[0]
res = []
def ok(name, cond, extra=""):
    res.append(bool(cond)); print(("PASS " if cond else "FAIL ") + name, extra)
d = "/tmp/e2e/render"; os.makedirs(d, exist_ok=True)
Image.new("RGB", (941, 1672), (200, 140, 60)).save(f"{d}/room1.png")
im = Image.new("RGBA", (146, 415), (0, 0, 0, 0)); ImageDraw.Draw(im).rectangle([30, 20, 116, 410], fill=(60, 120, 200, 255)); im.save(f"{d}/girl.png")
def probe(path):
    j = json.loads(subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v", "-count_frames", "-show_entries", "stream=codec_name,width,height,r_frame_rate,avg_frame_rate,nb_read_frames:format=duration", "-of", "json", path], capture_output=True, text=True).stdout)
    return j["streams"][0], float(j["format"]["duration"])
def setup(pg):
    pg.goto(BASE + "/studio/"); pg.wait_for_timeout(1500)
    pg.get_by_role("tab", name="Animation Studio").click(); pg.wait_for_timeout(500)
    pg.get_by_label("New film").fill("Render Test"); pg.get_by_role("button", name="+ Create").click(); pg.wait_for_timeout(800)
    pg.get_by_role("button", name="5 Make the film").click(); pg.wait_for_timeout(300)
    pg.get_by_label("Choose room picture").set_input_files(f"{d}/room1.png")
    pg.get_by_label("Choose cut-outs").set_input_files([f"{d}/girl.png"]); pg.wait_for_timeout(500)
    pg.get_by_role("button", name="+ Put girl.png in the scene").click(); pg.wait_for_timeout(200)
    pg.get_by_label("Length", exact=True).fill("3"); pg.wait_for_timeout(100)
with sync_playwright() as pw:
    b = pw.chromium.launch()
    # ---- frame by frame ----
    ctx = b.new_context(viewport={"width": 1100, "height": 1100}, accept_downloads=True); pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.add_init_script(f"sessionStorage.setItem('{KEY}','test')")
    setup(pg)
    t0 = time.time()
    with pg.expect_download(timeout=60000) as dl:
        pg.get_by_role("button", name="Record 3s video").click()
    took = time.time() - t0
    vp = f"{d}/a.mp4"; dl.value.save_as(vp)
    st, dur = probe(vp)
    ok("named .mp4", dl.value.suggested_filename.endswith("-layered.mp4"), dl.value.suggested_filename)
    ok("1080x1920 H.264", st["codec_name"] == "h264" and st["width"] == 1080 and st["height"] == 1920, st)
    ok("exactly 72 frames (3 s at 24 fps), none dropped", int(st["nb_read_frames"]) == 72, st["nb_read_frames"])
    ok("frame rate is 24/1", st["r_frame_rate"] == "24/1", (st["r_frame_rate"], st["avg_frame_rate"]))
    ok("length is 3.0 s", 2.95 < dur < 3.05, dur)
    ok("renders faster than real time (under 3 s)", took < 3.0, round(took, 2))
    ok("status says done with render time", pg.get_by_text("to render").count() == 1)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", "1.5", "-i", vp, "-frames:v", "1", f"{d}/a.png"])
    px = Image.open(f"{d}/a.png").convert("RGB").getpixel((60, 60)); ok("picture shows the room", px[0] > 150 and px[2] < 110, px)
    ok("no page errors", not errs, errs[:3])
    ctx.close()
    # ---- fallback: browser without the frame-by-frame encoder ----
    ctx = b.new_context(viewport={"width": 1100, "height": 1100}, accept_downloads=True); pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.add_init_script(f"sessionStorage.setItem('{KEY}','test'); delete window.VideoEncoder;")
    setup(pg)
    pg.get_by_label("Length", exact=True).fill("1"); pg.wait_for_timeout(100)
    with pg.expect_download(timeout=60000) as dl2:
        pg.get_by_role("button", name="Record 1s video").click()
    vp2 = f"{d}/b." + dl2.value.suggested_filename.split(".")[-1]; dl2.value.save_as(vp2)
    st2, dur2 = probe(vp2)
    ok("fallback recorder still makes a video", st2["width"] == 1080 and 0.8 < dur2 < 1.6, (st2["codec_name"], dur2))
    ok("fallback: no page errors", not errs, errs[:3])
    b.close()
print(f"{sum(res)}/{len(res)} passed")
