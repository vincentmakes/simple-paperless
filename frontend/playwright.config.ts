import fs from "node:fs";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

/**
 * Smoke tests against the real thing: the production build in `dist/`, served
 * by the gateway, in front of the fake Paperless-ngx with its demo archive.
 * `npm run test:e2e` builds first; `npx playwright test` takes what is there.
 */
const GATEWAY = 8103;
const FAKE = 8113;
/** A second gateway as it comes out of the box; see e2e/plain-http.spec.ts. */
const STRICT_GATEWAY = 8104;
/** One that calls the archive a long list, which loads while scrolling; see e2e/long-list.spec.ts. */
const LONG_LIST_GATEWAY = 8105;
/** One with single sign-on, whose identity provider is on another site; see e2e/sso.spec.ts. */
const SSO_GATEWAY = 8106;

const root = path.resolve(import.meta.dirname, "..");
const venv = path.join(root, "backend/.venv/bin/python");
const python = fs.existsSync(venv) ? venv : "python";
// A server left running by someone else would test the wrong build.
const server = { cwd: path.join(root, "backend"), reuseExistingServer: false, timeout: 60_000 };

/** The gateway in its production configuration, plus `env`. */
const gateway = (port: number, env: Record<string, string>) => ({
  ...server,
  command: `"${python}" -m uvicorn --factory app.main:create_app --port ${port} --log-level warning`,
  url: `http://localhost:${port}/`,
  env: {
    PAPERLESS_URL: `http://localhost:${FAKE}`,
    SECRET_KEY: "end-to-end-tests-only-not-a-secret",
    // Every test signs in, all of them from one address.
    LOGIN_RATE_LIMIT: "1000/minute",
    STATIC_DIR: path.join(import.meta.dirname, "dist"),
    ...env,
  },
});

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // A test that passes at the second attempt hides a problem.
  retries: 0,
  workers: process.env.CI ? 2 : 4,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: `http://localhost:${GATEWAY}`,
    locale: "en-US",
    trace: "off",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      ...server,
      command: `"${python}" -m fake_paperless --port ${FAKE}`,
      port: FAKE,
    },
    gateway(GATEWAY, { SESSION_COOKIE_SECURE: "false" }),
    gateway(STRICT_GATEWAY, {}),
    // Also the size of a page. With 100, the first one is so short that the second follows at once.
    gateway(LONG_LIST_GATEWAY, {
      SESSION_COOKIE_SECURE: "false",
      MAX_DOCUMENTS: "150",
      // A tag of the archive, for the test of the button that sets it.
      RESCAN_TAG: "To do",
    }),
    gateway(SSO_GATEWAY, {
      SESSION_COOKIE_SECURE: "false",
      // The same fake by another name, from which it makes the addresses of its identity provider. To the
      // browser that one is then another site than `localhost`, as in production, and the way back
      // from there shows which cookies come along.
      PAPERLESS_URL: `http://127.0.0.1:${FAKE}`,
      SSO_PROVIDER_ID: "fake-sso",
      SSO_CLIENT_SECRET: "fake-sso-secret",
    }),
  ],
});
