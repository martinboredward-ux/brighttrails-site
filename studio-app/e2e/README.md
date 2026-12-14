# Local browser test for the Studio (no Netlify, no credits)

Runs the REAL Studio functions (studio-books.ts, studio-image.ts, studio-store.ts) against an in-memory stand-in for Netlify Blobs, serves the built app, and drives it in Chrome with Playwright.

1. `cd studio-app && npm run build`
2. `cd studio-app/e2e && node --import ./register.mjs --experimental-strip-types server.mjs &`  (port 8888, password "test")
3. `python3 test.py` then `python3 test2.py`

Paths in the scripts assume /tmp/e2e and /home/claude/brighttrails-site; copy this folder to /tmp/e2e first or edit them. Does not test AI generation (needs real API keys).

## Animation Studio

`anim-server.mjs` serves the built app plus the REAL `studio-animation.ts` and `studio-books.ts` against the same in-memory Blobs stand-in (port 8890, passwords "test" and "guestpw"). Only the Claude call is replaced by a canned breakdown, so no API keys are needed.

1. `cd studio-app && npm run build`, then `mkdir -p /tmp/e2e && cp e2e/hooks.mjs e2e/register.mjs e2e/stub-blobs.mjs /tmp/e2e/`
2. `cd e2e && node --import ./register.mjs --experimental-strip-types anim-server.mjs &`
3. `python3 anim-test.py` (restart the server first for a clean run: it keeps its data in memory)
4. `node --import ./register.mjs --experimental-strip-types anim-bg-test.mjs` tests the real background function's non-AI paths (auth, empty script, guest daily cap) and the prompt it builds.

Pure logic (prompts, caps, costs, checks, exports, script splitting) is covered by `npm run test:animation`.
