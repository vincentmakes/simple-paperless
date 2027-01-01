import fs from "node:fs";
import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { APP_ADDRESSES } from "./src/pwa/appAddresses";
import { surface } from "./src/theme/tokens";

/** The repository's VERSION file is the single source of the app version. */
function readVersion(): string {
  const candidates = ["../VERSION", "VERSION"].map((f) => path.resolve(__dirname, f));
  const file = candidates.find((f) => fs.existsSync(f));
  return file ? fs.readFileSync(file, "utf-8").trim() : "0.0.0-dev";
}

/**
 * pdf.js reads character maps, standard fonts and image decoders at run time.
 * The Content-Security-Policy allows this origin only and no WebAssembly, so
 * they are served from here, with the plain JavaScript decoders. Below
 * `assets/` they are cached for good, hence the version in the path; see
 * `src/components/filePreview/pdfjs.ts` for the other end.
 */
function pdfjsAssets(): Plugin {
  const root = path.resolve(__dirname, "node_modules/pdfjs-dist");
  const { version } = JSON.parse(
    fs.readFileSync(path.join(root, "package.json"), "utf-8"),
  ) as { version: string };
  const base = `assets/pdfjs/${version}/`;
  const list = (dir: string) => fs.readdirSync(path.join(root, dir)).map((f) => `${dir}/${f}`);
  const files = new Set([
    ...list("cmaps"),
    ...list("standard_fonts"),
    ...list("wasm").filter((f) =>
      /(_nowasm_fallback\.js|\/LICENSE_(PDFJS_)?(JBIG2|OPENJPEG))$/.test(f),
    ),
  ]);
  return {
    name: "pdfjs-assets",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? "").split("?")[0];
        const file = url.startsWith(`/${base}`) ? url.slice(base.length + 1) : "";
        if (!files.has(file)) return next();
        const type = file.endsWith(".js") ? "text/javascript" : "application/octet-stream";
        res.setHeader("Content-Type", type);
        fs.createReadStream(path.join(root, file)).pipe(res);
      });
    },
    generateBundle() {
      for (const file of files) {
        const source = fs.readFileSync(path.join(root, file));
        this.emitFile({ type: "asset", fileName: base + file, source });
      }
    },
  };
}

/** Listed by Vite, then turned into `licences.txt` by the plugin below. */
const LICENCE_LIST = "licences.json";

/**
 * `licences.txt`: the licence texts of everything in the built client. Their
 * licences ask for it, and minifying drops the headers. Vite collects the
 * packages in the bundle; this adds what it cannot see there.
 */
function licenceTexts(): Plugin {
  interface Licence {
    name: string;
    version: string;
    identifier?: string;
    text?: string;
  }
  const directory = (name: string) => path.resolve(__dirname, "node_modules", name);
  const textOf = (name: string) => {
    const file = fs.readdirSync(directory(name)).find((f) => /^licen[cs]e/i.test(f));
    // Fail here rather than ship a part without its licence.
    if (!file) throw new Error(`No licence text in the package ${name}`);
    return fs.readFileSync(path.join(directory(name), file), "utf-8").trim();
  };
  const fromPackage = (name: string): Licence => {
    const { version, license } = JSON.parse(
      fs.readFileSync(path.join(directory(name), "package.json"), "utf-8"),
    ) as { version: string; license: string };
    return { name, version, identifier: license, text: textOf(name) };
  };
  const unseen = [
    // Copied into src/components/icons.generated.ts.
    "@material-symbols/svg-400",
    // The service worker is built separately, after the bundle.
    "workbox-core",
    "workbox-precaching",
    "workbox-routing",
    "workbox-strategies",
    // Its code that registers the service worker is a virtual module.
    "vite-plugin-pwa",
  ];
  return {
    name: "licence-texts",
    apply: "build",
    generateBundle: {
      order: "post",
      handler(_, bundle) {
        const list = bundle[LICENCE_LIST];
        if (list?.type !== "asset") throw new Error(`Vite did not write ${LICENCE_LIST}`);
        delete bundle[LICENCE_LIST];
        const licences = [
          ...(JSON.parse(String(list.source)) as Licence[]),
          ...unseen.map(fromPackage),
          // pdf.js brings polyfills of core-js along, without their licence.
          // This package is from the same project and has the same text.
          {
            name: "core-js",
            version: "in pdfjs-dist",
            identifier: "MIT",
            text: textOf("core-js-compat"),
          },
        ].sort((a, b) => a.name.localeCompare(b.name, "en"));
        const sections = licences.map(
          // Vite misses the text of a package with a second package.json inside, such as AG Grid.
          ({ name, version, identifier, text = textOf(name) }) =>
            `## ${name} - ${version} (${identifier})\n\n${text}\n`,
        );
        const source = [
          "# Open-source licences\n",
          "This app contains the packages below. The licences of the character maps, fonts and\n" +
            "image decoders that come with pdf.js are beside those files, below /assets/pdfjs/.\n",
          ...sections,
        ].join("\n");
        this.emitFile({ type: "asset", fileName: "licences.txt", source });
      },
    },
  };
}

/** The colour of the browser's bar until the app has started; see ThemeModeProvider. */
function themeColor(): Plugin {
  return {
    name: "theme-color",
    transformIndexHtml: () => [
      { tag: "meta", attrs: { name: "theme-color", content: surface.light.paper }, injectTo: "head" },
    ],
  };
}

/**
 * The installable app: manifest and service worker.
 *
 * SECURITY: documents are private, and what a service worker stores outlives
 * a sign-out. So it holds the app shell and nothing else. Never add
 * `runtimeCaching`, and keep `/api/` on the denylist: a request to `/api/` is
 * never answered from a cache nor written to one. `e2e/pwa.spec.ts` checks it.
 */
const pwa = VitePWA({
  // The new version waits until the user agrees; see src/pwa/UpdateNotice.tsx.
  registerType: "prompt",
  // Registered from the bundle: the Content-Security-Policy forbids inline scripts.
  injectRegister: false,
  // A sign-on proxy in front may want its cookie for the manifest as well.
  useCredentials: true,
  manifest: {
    id: "/",
    name: "Simple Paperless",
    short_name: "Paperless",
    description: "Your Paperless-ngx archive in virtual folders: a clean, mobile-friendly web client for your existing server.",
    lang: "en",
    display: "standalone",
    start_url: "/",
    scope: "/",
    theme_color: surface.light.paper,
    background_color: surface.light.default,
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  },
  // The globs below find the icons already.
  includeManifestIcons: false,
  workbox: {
    globPatterns: ["**/*.{html,js,css,woff2,svg,png}"],
    // pdf.js is large and of no use without a document: fetched when needed.
    globIgnores: ["assets/pdfjs/**", "assets/pdfjs-*.js", "assets/pdf.worker*.js"],
    navigateFallback: "/index.html",
    // Only the pages of the app. What it does not know, a sign-on in front may.
    navigateFallbackAllowlist: APP_ADDRESSES,
    // Not on the list above either. Said twice, because the rule is about private documents.
    navigateFallbackDenylist: [/^\/api\b/],
    cleanupOutdatedCaches: true,
    // One file to serve and to keep fresh.
    inlineWorkboxRuntime: true,
  },
});

export default defineConfig({
  plugins: [react(), pdfjsAssets(), licenceTexts(), themeColor(), pwa],
  define: { __APP_VERSION__: JSON.stringify(readVersion()) },
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  // The app is served under a self-only Content-Security-Policy: never inline
  // an asset as a `data:` URL.
  build: {
    assetsInlineLimit: 0,
    license: { fileName: LICENCE_LIST },
    // AG Grid is 1.4 MB in one piece and pdf.js 1.2 MB. Both load on demand and
    // cannot be split, so the default limit would warn on every build. A new
    // chunk above this one is worth a look.
    chunkSizeWarningLimit: 1400,
    rollupOptions: {
      output: {
        // Libraries that change rarely keep their cached files across releases.
        manualChunks(id) {
          if (/node_modules\/(react|react-dom|react-router|scheduler)\//.test(id)) return "react";
          if (/node_modules\/(@emotion|@mui\/(system|styled-engine|utils))\//.test(id)) return "mui";
          if (/node_modules\/(i18next[^/]*|react-i18next)\//.test(id)) return "i18n";
          if (/node_modules\/(ag-grid-[^/]+|ag-stack)\//.test(id)) return "ag-grid";
          // The service worker leaves this one out by its name.
          if (/node_modules\/pdfjs-dist\//.test(id)) return "pdfjs";
        },
      },
    },
  },
  // pdf.js starts its worker as a module and imports its decoders from it.
  worker: { format: "es" },
  server: {
    port: 5173,
    proxy: { "/api": { target: "http://localhost:8000", changeOrigin: false } },
  },
});
