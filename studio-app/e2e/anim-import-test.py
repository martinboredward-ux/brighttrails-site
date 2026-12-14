"""Browser test for the Import card, Props and the Assets folder picker. Start anim-server.mjs first. Paths assume /tmp/e2e."""
import os, re, json, urllib.request
from playwright.sync_api import sync_playwright

BASE = "http://localhost:8890"
KEY = open("/home/claude/brighttrails-site/studio-app/src/api.ts").read().split('const KEY = "')[1].split('"')[0]
PACK = os.environ.get("PACK", "/home/claude/out/Lanternside_Studio_Setup_Pack_V4.md")
res = []
def ok(name, cond, extra=""):
    res.append((name, bool(cond))); print(("PASS " if cond else "FAIL ") + name, extra)
def api(path):
    return json.load(urllib.request.urlopen(urllib.request.Request(BASE + path, headers={"x-studio-password": "test"})))

# A folder of tiny pictures with the names the Lanternside sheets use.
from PIL import Image
d = "/tmp/e2e/sheets"; os.makedirs(d, exist_ok=True)
for n in ["Mika_Reyes_Character_Reference_Sheet.png", "Lola_Pilar_Facial_Animation_Reference.png", "ENV-03_Harbor_Market.png", "PROP-005_Theo_Sketchbook.png", "Route_Map.png", "notes.txt"]:
    if n.endswith(".png"): Image.new("RGB", (40, 30), (200, 180, 120)).save(os.path.join(d, n))
    else: open(os.path.join(d, n), "w").write("x")

with sync_playwright() as pw:
    b = pw.chromium.launch(); pg = b.new_page(viewport={"width": 1100, "height": 900})
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
    pg.on("dialog", lambda d: d.accept())
    pg.add_init_script(f"sessionStorage.setItem('{KEY}','test')")
    pg.goto(BASE + "/studio/"); pg.wait_for_timeout(1500)
    pg.get_by_role("tab", name="Animation Studio").click(); pg.wait_for_timeout(500)
    pg.get_by_label("New film").fill("Import Test"); pg.get_by_role("button", name="+ Create").click(); pg.wait_for_timeout(800)

    # --- import ---
    pg.get_by_text("Import a setup sheet or script from a file").click()
    pg.get_by_label("Import file").set_input_files(PACK); pg.wait_for_timeout(400)
    ok("import preview lists 7 characters", pg.get_by_text("7 characters").count() > 0)
    ok("import preview lists 11 props", pg.get_by_text("11 props").count() > 0)
    pg.get_by_role("button", name="Apply to this film").click(); pg.wait_for_timeout(2500)
    ok("report shown", pg.get_by_text("Cast: 7 added").count() > 0)
    p = api("/api/studio/animation")["projects"][0]
    ok("server has cast/places/props", len(p["characters"]) == 7 and len(p["locations"]) == 10 and len(p["props"]) == 11, (len(p["characters"]), len(p["locations"]), len(p["props"])))
    ok("own title kept, frame shape and style filled", p["title"] == "Import Test" and p["style"]["aspect"] == "9:16" and p["style"]["look"].startswith("Flat") or len(p["style"]["look"]) > 20)
    # second import must not duplicate or overwrite
    pg.get_by_label("Import file").set_input_files(PACK); pg.wait_for_timeout(300)
    pg.get_by_role("button", name="Apply to this film").click(); pg.wait_for_timeout(2500)
    p = api("/api/studio/animation")["projects"][0]
    ok("re-import adds nothing", len(p["characters"]) == 7 and len(p["props"]) == 11 and len(p["locations"]) == 10)

    # --- assets: pick the folder ---
    pg.get_by_role("button", name=re.compile("3 Reference sheets")).click(); pg.wait_for_timeout(300)
    pg.get_by_label("Choose folder").set_input_files(d); pg.wait_for_timeout(800)
    ok("5 pictures listed, txt ignored", pg.get_by_text(re.compile(r"5 pictures from")).count() > 0)
    ok("Mika sheet matched to Mika", pg.get_by_text("For Mika Reyes").count() > 0)
    ok("Harbor Market env matched", pg.get_by_text("Place: Harbor Market").count() > 0)
    ok("thumbnails render", pg.locator("figure img").evaluate_all("els => els.length > 0 && els.every(e => e.complete && e.naturalWidth > 0)"))
    pg.screenshot(path="/tmp/e2e/anim-assets.png")

    # --- shot shows sheets to attach, and prop tags go into the prompt ---
    pg.get_by_role("button", name=re.compile("4 Shots")).click(); pg.wait_for_timeout(300)
    pg.get_by_role("button", name=re.compile(r"\+ Add (the first )?shot")).click(); pg.wait_for_timeout(400)
    pg.get_by_role("button", name="Mika Reyes", exact=True).click()
    pg.get_by_role("button", name=re.compile("Theo.s sketchbook")).click(); pg.wait_for_timeout(300)
    ok("attach hint names Mika sheet", pg.get_by_text(re.compile(r"Attach these sheets.*Mika_Reyes_Character")).count() > 0)
    ok("attach hint names sketchbook", pg.get_by_text(re.compile(r"PROP-005_Theo_Sketchbook")).count() > 0)
    ok("prompt carries Props line", "Props: Theo" in pg.get_by_label("Picture prompt").input_value())
    pg.wait_for_timeout(2500)
    p = api("/api/studio/animation")["projects"][0]
    ok("prop tag saved on shot", len(p["shots"]) == 1 and len(p["shots"][0]["propIds"]) == 1)
    pg.screenshot(path="/tmp/e2e/anim-shot-props.png")
    ok("no page errors", not errs, errs[:3])
    b.close()
bad = [n for n, c in res if not c]
print(f"{len(res)-len(bad)}/{len(res)} passed"); raise SystemExit(1 if bad else 0)
