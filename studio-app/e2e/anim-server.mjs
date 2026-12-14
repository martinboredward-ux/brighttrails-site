// Local server for testing Animation Studio in a browser. Runs the REAL project API and the REAL books API against an in-memory
// stand-in for Netlify Blobs. Only the Claude call is replaced: the "background" function writes a canned breakdown (or a canned error
// when maxShots is 7) so the whole screen can be tested without API keys.
// Run: cd studio-app/e2e && node --import ./register.mjs --experimental-strip-types anim-server.mjs   (port 8890, passwords "test" and "guestpw")
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
process.env.APP_PASSWORD = "test";
process.env.GUEST_PASSWORD = "guestpw";
const R = "/home/claude/brighttrails-site";
const anim = (await import(`${R}/netlify/functions/studio-animation.ts`)).default;
const books = (await import(`${R}/netlify/functions/studio-books.ts`)).default;
const store = await import(`${R}/netlify/lib/animation-store.ts`);

const CANNED = {
  title: "The Lamp", logline: "A keeper relights the lamp.",
  style: { look: "Soft watercolor, teal and amber", negative: "text, logos" },
  characters: [{ name: "Mara", look: "30s, red coat, grey braid" }, { name: "Old Tom", look: "70s, white beard, yellow slicker" }],
  locations: [{ name: "Lighthouse", look: "white tower, rusty rail" }],
  shots: [
    { scene: "INT. LIGHTHOUSE - NIGHT", title: "The lamp", action: "Mara winds the old lamp as rain streaks the glass.", camera: "slow push-in", seconds: 5, characters: ["Mara"], location: "Lighthouse", kind: "hero", dialogue: "Come on." },
    { scene: "INT. LIGHTHOUSE - NIGHT", title: "Tom arrives", action: "Old Tom shakes rain from his slicker in the doorway.", camera: "wide", seconds: 4, characters: ["Old Tom", "Mara"], location: "Lighthouse", kind: "filler", dialogue: "" },
  ],
};

const toReq = async (req) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  return new Request("http://localhost:8890" + req.url, { method: req.method, headers: req.headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : body });
};
async function send(res, r) { res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer())); }

http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, "http://x");
    if (u.pathname.startsWith("/api/studio/animation")) return send(res, await anim(await toReq(req)));
    if (u.pathname.startsWith("/api/studio/books")) return send(res, await books(await toReq(req)));
    if (u.pathname === "/.netlify/functions/studio-animation-background") {
      const b = JSON.parse((await (await toReq(req)).text()) || "{}");
      const job = b.maxShots === 7
        ? { status: "error", error: "Today's limit of 15 AI breakdowns is used up. It resets at midnight UTC. The free split by scene headings still works." }
        : { status: "done", result: CANNED };
      await store.animStore().setJSON(store.jobKey(b.jobId), { role: req.headers["x-studio-password"] === "guestpw" ? "guest" : "owner", projectId: b.projectId, startedAt: new Date().toISOString(), ...job });
      res.writeHead(202); return res.end();
    }
    if (u.pathname.startsWith("/studio")) {
      let f = path.join(R, u.pathname); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(R, "studio/index.html");
      res.writeHead(200, { "content-type": { ".js": "text/javascript", ".css": "text/css", ".html": "text/html" }[path.extname(f)] ?? "application/octet-stream" });
      return res.end(fs.readFileSync(f));
    }
    res.writeHead(404); res.end("no");
  } catch (e) { console.error(e); res.writeHead(500); res.end(String(e)); }
}).listen(8890, () => console.log("ready"));
