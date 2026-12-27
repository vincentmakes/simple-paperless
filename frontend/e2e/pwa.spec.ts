import http from "node:http";
import type { AddressInfo } from "node:net";
import type { Page } from "@playwright/test";
import { expect, expectRenderedPdf, listReady, openList, test } from "./fixtures";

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
  let extra = "";
  const server = http.createServer(async (request, response) => {
    // Playwright cannot replace a service worker's script for an update check.
    const answer = await fetch(gateway + request.url);
    const body = Buffer.from(await answer.arrayBuffer());
    const headers = Object.fromEntries(
      [...answer.headers].filter(([name]) => !/^(content-length|date|server)$/.test(name)),
    );
    response.writeHead(answer.status, headers);
    response.end(request.url === "/sw.js" ? Buffer.concat([body, Buffer.from(extra)]) : body);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://localhost:${(server.address() as AddressInfo).port}`,
    release: () => void (extra = "\n// the next version"),
    close: () => {
      server.closeAllConnections();
      server.close();
    },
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
