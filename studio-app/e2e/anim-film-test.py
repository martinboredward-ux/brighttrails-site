"""Browser test for the Make the film tab: pick plate + sprites, place, record a short video. Start anim-server.mjs first."""
import os, json
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw
BASE = "http://localhost:8890"
KEY = open("/home/claude/brighttrails-site/studio-app/src/api.ts").read().split('const KEY = "')[1].split('"')[0]
res = []
def ok(name, cond, extra=""):
    res.append(bool(cond)); print(("PASS " if cond else "FAIL ") + name, extra)
d = "/tmp/e2e/film"; os.makedirs(d, exist_ok=True)
Image.new("RGB", (941, 1672), (200, 140, 60)).save(f"{d}/plate.png")
for n, c in [("girl.png", (60, 120, 200, 255)), ("girl_closed.png", (200, 60, 60, 255))]:
    im = Image.new("RGBA", (146, 415), (0, 0, 0, 0)); ImageDraw.Draw(im).rectangle([30, 20, 116, 410], fill=c); im.save(f"{d}/{n}")
with sync_playwright() as pw:
    b = pw.chromium.launch(); ctx = b.new_context(viewport={"width": 1100, "height": 1000}, accept_downloads=True); pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
    pg.on("dialog", lambda x: x.accept())
    pg.add_init_script(f"sessionStorage.setItem('{KEY}','test')")
    pg.goto(BASE + "/studio/"); pg.wait_for_timeout(1500)
    pg.get_by_role("tab", name="Animation Studio").click(); pg.wait_for_timeout(500)
    pg.get_by_label("New film").fill("Film Test"); pg.get_by_role("button", name="+ Create").click(); pg.wait_for_timeout(800)
    pg.get_by_role("button", name="5 Make the film").click(); pg.wait_for_timeout(300)
    ok("record disabled before a room is chosen", pg.get_by_role("button", name="Record 5s video").is_disabled())
    pg.get_by_label("Choose room picture").set_input_files(f"{d}/plate.png")
    pg.get_by_label("Choose cut-outs").set_input_files([f"{d}/girl.png", f"{d}/girl_closed.png"]); pg.wait_for_timeout(600)
    pg.get_by_role("button", name="+ Put girl.png in the scene").click(); pg.wait_for_timeout(300)
    ok("layer added", pg.get_by_role("button", name="girl.png", exact=True).count() == 1)
    pg.get_by_label("Film preview").scroll_into_view_if_needed(); box = pg.get_by_label("Film preview").bounding_box()
    pg.mouse.click(box["x"] + box["width"] * 0.7, box["y"] + box["height"] * 0.8); pg.wait_for_timeout(200)
    ok("click placed her", abs(float(pg.get_by_label("Left to right (type a number)", exact=True).input_value()) - 0.7) < 0.01)
    px = pg.evaluate("""() => { const c = document.querySelector('canvas[aria-label="Film preview"]'); const x = c.getContext('2d'); const d = x.getImageData(c.width*0.7, c.height*0.6, 1, 1).data; return [d[0],d[1],d[2]]; }""")
    ok("sprite drawn on the preview (blue body)", px[2] > px[0], px)
    pg.get_by_label("Length", exact=True).fill("1"); pg.wait_for_timeout(100)
    with pg.expect_download(timeout=30000) as dl:
        pg.get_by_role("button", name="Record 1s video").click()
    dl.value.save_as("/tmp/e2e/film/out.mp4"); path = "/tmp/e2e/film/out.mp4"; size = os.path.getsize(path)
    ok("video downloaded", size > 2000, (dl.value.suggested_filename, size))
    ok("page errors", not errs, errs[:3])
    pg.get_by_role("button", name="6 Review and export").click(); pg.wait_for_timeout(300)
    pg.get_by_role("button", name="5 Make the film").click(); pg.wait_for_timeout(300)
    ok("film state survives tab switch", pg.get_by_role("button", name="girl.png", exact=True).count() == 1)
    # --- flip, zoom, order ---
    L = lambda: pg.evaluate("""() => { const c = document.querySelector('canvas[aria-label="Film preview"]'); const x = c.getContext('2d'); const W=c.width,H=c.height; const d=x.getImageData(0,0,W,H).data; let l=W,r=-1; for(let y=0;y<H;y++)for(let i=0;i<W;i++){const o=(y*W+i)*4; if(Math.abs(d[o]-60)<14&&Math.abs(d[o+1]-120)<14&&Math.abs(d[o+2]-200)<14){ if(i<l)l=i; if(i>r)r=i; }} return [l,r]; }""")
    pg.get_by_role("button", name="girl.png", exact=True).click(); pg.wait_for_timeout(200)
    before = L()
    pg.get_by_label("Face the other way (mirror)").check(); pg.wait_for_timeout(200)
    after = L()
    ok("mirror keeps the sprite in place (same width)", abs((before[1]-before[0]) - (after[1]-after[0])) <= 2, (before, after))
    pg.get_by_label("Face the other way (mirror)").uncheck()
    def setr(label, v): pg.evaluate("([l,v])=>{const e=document.querySelector(`input[aria-label='${l}']`);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,String(v));e.dispatchEvent(new Event('input',{bubbles:true}))}", [label, v])
    plate_px = lambda: pg.evaluate("""() => { const c = document.querySelector('canvas[aria-label="Film preview"]'); const d = c.getContext('2d').getImageData(5,5,1,1).data; return [d[0],d[1],d[2]]; }""")
    ok("room picture visible at the corner", plate_px()[0] > 150, plate_px())
    setr("Zoom into the room", 2); pg.wait_for_timeout(200)
    ok("zoom keeps the room filling the frame", plate_px()[0] > 150, plate_px())
    ok("zoom label shows 2", abs(float(pg.get_by_label("Zoom into the room (type a number)", exact=True).input_value()) - 2) < 0.01)
    pg.get_by_role("button", name="In front").click(); pg.get_by_role("button", name="Behind").click()
    # --- remembered after a reload ---
    pg.wait_for_timeout(900)
    pg.reload(); pg.wait_for_timeout(2500)
    pg.get_by_role("tab", name="Animation Studio").click(); pg.wait_for_timeout(1200)
    if pg.get_by_role("button", name="5 Make the film").count(): pg.get_by_role("button", name="5 Make the film").click(); pg.wait_for_timeout(1500)
    ok("after reload: character is still in the scene", pg.get_by_role("button", name="girl.png", exact=True).count() == 1)
    ok("after reload: room picture name remembered", pg.get_by_text("Room: plate.png").count() == 1)
    pg.get_by_role("button", name="girl.png", exact=True).click(); pg.wait_for_timeout(300)
    ok("after reload: her position remembered", abs(float(pg.get_by_label("Left to right (type a number)", exact=True).input_value()) - 0.7) < 0.01)
    px2 = pg.evaluate("""() => { const c = document.querySelector('canvas[aria-label="Film preview"]'); const x = c.getContext('2d'); const d = x.getImageData(c.width*0.7, c.height*0.6, 1, 1).data; return [d[0],d[1],d[2]]; }""")
    ok("after reload: pictures decoded and drawn again", px2[2] > px2[0], px2)
    b.close()
print(f"{sum(res)}/{len(res)} passed")
