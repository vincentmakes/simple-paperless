import http from "node:http";
import { buffer } from "node:stream/consumers";
import type { Page } from "@playwright/test";
import { expect, expectRenderedPdf, listReady, openList, startStandIn, test } from "./fixtures";

/** Resolves once the service worker has stored the app shell and is active. */
const shellStored = (page: Page) =>
  page.evaluate(async () => {
    const { active } = await navigator.serviceWorker.ready;
    if (active?.state === "activated") return;
    await new Promise<void>((resolve) =>
      active?.addEventListener("statechange", () => active.state === "activated" && resolve()),
    );
  });

const cachedPaths = (page: Page) =>
  page.evaluate(async () => {
    const caches_ = await Promise.all((await caches.keys()).map((key) => caches.open(key)));
    const requests = await Promise.all(caches_.map((cache) => cache.keys()));
    return requests.flat().map(({ url }) => new URL(url).pathname);
  });

test("can be installed", async ({ page }) => {
  await page.goto("/");
  await shellStored(page);
  await page.reload();
  const cdp = await page.context().newCDPSession(page);
  const manifest = await cdp.send("Page.getAppManifest");
  expect(manifest.errors).toEqual([]);
  expect(JSON.parse(manifest.data ?? "")).toMatchObject({
    name: "Simple Paperless",
    display: "standalone",
    start_url: "/",
  });
  const { installabilityErrors } = await cdp.send("Page.getInstallabilityErrors");
  // Playwright's browser contexts are private windows, which never install anything.
  expect(installabilityErrors.filter((e) => e.errorId !== "in-incognito")).toEqual([]);
});

test("stores the app and never a document", async ({ page }) => {
  await openList(page);
  await shellStored(page);
  const intercepted: string[] = [];
  page.on("response", (response) => {
    const { pathname } = new URL(response.url());
    if (pathname.startsWith("/api") && response.fromServiceWorker()) intercepted.push(pathname);
  });
  // From here on the page is under the service worker's control.
  await page.reload();
  await listReady(page);
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  await page.getByText("Letter from the housing association").click();
  await expectRenderedPdf(page);
  await page.goto("/settings");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByLabel("Username")).toBeVisible();

  expect(intercepted).toEqual([]);
  // Signing out clears the browser's cache, but not the installed app.
  expect(await page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration()))).toBe(true);
  const paths = await cachedPaths(page);
  expect(paths).toContain("/index.html");
  expect(paths.filter((path) => path.startsWith("/api"))).toEqual([]);
  // Large, and of no use without a document.
  expect(paths.filter((path) => /pdf\.worker|pdfjs/.test(path))).toEqual([]);
});

test("shows the licences of what the build contains", async ({ page }) => {
  await openList(page);
  await shellStored(page);
  // The service worker answers other addresses with the app.
  await page.goto("/settings");
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  const popup = page.waitForEvent("popup");
  await page.getByRole("link", { name: "Open-source licences" }).click();
  const licences = await popup;
  await licences.waitForLoadState();
  expect(await licences.evaluate(() => document.contentType)).toBe("text/plain");
  const sections = (await licences.locator("body").innerText()).split(/^## /m).slice(1);
  const sectionOf = (name: string) => sections.find((s) => s.startsWith(`${name} - `)) ?? "";

  expect(sectionOf("@fontsource-variable/inter")).toContain("SIL OPEN FONT LICENSE Version 1.1");
  for (const name of ["pdfjs-dist", "@material-symbols/svg-400"]) {
    expect(sectionOf(name)).toMatch(/Apache License\s+Version 2\.0[\s\S]+END OF TERMS AND CONDITIONS/);
  }
  for (const name of ["react", "@mui/material", "ag-grid-community", "core-js"]) {
    expect(sectionOf(name)).toContain("Permission is hereby granted");
  }
  // Each Workbox module leaves its name in the service worker.
  const worker = await (await page.request.get("/sw.js")).text();
  const modules = new Set([...worker.matchAll(/workbox:([a-z-]+):/g)].map(([, name]) => name));
  expect(modules.size).toBeGreaterThan(0);
  for (const name of modules) {
    expect(sectionOf(`workbox-${name}`)).toContain("Permission is hereby granted");
  }
  expect(await cachedPaths(page)).not.toContain("/licences.txt");
});

test("starts without a connection, and says so", async ({ page, context }) => {
  await openList(page);
  await shellStored(page);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText("The server cannot be reached. Check your connection.")).toBeVisible();
  await context.setOffline(false);
  await page.getByRole("button", { name: "Try again" }).click();
  await listReady(page);
});

/** Passes everything on to the gateway, and can bring out a new service worker. */
async function startReleaseServer(gateway: string) {
  const { hostname, port } = new URL(gateway);
  let extra = () => "";
  // Playwright cannot replace a service worker's script for an update check.
  const server = await startStandIn((path, _, response) => {
    // A connection of its own: the gateway closes an idle one at some point, perhaps under a request.
    const upstream = http.get({ hostname, port, path, agent: false }, async (answer) => {
      const body = await buffer(answer);
      const headers = Object.fromEntries(
        Object.entries(answer.headers).filter(([name]) => !/^(content-length|date|server)$/.test(name)),
      );
      response.writeHead(answer.statusCode ?? 502, headers);
      response.end(path === "/sw.js" ? Buffer.concat([body, Buffer.from(extra())]) : body);
    });
    upstream.on("error", () => response.destroy());
  });
  let copies = 0;
  return {
    ...server,
    release: () => void (extra = () => "\n// the next version"),
    /** From now on every request gets another copy, as from a cache in front that takes turns. */
    deliverChangingCopies: () => void (extra = () => `\n// copy ${++copies}`),
  };
}

test("offers a new version, and loads it when asked to", async ({ page, baseURL }) => {
  const server = await startReleaseServer(baseURL ?? "");
  const notice = page.getByRole("alert").filter({ hasText: "A new version is available." });
  const hasWaiting = () =>
    page.evaluate(async () => (await navigator.serviceWorker.ready).waiting !== null);
  try {
    await page.goto(server.url);
    await shellStored(page);
    await page.reload();
    await expect(page.getByLabel("Username")).toBeVisible();
    await expect(notice).toHaveCount(0);

    server.release();
    await page.reload();
    await expect(notice).toBeVisible();
    // Nothing happens before someone agrees.
    expect(await hasWaiting()).toBe(true);
    const reloaded = page.waitForEvent("load");
    await notice.getByRole("button", { name: "Reload" }).click();
    await reloaded;
    await expect(page.getByLabel("Username")).toBeVisible();
    expect(await hasWaiting()).toBe(false);
  } finally {
    server.close();
  }
});

test("does not offer the same version again after every reload", async ({ page, baseURL }) => {
  const server = await startReleaseServer(baseURL ?? "");
  const notice = page.getByRole("alert").filter({ hasText: "A new version is available." });
  const hasWaiting = () =>
    page.evaluate(async () => (await navigator.serviceWorker.ready).waiting !== null);
  let questions = 0;
  page.on("response", (response) => {
    if (new URL(response.url()).pathname === "/api/v1/health" && response.ok()) questions += 1;
  });
  const stayedQuiet = async (asked: number) => {
    await expect(page.getByLabel("Username")).toBeVisible();
    // The browser has found another "new version" once more …
    await expect.poll(hasWaiting).toBe(true);
    // … and the page had the time to say so.
    await page.waitForTimeout(1500);
    await expect(notice, `after ${questions - asked} answers to /health`).toHaveCount(0);
    expect(questions).toBeGreaterThan(asked);
  };
  try {
    await page.goto(server.url);
    await shellStored(page);
    server.deliverChangingCopies();
    await page.reload();
    await expect(notice).toBeVisible();
    expect(questions).toBe(0);

    const reloaded = page.waitForEvent("load");
    await notice.getByRole("button", { name: "Reload" }).click();
    await reloaded;
    await stayedQuiet(0);
    for (let visit = 0; visit < 2; visit += 1) {
      const asked = questions;
      await page.reload();
      await stayedQuiet(asked);
    }
  } finally {
    server.close();
  }
});
