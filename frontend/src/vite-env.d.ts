/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/vanillajs" />

interface ImportMetaEnv {
  /** "true" in the demo's build only (`npm run build:demo`, see `.env.demo`). */
  readonly VITE_DEMO_ACCOUNTS?: string;
}

declare const __APP_VERSION__: string;
