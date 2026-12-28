import type { Page } from "@playwright/test";
import { expect, signIn, test } from "./fixtures";

/** A gateway that loads lists of more than 150 documents while scrolling, 150 at a time. */
test.use({ baseURL: "http://localhost:8105" });

/** Other tests add and delete documents dated outside of these days, which would shift the pages. */
const UNTOUCHED = "created_from=2021-01-01&created_to=2026-12-14";

const rowAt = (page: Page, index: number) => page.locator(`.ag-center-cols-container [row-index="${index}"]`);

async function openLongList(page: Page) {
  await signIn(page);
  await expect(page.getByText(/^Loaded 150 of \d+$/)).toBeVisible();
  await page.goto(`/documents?${UNTOUCHED}`);
  await expect(page.getByText(/^Loaded 150 of \d+$/)).toBeVisible();
  await expect(rowAt(page, 0)).toBeVisible();
}

/** With the wheel, as far down as there are rows. */
async function scrollToEnd(page: Page) {
  await page.locator(".ag-body-viewport").hover();
  await page.mouse.wheel(0, 100_000);
}

test("loads a long list while scrolling, in the order of the server", async ({ page }) => {
  await openLongList(page);
  await scrollToEnd(page);
  await expect(page.getByText(/^Loaded 300 of \d+$/)).toBeVisible();
  // The new rows come below, and the place stays.
  await expect(rowAt(page, 149)).toBeInViewport();
  await scrollToEnd(page);
  await expect(page.getByText(/^3\d\d documents$/)).toBeVisible();
  await expect(page.getByText(/^Only the first/)).toHaveCount(0);

  const title = page.getByRole("columnheader", { name: "Title" });
  const answer = page.waitForResponse((response) => {
    const query = new URL(response.url()).searchParams;
    return query.get("ordering") === "title" && query.get("page") === "1";
  });
  await title.click();
  const { results } = (await (await answer).json()) as { results: { title: string }[] };
  await expect(page.getByText(/^Loaded 150 of \d+$/)).toBeVisible();
  await expect(title).toHaveAttribute("aria-sort", "ascending");
  await expect(rowAt(page, 0)).toBeInViewport();
  for (const [index, row] of results.slice(0, 10).entries()) {
    await expect(rowAt(page, index)).toContainText(row.title);
  }
});

test("says that only the first documents are grouped", async ({ page }) => {
  await openLongList(page);
  await page.getByRole("button", { name: "Group by" }).click();
  await page.getByRole("menuitemradio", { name: "Correspondent" }).click();
  await expect(page.getByText(/^Only the first 150 documents are grouped/)).toBeVisible();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("loads a long list while scrolling", async ({ page }) => {
    await openLongList(page);
    await scrollToEnd(page);
    await expect(page.getByText(/^Loaded 300 of \d+$/)).toBeVisible();
    // Not back at the top. The grid guesses the heights of rows it has not drawn: which one is last varies.
    await expect(rowAt(page, 0)).toHaveCount(0);
  });
});
