import fs from "node:fs";
import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/** The repository's VERSION file is the single source of the app version. */
function readVersion(): string {
  const candidates = ["../VERSION", "VERSION"].map((f) => path.resolve(__dirname, f));
  const file = candidates.find((f) => fs.existsSync(f));
  return file ? fs.readFileSync(file, "utf-8").trim() : "0.0.0-dev";
}

export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(readVersion()) },
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  // The app is served under a self-only Content-Security-Policy: never inline
  // an asset as a `data:` URL.
  build: {
    assetsInlineLimit: 0,
    rollupOptions: {
      output: {
        // Libraries that change rarely keep their cached files across releases.
        manualChunks(id) {
          if (/node_modules\/(react|react-dom|react-router|scheduler)\//.test(id)) return "react";
          if (/node_modules\/(@emotion|@mui\/(system|styled-engine|utils))\//.test(id)) return "mui";
          if (/node_modules\/(i18next[^/]*|react-i18next)\//.test(id)) return "i18n";
        },
      },
    },
  },
  worker: { format: "es" },
  server: {
    port: 5173,
    proxy: { "/api": { target: "http://localhost:8000", changeOrigin: false } },
  },
});
