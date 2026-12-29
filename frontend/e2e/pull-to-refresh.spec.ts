import type { Page } from "@playwright/test";
import { expect, openList, test } from "./fixtures";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const X = 195;

/** One finger from `from` to `to`, as the screen reports it. It stays down for `hold`. */
async function drag(page: Page, from: number, to: number, hold?: () => Promise<void>) {
  const session = await page.context().newCDPSession(page);
  const touch = (type: string, y?: number) =>
    session.send("Input.dispatchTouchEvent", {
      type: type as "touchStart",
      touchPoints: y === undefined ? [] : [{ x: X, y }],
    });
  await touch("touchStart", from);
  const steps = 12;
  for (let step = 1; step <= steps; step += 1) await touch("touchMove", from + ((to - from) * step) / steps);
  await hold?.();
  await touch("touchEnd");
  await session.detach();
}

const isList = (url: string) => /\/api\/v1\/documents\?/.test(url);
const scrolled = (page: Page) => page.locator(".ag-body-viewport").evaluate((viewport) => viewport.scrollTop);

test("refreshes the list when it is pulled down from its top", async ({ page }) => {
  await openList(page);
  const rows = page.locator(".ag-center-cols-container [role=row]");
  await expect(rows.first()).toBeVisible();

  // The answer waits until the mark has been seen at work.
  let answer = () => {};
  const seen = new Promise<void>((resolve) => (answer = resolve));
  const asked: string[] = [];
  await page.route(/\/api\/v1\/documents\?/, async (route) => {
    asked.push(route.request().url());
    await seen;
    await route.continue();
  });
  await drag(page, 300, 520, () => expect(page.getByTestId("pull-mark")).toBeInViewport());
  await expect(page.getByRole("progressbar", { name: "Refreshing…" })).toBeVisible();
  expect(new URL(asked[0]).searchParams.get("page")).toBe("1");
  answer();
  await expect(page.getByRole("progressbar", { name: "Refreshing…" })).toHaveCount(0);
  await expect(rows.first()).toBeVisible();
});

test("scrolls, and does not refresh, when the list is not at its top", async ({ page }) => {
  await openList(page);
  await expect(page.locator(".ag-center-cols-container [role=row]").first()).toBeVisible();
  // A finger moving up scrolls down.
  await drag(page, 600, 300);
  await expect.poll(() => scrolled(page)).toBeGreaterThan(100);
  const before = await scrolled(page);

  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await drag(page, 300, 520);
  await expect.poll(() => scrolled(page)).toBeLessThan(before);
  expect(requests.filter(isList)).toEqual([]);
  await expect(page.getByRole("progressbar", { name: "Refreshing…" })).toHaveCount(0);
});
