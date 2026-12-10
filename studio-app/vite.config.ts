import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { execSync } from "node:child_process";

// Build stamp shown in the Studio header so you can tell which update you are running after a refresh.
const sh = (c: string) => { try { return execSync(c, { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { return ""; } };
const commit = (process.env.COMMIT_REF || sh("git rev-parse HEAD")).slice(0, 7);
const count = sh("git rev-list --count HEAD");
const when = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " ");
const BUILD = `${count ? `v${count}` : "v?"} · ${commit || "local"} · built ${when} (Manila)`;

// The Studio is served from https://brighttrailspublishing.com/studio/
// and builds straight into the site's publish folder (./studio at the repo root).
export default defineConfig({
  base: "/studio/",
  define: { __BUILD__: JSON.stringify(BUILD) },
  plugins: [react(), tailwindcss()],
  build: {
    outDir: "../studio",
    emptyOutDir: true,
  },
});
