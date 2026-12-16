"""Browser test: Main characters / Other cut-outs tabs, stars, hidden blink copies. Start anim-server.mjs first."""
import os, zipfile, json
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw
BASE = "http://localhost:8890"
KEY = open("/home/claude/brighttrails-site/studio-app/src/api.ts").read().split('const KEY = "')[1].split('"')[0]
res = []
def ok(name, cond, extra=""):
    res.append(bool(cond)); print(("PASS " if cond else "FAIL ") + name, extra)
d = "/tmp/e2e/list"; os.makedirs(d, exist_ok=True)
Image.new("RGB", (941, 1672), (200, 140, 60)).save(f"{d}/room1.png")
names = ["mika", "mika-blink", "jun", "crate", "seller"]
for i, n in enumerate(names):
    im = Image.new("RGBA", (146, 415), (0, 0, 0, 0)); ImageDraw.Draw(im).rectangle([30, 20, 116, 410], fill=(40 + i * 40, 100, 200 - i * 30, 255)); im.save(f"{d}/{n}.png")
with sync_playwright() as pw:
    b = pw.chromium.launch(); ctx = b.new_context(viewport={"width": 1200, "height": 1400}); pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.add_init_script(f"sessionStorage.setItem('{KEY}','test')")
    pg.goto(BASE + "/studio/"); pg.wait_for_timeout(1500)
    pg.get_by_role("tab", name="Animation Studio").click(); pg.wait_for_timeout(500)
    pg.get_by_label("New film").fill("List Test"); pg.get_by_role("button", name="+ Create").click(); pg.wait_for_timeout(800)
    pg.get_by_role("button", name="5 Make the film").click(); pg.wait_for_timeout(300)
    pg.get_by_label("Choose room picture").set_input_files(f"{d}/room1.png")
    pg.get_by_label("Choose cut-outs").set_input_files([f"{d}/{n}.png" for n in names]); pg.wait_for_timeout(600)
    put = lambda n: pg.get_by_role("button", name=f"+ Put {n}.png in the scene", exact=True)
    ok("nobody starred: starts on Other with everything", all(put(n).count() == 1 for n in names))
    ok("Main tab shows a count of 0", pg.get_by_role("button", name="Main characters (0)").count() == 1)
    pg.get_by_role("button", name="Main characters (0)").click(); pg.wait_for_timeout(150)
    ok("Main tab is empty with a hint", put("mika").count() == 0 and pg.get_by_text("None starred yet").count() == 1)
    pg.get_by_role("button", name="Other cut-outs (5)").click(); pg.wait_for_timeout(150)
    pg.get_by_role("button", name="Make mika.png a main character").click(); pg.get_by_role("button", name="Make jun.png a main character").click(); pg.wait_for_timeout(200)
    ok("starred ones leave Other", put("mika").count() == 0 and put("jun").count() == 0 and put("crate").count() == 1)
    ok("counts update (2 main, 3 other)", pg.get_by_role("button", name="Main characters (2)").count() == 1 and pg.get_by_role("button", name="Other cut-outs (3)").count() == 1)
    pg.get_by_role("button", name="Main characters (2)").click(); pg.wait_for_timeout(150)
    ok("Main tab shows exactly the two stars", put("mika").count() == 1 and put("jun").count() == 1 and put("crate").count() == 0)
    put("mika").click(); pg.wait_for_timeout(200)
    ok("a Put button on the Main tab adds the character", pg.get_by_role("button", name="mika.png", exact=True).count() >= 1)
    # use mika-blink as mika's second picture, then it is hidden in Other
    pg.get_by_label("Second picture (eyes closed, or another pose)").select_option("mika-blink.png"); pg.wait_for_timeout(200)
    pg.get_by_role("button", name="Other cut-outs (2)").click(); pg.wait_for_timeout(200)
    ok("a cut-out used as a second picture is hidden from the lists", put("mika-blink").count() == 0 and put("crate").count() == 1 and put("seller").count() == 1)
    ok("a hidden-count note appears", pg.get_by_text("1 hidden").count() == 1)
    pg.get_by_label("Show second pictures").check(); pg.wait_for_timeout(150)
    ok("the checkbox shows it again", put("mika-blink").count() == 1)
    pg.get_by_role("button", name="Take mika.png off the main characters").count()
    pg.get_by_role("button", name="Main characters (2)").click(); pg.wait_for_timeout(150)
    pg.get_by_role("button", name="Take jun.png off the main characters").click(); pg.wait_for_timeout(200)
    ok("un-starring moves it back out", put("jun").count() == 0 and pg.get_by_role("button", name="Main characters (1)").count() == 1)
    with pg.expect_download() as dl:
        pg.get_by_role("button", name="Save a backup file").click()
    j = json.loads(zipfile.ZipFile(dl.value.path()).read("film.json"))
    ok("backup file holds the stars", j.get("mains") == ["mika.png"], j.get("mains"))
    ok("page errors", not errs, errs[:3])
    b.close()
print(f"{sum(res)}/{len(res)} passed")
