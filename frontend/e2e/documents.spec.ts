import { expect, expectRenderedPdf, listReady, makePdf, openList, test, unique } from "./fixtures";

test("lists the archive", async ({ page }) => {
  await openList(page);
  const count = await page.getByText(/^[\d,]+ documents$/).innerText();
  // Other tests add and delete a few of the 319 it starts with.
  expect(parseInt(count, 10)).toBeGreaterThan(300);
  const row = page.getByRole("row", { name: /Letter from the housing association/ });
  await expect(row).toBeVisible();
  // The app's words, not the grid's own.
  await expect(row.getByRole("checkbox")).toHaveAccessibleName(/^Press Space to select this document/);
});

test("groups by tag, and folds a group", async ({ page }) => {
  await openList(page);
  await page.getByRole("button", { name: "Group by" }).click();
  await page.getByRole("menuitemradio", { name: "Tags" }).click();
  const bank = page.getByRole("button", { name: "Collapse Bank" });
  await expect(bank).toBeVisible();
  await page.getByRole("button", { name: "Collapse all" }).click();
  await expect(page.getByRole("button", { name: "Expand Car" })).toBeVisible();
  const cells = page.getByRole("grid").getByRole("gridcell", { name: "Bank" });
  await expect(cells).toHaveCount(0);
  await page.getByRole("button", { name: "Expand Bank" }).click();
  await expect(bank).toBeVisible();
  await expect(cells.first()).toBeVisible();
  await bank.click();
  await expect(cells).toHaveCount(0);
});

test("filters by a tag, in the address too", async ({ page }) => {
  await openList(page);
  await page.getByRole("checkbox", { name: /^Car, / }).click();
  await expect(page).toHaveURL(/\/documents\?tags_any=\d+$/);
  const chips = page.getByRole("group", { name: "Active filters" });
  await expect(chips.getByText("Car")).toBeVisible();
  await expect(page.getByRole("row", { name: /housing association/ })).toHaveCount(0);
  await page.reload();
  await expect(chips.getByText("Car")).toBeVisible();
  await chips.getByRole("button", { name: "Remove filter Car", exact: true }).click();
  await expect(page).toHaveURL(/\/documents$/);
  await expect(page.getByRole("row", { name: /housing association/ })).toBeVisible();
});

test("searches the text of the documents", async ({ page }) => {
  await openList(page);
  await page.getByRole("textbox", { name: "Search documents" }).fill("housing association");
  await expect(page).toHaveURL(/query=housing/);
  await expect(page.getByText("Sorted by relevance")).toBeVisible();
  await expect(page.getByRole("row", { name: /housing association/ }).first()).toBeVisible();
  await page.getByRole("textbox", { name: "Search documents" }).fill("nothing-has-this-word");
  await expect(page.getByText("No documents match")).toBeVisible();
});

test("uploads a PDF, opens, renames and deletes it", async ({ page }) => {
  const missing: string[] = [];
  page.on("response", (response) => {
    if (response.status() === 404) missing.push(response.url());
  });
  const title = unique("Smoke test");
  await openList(page);
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .locator('input[type="file"]')
    .first()
    .setInputFiles({ name: "smoke.pdf", mimeType: "application/pdf", buffer: makePdf(title) });
  await dialog.getByLabel("Title").fill(title);
  await dialog.getByRole("button", { name: "Upload 1 file" }).click();
  await dialog.getByRole("button", { name: /^Open/ }).click();
  await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
  await expectRenderedPdf(page);

  await page.getByLabel("Title").fill(`${title} renamed`);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Changes saved")).toBeVisible();
  await page.getByRole("button", { name: "Back to documents" }).click();
  // The list is sorted by date, and this one has today's or none.
  await page.getByRole("textbox", { name: "Search documents" }).fill(title);
  const row = page.getByRole("row", { name: new RegExp(`${title} renamed`) });
  await expect(row).toBeVisible();

  await row.getByText(`${title} renamed`).click();
  missing.length = 0;
  await page.getByRole("button", { name: "Delete document" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Document moved to the trash")).toBeVisible();
  await expect(row).toHaveCount(0);
  // The list took it away by itself, without asking for a document that is gone.
  expect(missing).toEqual([]);
});

test("shows a document of the archive", async ({ page }) => {
  await openList(page);
  await page.getByText("Letter from the housing association").click();
  await expect(page).toHaveURL(/\/documents\/\d+$/);
  await expectRenderedPdf(page);
  await page.getByRole("tab", { name: "Text" }).click();
  await expect(page.getByRole("button", { name: "Copy text" })).toBeVisible();
  await page.getByRole("button", { name: "Back to documents" }).click();
  await listReady(page);
});

test("shows a picture", async ({ page }) => {
  await openList(page);
  await page.getByRole("textbox", { name: "Search documents" }).fill("apple cake");
  await page.getByRole("row", { name: /apple cake recipe/ }).getByText("apple cake recipe").click();
  const picture = page.locator("main img, [role=main] img").first();
  await expect(picture).toBeVisible();
  await expect
    .poll(() => picture.evaluate((img) => (img as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
});

test("offers nothing to change to someone who may only look", async ({ page }) => {
  await openList(page, { user: "reader" });
  await expect(page.getByRole("button", { name: "Upload" })).toHaveCount(0);
  await expect(page.getByRole("grid").getByRole("checkbox")).toHaveCount(0);
  await page.getByText("Letter from the housing association").click();
  await expectRenderedPdf(page);
  await expect(page.getByText("Date created")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Delete document" })).toHaveCount(0);
  await page.goto("/manage/tags");
  await expect(page.getByRole("textbox", { name: "Search tags" })).toBeVisible();
  await expect(page.getByRole("button", { name: "New tag" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^(Edit|Delete|Actions for) / })).toHaveCount(0);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("has a bottom navigation, composite rows and a filter sheet", async ({ page }) => {
    await openList(page);
    const nav = page.getByRole("navigation", { name: "Main navigation" });
    const box = await nav.boundingBox();
    expect(box && box.y + box.height).toBeCloseTo(844, 0);
    // One cell per document: no columns, and nothing to scroll sideways to.
    await expect(page.getByRole("columnheader", { name: "Correspondent" })).toHaveCount(0);
    await expect(page.getByText(/^Fibernet · /).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

    await page.getByRole("button", { name: "Show filters" }).tap();
    const sheet = page.getByRole("dialog", { name: "Filters" });
    await sheet.getByRole("checkbox", { name: /^Car, / }).click();
    await sheet.getByRole("button", { name: /^Show [\d,]+ documents?$/ }).tap();
    await expect(sheet).toHaveCount(0);
    await expect(page).toHaveURL(/tags_any=/);
    await expect(page.getByRole("button", { name: "Show filters, 1 active" })).toBeVisible();

    // The chip is slim, but a finger may miss its button by a little.
    const remove = page.getByRole("button", { name: "Remove filter Car" });
    const missed = () =>
      remove.evaluate((button) => {
        const { x, y, width, height } = button.getBoundingClientRect();
        const edges = [[0, -21.5], [0, 21.5], [-21.5, 0], [21.5, 0]];
        return edges.filter(
          ([dx, dy]) =>
            document.elementFromPoint(x + width / 2 + dx, y + height / 2 + dy) !== button,
        );
      });
    // Until the sheet is gone, its backdrop is on top.
    await expect.poll(missed).toEqual([]);

    await nav.getByRole("link", { name: "Settings" }).tap();
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  });
});
