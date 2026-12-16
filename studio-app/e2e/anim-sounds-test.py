"""Browser test: voices, sound effects and per-scene music in the recorded MP4. Start anim-server.mjs first."""
import os, subprocess, json, wave, math, struct
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw
BASE = "http://localhost:8890"
KEY = open("/home/claude/brighttrails-site/studio-app/src/api.ts").read().split('const KEY = "')[1].split('"')[0]
res = []
def ok(name, cond, extra=""):
    res.append(bool(cond)); print(("PASS " if cond else "FAIL ") + name, extra)
d = "/tmp/e2e/sounds"; os.makedirs(d, exist_ok=True)
def wav(path, secs, hz, amp=0.5):
    with wave.open(path, "w") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(48000)
        w.writeframes(b"".join(struct.pack("<h", int(amp * 32767 * math.sin(2 * math.pi * hz * i / 48000))) for i in range(int(48000 * secs))))
wav(f"{d}/click.wav", 0.4, 880); wav(f"{d}/scene2music.wav", 2.0, 220)
Image.new("RGB", (941, 1672), (200, 140, 60)).save(f"{d}/room1.png")
im = Image.new("RGBA", (146, 415), (0, 0, 0, 0)); ImageDraw.Draw(im).rectangle([30, 20, 116, 410], fill=(60, 120, 200, 255)); im.save(f"{d}/girl.png")
def level(path, a, b):
    t = subprocess.run(["ffmpeg", "-v", "info", "-ss", str(a), "-t", str(b - a), "-i", path, "-af", "volumedetect", "-f", "null", "-"], capture_output=True, text=True).stderr
    if "mean_volume" not in t: return -999.0
    v = t.split("mean_volume:")[1].split("dB")[0].strip()
    return -999.0 if "inf" in v else float(v)
with sync_playwright() as pw:
    b = pw.chromium.launch(args=["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"])
    ctx = b.new_context(viewport={"width": 1200, "height": 1900}, accept_downloads=True, permissions=["microphone"]); pg = ctx.new_page()
    errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.add_init_script(f"sessionStorage.setItem('{KEY}','test')")
    pg.goto(BASE + "/studio/"); pg.wait_for_timeout(1500)
    pg.get_by_role("tab", name="Animation Studio").click(); pg.wait_for_timeout(500)
    pg.get_by_label("New film").fill("Sounds Test"); pg.get_by_role("button", name="+ Create").click(); pg.wait_for_timeout(800)
    pg.get_by_role("button", name="5 Make the film").click(); pg.wait_for_timeout(300)
    pg.get_by_label("Choose room picture").set_input_files(f"{d}/room1.png")
    pg.get_by_label("Choose cut-outs").set_input_files([f"{d}/girl.png"]); pg.wait_for_timeout(400)
    pg.get_by_role("button", name="+ Put girl.png in the scene").click(); pg.wait_for_timeout(200)
    pg.get_by_label("Length (type a number)", exact=True).fill("2"); pg.wait_for_timeout(200)
    s = pg.get_by_test_id("sounds")
    ok("starts with no sounds", "No voices or effects" in s.inner_text())
    pg.get_by_label("Add a sound effect").set_input_files(f"{d}/click.wav"); pg.wait_for_timeout(300)
    ok("effect row appears", s.get_by_test_id("sound-row").count() == 1 and "Effect 1" in s.inner_text() or s.get_by_test_id("sound-row").count() == 1)
    row = s.get_by_test_id("sound-row").first
    row.get_by_label("Start of", exact=False).fill("1"); pg.wait_for_timeout(200)
    ok("start time kept", row.get_by_label("Start of", exact=False).input_value() == "1")
    ok("volume slider present", row.get_by_label("Volume of", exact=False).count() >= 1)
    ok("player present", row.locator("audio").count() == 1)
    # microphone
    pg.get_by_role("button", name="● Record a voice").click(); pg.wait_for_timeout(1500)
    ok("stop button shown while recording", pg.get_by_role("button", name="Stop recording", exact=False).count() == 1)
    pg.get_by_role("button", name="Stop recording", exact=False).click(); pg.wait_for_timeout(800)
    ok("voice row added from microphone", s.get_by_test_id("sound-row").count() == 2, s.inner_text()[:200])
    # remove the mic voice so the timing check is clean
    s.get_by_role("button", name="Remove Voice 1").click(); pg.wait_for_timeout(200)
    ok("remove works", s.get_by_test_id("sound-row").count() == 1)
    # record scene 1 alone
    with pg.expect_download(timeout=120000) as dl:
        pg.get_by_role("button", name="Record 2s video").click()
    p1 = f"{d}/one.mp4"; dl.value.save_as(p1); pg.wait_for_timeout(500)
    kinds = [x["codec_type"] for x in json.loads(subprocess.check_output(["ffprobe", "-v", "error", "-show_streams", "-of", "json", p1]))["streams"]]
    ok("video has audio", "audio" in kinds, kinds)
    ok("silent before the effect", level(p1, 0.1, 0.8) < -60, level(p1, 0.1, 0.8))
    ok("effect heard at 1 s", level(p1, 1.05, 1.35) > -30, level(p1, 1.05, 1.35))
    # scene 2 with its own music
    pg.get_by_role("button", name="+ New empty scene").click(); pg.wait_for_timeout(300)
    pg.get_by_label("Choose room picture").set_input_files(f"{d}/room1.png"); pg.wait_for_timeout(300)
    pg.get_by_label("Length (type a number)", exact=True).fill("2"); pg.wait_for_timeout(200)
    sm = pg.get_by_test_id("scene-music")
    ok("scene 2 has no sounds of its own", "No voices or effects" in pg.get_by_test_id("sounds").inner_text())
    pg.get_by_label("Choose scene music").set_input_files(f"{d}/scene2music.wav"); pg.wait_for_timeout(300)
    ok("scene music shown", "scene2music.wav" in sm.inner_text())
    with pg.expect_download(timeout=180000) as dl:
        pg.get_by_role("button", name="Record all 2 scenes", exact=False).click()
    p2 = f"{d}/all.mp4"; dl.value.save_as(p2); pg.wait_for_timeout(500)
    ok("scene 1 effect still there", level(p2, 1.05, 1.35) > -30, level(p2, 1.05, 1.35))
    ok("scene 2 music is heard", level(p2, 2.8, 3.6) > -35, level(p2, 2.8, 3.6))
    ok("scene 1 start still silent", level(p2, 0.1, 0.8) < -60, level(p2, 0.1, 0.8))
    # backup keeps them
    with pg.expect_download() as bd: pg.get_by_role("button", name="Save a backup file").click()
    bp = f"{d}/s.zip"; bd.value.save_as(bp)
    z = subprocess.check_output(["unzip", "-l", bp]).decode()
    ok("backup contains the effect and the scene music", "click.wav" in z and "scene2music.wav" in z)
    pg.get_by_role("button", name="Remove scene music").click(); pg.wait_for_timeout(200)
    ok("remove scene music works", "None." in sm.inner_text())
    pg.get_by_role("button", name="Scene 1", exact=True).first.click(); pg.wait_for_timeout(300)
    ok("scene 1 still has its effect", pg.get_by_test_id("sounds").get_by_test_id("sound-row").count() == 1)
    ok("page errors", not errs, errs[:3])
    b.close()
print(f"{sum(res)}/{len(res)} passed")
