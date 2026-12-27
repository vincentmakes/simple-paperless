/// <reference types="vitest/config" />
import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify("0.0.0-test") },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      // The service worker plugin runs in real builds only.
      "virtual:pwa-register": path.resolve(__dirname, "./src/test/pwaRegister.ts"),
    },
  },
  test: {
    globals: true,
    environment: "jsdom",
    setupFiles: "./src/test/setup.ts",
    css: false,
    testTimeout: 15_000,
    restoreMocks: false,
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
