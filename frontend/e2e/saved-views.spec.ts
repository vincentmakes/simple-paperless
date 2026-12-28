import type { Page } from "@playwright/test";
import { expect, openList, test, unique } from "./fixtures";

const list = (page: Page) => page.getByRole("list", { name: "Saved views" });
const row = (page: Page, name: string) => list(page).getByRole("button", { name: new RegExp(`^${name}`) });
const chips = (page: Page) => page.getByRole("group", { name: "Active filters" });
const count = (page: Page, text: string) => expect(page.getByText(text, { exact: true })).toBeVisible();
const openTab = async (page: Page, name: string) => {
  await page.getByRole("tab", { name: new RegExp(`^${name}`) }).click();
  await expect(page.getByRole("tabpanel", { name: new RegExp(`^${name}`) })).toBeVisible();
};
const viewMenu = async (page: Page, view: string, item: string) => {
  await page.getByRole("button", { name: `Actions for ${view}` }).click();
  await page.getByRole("menuitem", { name: item }).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
};
/** Whatever happened in the test: the server is shared. */
const cleanUp = (page: Page, name: string) =>
  page.evaluate(async (start) => {
    const headers = { "X-Requested-With": "SimplePaperless" };
    const { results } = await (await fetch("/api/v1/saved-views")).json();
    for (const view of results.filter((v: { name: string }) => v.name.startsWith(start))) {
      await fetch(`/api/v1/saved-views/${view.id}`, { method: "DELETE", headers });
    }
  }, name);

test("saves the list as a view, changes, renames and deletes it", async ({ page }) => {
  const name = unique("E2E view");
  await openList(page, { search: "document_types=1&created_from=2026-01-01" });
  try {
    await openTab(page, "Views");
    await page.getByRole("button", { name: "Save current view" }).click();
    await page.getByRole("textbox", { name: "Name" }).fill(name);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page).toHaveURL(/\?document_types=1&created_from=2026-01-01&view=\d+$/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(row(page, name)).toHaveAttribute("aria-current", "true");

    await page.reload();
    await expect(row(page, name)).toHaveAttribute("aria-current", "true");
    await expect(chips(page)).toContainText(name);
    const differs = page.getByText("The list differs from this view.");
    await expect(differs).toHaveCount(0);

    // Changed by a filter, and saved with it.
    await chips(page).getByRole("button", { name: /^Remove filter Created/ }).click();
    await expect(differs).toBeVisible();
    await page.getByRole("button", { name: "Update", exact: true }).click();
    await expect(page.getByText("View updated")).toBeVisible();
    await expect(differs).toHaveCount(0);
    await expect(page).toHaveURL(/\?document_types=1&view=\d+$/);

    // Changed by the order, and put back.
    const title = page.getByRole("columnheader", { name: "Title" });
    await title.click();
    await expect(title).toHaveAttribute("aria-sort", "ascending");
    await expect(differs).toBeVisible();
    await page.getByRole("button", { name: "Reset", exact: true }).click();
    await expect(differs).toHaveCount(0);
    await expect(page.getByRole("columnheader", { name: "Created" })).toHaveAttribute("aria-sort", "descending");

    await viewMenu(page, name, "Rename");
    await page.getByRole("textbox", { name: "Name" }).fill(`${name} B`);
    await page.getByRole("button", { name: "Rename", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(row(page, `${name} B`)).toBeVisible();

    await viewMenu(page, `${name} B`, "Delete");
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
    await expect(row(page, name)).toHaveCount(0);
    await expect(page).toHaveURL(/\?document_types=1$/);
  } finally {
    await cleanUp(page, name);
  }
});

test("opens a view that is only partly shown, and says so", async ({ page }) => {
  await openList(page);
  await openTab(page, "Views");
  await row(page, "Contracts with a notice period").click();
  await expect(page).toHaveURL(/\?tags_all=9&view=5$/);
  await expect(page.getByText(/^1 rule of this view was made in Paperless-ngx/)).toBeVisible();
  const link = page.getByRole("link", { name: "Open in Paperless-ngx" });
  await expect(link).toHaveAttribute("href", /\/view\/5$/);
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");
});

test("lets a reader open a shared view, and nothing more", async ({ page }) => {
  await openList(page, { user: "reader" });
  await openTab(page, "Views");
  await expect(list(page).getByRole("listitem")).toHaveText(["FinanceShared"]);
  await row(page, "Finance").click();
  await count(page, "101 documents");
  await page.getByRole("columnheader", { name: "Title" }).click();
  await expect(page.getByRole("button", { name: "Reset", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Update", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Actions for/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save current view" })).toHaveCount(0);
});

test("hides a column from the sidebar, and remembers it with the tab", async ({ page }) => {
  await openList(page);
  const header = page.getByRole("columnheader", { name: "Correspondent" });
  await expect(header).toBeVisible();
  await openTab(page, "Columns");
  await page.getByRole("checkbox", { name: "Correspondent" }).click();
  await expect(header).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("tab", { name: "Columns, changed" })).toHaveAttribute("aria-selected", "true");
  await expect(header).toHaveCount(0);
  await page.getByRole("button", { name: "Reset columns" }).click();
  await expect(header).toBeVisible();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("opens a view from the filter sheet", async ({ page }) => {
    await openList(page);
    await page.getByRole("button", { name: "Show filters" }).tap();
    const sheet = page.getByRole("dialog", { name: "Filters and views" });
    // It slides in: wait until it stands at the bottom before touching what is inside.
    await expect.poll(async () => {
      const box = await sheet.boundingBox();
      return box && Math.round(box.y + box.height);
    }).toBe(844);
    await sheet.getByRole("tab", { name: "Views" }).tap();
    await row(page, "Finance").tap();
    await expect(sheet).toHaveCount(0);
    await expect(page).toHaveURL(/view=3$/);
    await count(page, "101 documents");
    await expect(page.getByRole("button", { name: "Leave view Finance" })).toBeVisible();
  });
});
