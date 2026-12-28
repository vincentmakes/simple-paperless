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
    // Only with --coverage: `npm run coverage`, and CI on main for the badge in the README.
    coverage: {
      provider: "v8",
      // The whole client, so that a file no test imports counts as not covered.
      include: ["src/**/*.{ts,tsx}"],
      exclude: [
        "src/**/*.test.{ts,tsx}",
        "src/test/**",
        "src/**/testRows.ts",
        // Drawings, written by `npm run gen:icons`.
        "src/components/icons.generated.ts",
      ],
      // The totals for the log, and for CI to read.
      reporter: ["text-summary", "json-summary"],
    },
  },
});
