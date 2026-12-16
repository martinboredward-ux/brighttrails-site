"""Browser test for film scenes: shared cut-outs, a setup per scene, saved across a reload, old saved film becomes Scene 1. Start anim-server.mjs first."""
import os
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw
BASE = "http://localhost:8890"
KEY = open("/home/claude/brighttrails-site/studio-app/src/api.ts").read().split('const KEY = "')[1].split('"')[0]
res = []
def ok(name, cond, extra=""):
    res.append(bool(cond)); print(("PASS " if cond else "FAIL ") + name, extra)
d = "/tmp/e2e/scenes"; os.makedirs(d, exist_ok=True)
Image.new("RGB", (941, 1672), (200, 140, 60)).save(f"{d}/room1.png")
Image.new("RGB", (941, 1672), (60, 160, 90)).save(f"{d}/room2.png")
im = Image.new("RGBA", (146, 415), (0, 0, 0, 0)); ImageDraw.Draw(im).rectangle([30, 20, 116, 410], fill=(60, 120, 200, 255)); im.save(f"{d}/girl.png")
with sync_playwright() as pw:
    b = pw.chromium.launch(); ctx = b.new_context(viewport={"width": 1100, "height": 1100}, accept_downloads=True); pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
    pg.on("dialog", lambda x: x.accept())
    pg.add_init_script(f"sessionStorage.setItem('{KEY}','test')")
    pg.goto(BASE + "/studio/"); pg.wait_for_timeout(1500)
    pg.get_by_role("tab", name="Animation Studio").click(); pg.wait_for_timeout(500)
    pg.get_by_label("New film").fill("Scenes Test"); pg.get_by_role("button", name="+ Create").click(); pg.wait_for_timeout(800)
    pg.get_by_role("button", name="5 Make the film").click(); pg.wait_for_timeout(300)
    ok("starts with Scene 1", pg.get_by_role("button", name="Scene 1", exact=True).first.count() == 1)
    ok("cannot delete the only scene", pg.get_by_role("button", name="Delete this scene").is_disabled())
    pg.get_by_label("Choose room picture").set_input_files(f"{d}/room1.png")
    pg.get_by_label("Choose cut-outs").set_input_files([f"{d}/girl.png"]); pg.wait_for_timeout(500)
    pg.get_by_role("button", name="+ Put girl.png in the scene").click(); pg.wait_for_timeout(200)
    pg.get_by_label("Film preview").scroll_into_view_if_needed(); pg.wait_for_timeout(150)
    box = pg.get_by_label("Film preview").bounding_box()
    pg.mouse.click(box["x"] + box["width"] * 0.7, box["y"] + box["height"] * 0.8); pg.wait_for_timeout(200)
    # --- second scene ---
    pg.get_by_role("button", name="+ New empty scene").click(); pg.wait_for_timeout(300)
    ok("Scene 2 exists and is selected", pg.get_by_role("button", name="Scene 2", exact=True).first.get_attribute("aria-pressed") == "true")
    ok("new scene has no room yet", pg.get_by_text("Choose the room picture", exact=True).count() == 1 and pg.get_by_role("button", name="Record 5s video").is_disabled())
    ok("new scene has no characters", pg.get_by_text("None yet.").count() == 1)
    ok("cut-outs are shared (button still there)", pg.get_by_role("button", name="+ Put girl.png in the scene").count() == 1)
    pg.get_by_label("Choose room picture").set_input_files(f"{d}/room2.png"); pg.wait_for_timeout(300)
    pg.get_by_role("button", name="+ Put girl.png in the scene").click(); pg.wait_for_timeout(200)
    pg.get_by_label("Scene name").fill("The Doorway"); pg.wait_for_timeout(200)
    ok("scene renamed", pg.get_by_role("button", name="The Doorway", exact=True).count() == 1)
    corner = lambda: pg.evaluate("""() => { const c = document.querySelector('canvas[aria-label="Film preview"]'); const d = c.getContext('2d').getImageData(5,5,1,1).data; return [d[0],d[1],d[2]]; }""")
    c2 = corner(); ok("scene 2 shows the green room", c2[1] > c2[0], c2)
    # --- back to scene 1 ---
    pg.get_by_role("button", name="Scene 1", exact=True).first.click(); pg.wait_for_timeout(400)
    c1 = corner(); ok("scene 1 still shows the orange room", c1[0] > c1[1], c1)
    ok("scene 1 room name kept", pg.get_by_text("Room: room1.png").count() == 1)
    pg.get_by_role("button", name="girl.png", exact=True).click(); pg.wait_for_timeout(200)
    ok("scene 1 position kept", abs(float(pg.get_by_label("Left to right (type a number)", exact=True).input_value()) - 0.7) < 0.01)
    # --- copy ---
    pg.get_by_role("button", name="Copy this scene").click(); pg.wait_for_timeout(300)
    ok("copy has the same room", pg.get_by_text("Room: room1.png").count() == 1 and pg.get_by_role("button", name="Scene 1 copy", exact=True).count() == 1)
    pg.get_by_role("button", name="Delete this scene").click(); pg.wait_for_timeout(300)
    ok("copy deleted", pg.get_by_role("button", name="Scene 1 copy", exact=True).count() == 0)
    # --- reload keeps both scenes and the current scene ---
    pg.get_by_role("button", name="The Doorway", exact=True).click(); pg.wait_for_timeout(900)
    pg.reload(); pg.wait_for_timeout(2500)
    pg.get_by_role("tab", name="Animation Studio").click(); pg.wait_for_timeout(1200)
    if pg.get_by_role("button", name="5 Make the film").count(): pg.get_by_role("button", name="5 Make the film").click(); pg.wait_for_timeout(1500)
    ok("after reload: both scenes there", pg.get_by_role("button", name="Scene 1", exact=True).first.count() == 1 and pg.get_by_role("button", name="The Doorway", exact=True).count() == 1)
    ok("after reload: current scene remembered", pg.get_by_role("button", name="The Doorway", exact=True).get_attribute("aria-pressed") == "true" and pg.get_by_text("Room: room2.png").count() == 1)
    # --- the file name carries the scene name ---
    pg.get_by_label("Length", exact=True).fill("1"); pg.wait_for_timeout(100)
    with pg.expect_download(timeout=30000) as dl:
        pg.get_by_role("button", name="Record 1s video").click()
    ok("download name has the scene name", "the-doorway" in dl.value.suggested_filename, dl.value.suggested_filename)
    # --- an old saved film (one room, no scenes) opens as Scene 1 ---
    pg.evaluate("""async () => {
      const db = await new Promise((res, rej) => { const r = indexedDB.open('studio-film', 1); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
      const keys = await new Promise((res) => { const q = db.transaction('films').objectStore('films').getAllKeys(); q.onsuccess = () => res(q.result); });
      const old = { plate: new File([new Uint8Array(1)], 'oldroom.png', { type: 'image/png' }), sprites: [], layers: [], settings: { seconds: 6, pushIn: 0, fps: 24 }, selected: '' };
      await new Promise((res) => { const tx = db.transaction('films', 'readwrite'); tx.objectStore('films').put(old, keys[0]); tx.oncomplete = res; });
      db.close();
    }""")
    pg.reload(); pg.wait_for_timeout(2500)
    pg.get_by_role("tab", name="Animation Studio").click(); pg.wait_for_timeout(1200)
    if pg.get_by_role("button", name="5 Make the film").count(): pg.get_by_role("button", name="5 Make the film").click(); pg.wait_for_timeout(1500)
    ok("old saved film opens as Scene 1 with its room", pg.get_by_role("button", name="Scene 1", exact=True).first.count() == 1 and pg.get_by_text("Room: oldroom.png").count() == 1)
    ok("old saved film has only one scene", pg.get_by_role("button", name="The Doorway", exact=True).count() == 0)
    ok("page errors", not errs, errs[:3])
    b.close()
print(f"{sum(res)}/{len(res)} passed")
