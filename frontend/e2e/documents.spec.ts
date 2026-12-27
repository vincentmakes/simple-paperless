import type { Page } from "@playwright/test";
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

test.describe("the preview beside the list", () => {
  /** Not the newest ones: another test adds a document of today and deletes it. */
  const OLDER = { search: "created_to=2025-12-31" };
  const panelOf = (page: Page) => page.getByRole("complementary", { name: "Document preview" });
  const titleIn = (page: Page) => panelOf(page).getByRole("heading");
  /** The title of a row, as the panel shows it. */
  const rowAt = (page: Page, index: number) => page.locator(`.ag-center-cols-container [row-index="${index}"]`);
  const titleAt = (page: Page, index: number) => rowAt(page, index).locator('[col-id="title"]').innerText();
  const openPreview = async (page: Page, index: number) => {
    await openList(page, OLDER);
    await rowAt(page, index).getByRole("button", { name: "Preview" }).click();
    await expect(titleIn(page)).toHaveText(await titleAt(page, index));
    await expectRenderedPdf(page);
  };

  test("shows a document and leaves the list in use", async ({ page }) => {
    await openPreview(page, 0);
    await expect(page).toHaveURL(/\/documents\?created_to/);
    const mark = () => rowAt(page, 0).evaluate((row) => getComputedStyle(row, "::after").width);
    expect(await mark()).toBe("3px");

    // A click shows another one instead of opening it.
    await rowAt(page, 3).locator('[col-id="title"]').getByText(await titleAt(page, 3)).click();
    await expect(titleIn(page)).toHaveText(await titleAt(page, 3));
    await expectRenderedPdf(page);
    await expect(page).toHaveURL(/\/documents\?created_to/);
    expect(await mark()).not.toBe("3px");

    // Ticking a document has nothing to do with looking at one.
    await rowAt(page, 1).getByRole("checkbox").click();
    await expect(titleIn(page)).toHaveText(await titleAt(page, 3));
    await page.getByRole("toolbar", { name: "1 selected" }).getByRole("button", { name: "Tags" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Close" }).focus();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(panelOf(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panelOf(page)).toHaveCount(0);
  });

  test("has the height of the window, above the bars and below dialogs", async ({ page }) => {
    await openPreview(page, 0);
    const window = page.viewportSize()!;
    const box = async () => (await panelOf(page).boundingBox())!;
    // It slides in.
    await expect.poll(async () => (await box()).x + (await box()).width).toBe(window.width);
    expect(await box()).toMatchObject({ y: 0, height: window.height });
    // Nothing of the app bar shows through, and the page has not grown.
    const atTop = await panelOf(page).evaluate((panel) => {
      const { left, right } = panel.getBoundingClientRect();
      return [left + 2, right - 80].every((x) => panel.contains(document.elementFromPoint(x, 10)));
    });
    expect(atTop).toBe(true);
    const spare = await page.evaluate(() => {
      const { scrollHeight, clientHeight, scrollWidth, clientWidth } = document.documentElement;
      return [scrollHeight - clientHeight, scrollWidth - clientWidth];
    });
    expect(spare).toEqual([0, 0]);

    // The bar is not under the panel, whether the list has room for it or not.
    await rowAt(page, 1).getByRole("checkbox").click();
    const bar = page.getByRole("toolbar", { name: "1 selected" });
    for (const width of [window.width, 1440, 768]) {
      await page.setViewportSize({ width, height: window.height });
      await bar.getByRole("button", { name: "Delete" }).click({ trial: true });
      await bar.getByRole("button", { name: "Clear selection" }).click({ trial: true });
    }
    await page.setViewportSize(window);

    const panelLeft = (await box()).x;
    await bar.getByRole("button", { name: "Correspondent" }).click();
    const dialog = page.getByRole("dialog");
    const cancel = dialog.getByRole("button", { name: "Cancel" });
    const cancelBox = (await cancel.boundingBox())!;
    expect(cancelBox.x + cancelBox.width).toBeGreaterThan(panelLeft);
    await cancel.click();
    await expect(dialog).toHaveCount(0);
    await expect(panelOf(page)).toBeVisible();
  });

  test("follows the arrow keys from the eye on", async ({ page }) => {
    await openPreview(page, 0);
    await page.keyboard.press("ArrowDown");
    await expect(titleIn(page)).toHaveText(await titleAt(page, 1));
    await page.keyboard.press("ArrowDown");
    await expect(titleIn(page)).toHaveText(await titleAt(page, 2));
    await page.keyboard.press("ArrowUp");
    await expect(titleIn(page)).toHaveText(await titleAt(page, 1));
    await expectRenderedPdf(page);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/documents\/\d+\?/);
  });

  test("works without a mouse", async ({ page }) => {
    await openList(page, OLDER);
    await page.getByRole("columnheader", { name: "Title" }).focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Tab");
    await expect(rowAt(page, 0).getByRole("button", { name: "Preview" })).toBeFocused();
    await page.keyboard.press("Space");
    await expect(titleIn(page)).toHaveText(await titleAt(page, 0));
    await expect(page.getByRole("toolbar", { name: /selected/ })).toHaveCount(0);
    await page.keyboard.press("Space");
    await expect(panelOf(page)).toHaveCount(0);

    // Closing from inside the panel goes back to the row.
    await page.keyboard.press("Space");
    await page.getByRole("button", { name: "Next document" }).focus();
    await page.keyboard.press("Enter");
    await expect(titleIn(page)).toHaveText(await titleAt(page, 1));
    await page.getByRole("button", { name: "Close preview" }).focus();
    await page.keyboard.press("Enter");
    await expect(panelOf(page)).toHaveCount(0);
    await expect(rowAt(page, 1).locator('[col-id="title"]')).toBeFocused();
  });

  test("is still there after the document was open", async ({ page }) => {
    await openPreview(page, 0);
    await page.locator(".ag-body-viewport").hover({ position: { x: 100, y: 200 } });
    await page.mouse.wheel(0, 1500);
    const top = () => page.locator(".ag-body-viewport").evaluate((el) => el.scrollTop);
    await expect.poll(top).toBeGreaterThan(1000);
    const before = await top();
    const title = await titleIn(page).innerText();
    await panelOf(page).getByRole("button", { name: "Open" }).click();
    await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
    await expect(panelOf(page)).toBeHidden();
    await page.goBack();
    await expect(titleIn(page)).toHaveText(title);
    expect(await top()).toBe(before);

    await panelOf(page).getByRole("button", { name: "Open" }).click();
    await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
    // The covered panel is not reachable either.
    await expect(page.locator("[inert]").filter({ has: page.locator('[aria-label="Document preview"]') })).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/\/documents\?created_to/);
    await expect(titleIn(page)).toHaveText(title);
    await expect(panelOf(page).getByRole("button", { name: "Open" })).toBeFocused();
  });

  test("opens a document with a double click", async ({ page }) => {
    await openPreview(page, 0);
    const title = await titleAt(page, 2);
    await rowAt(page, 2).locator('[col-id="title"]').getByText(title).dblclick();
    await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
    await page.goBack();
    await expect(titleIn(page)).toHaveText(title);
  });

  test("steps through the groups by its buttons", async ({ page }) => {
    await openList(page, OLDER);
    await page.getByRole("button", { name: "Group by" }).click();
    await page.getByRole("menuitemradio", { name: "Tags" }).click();
    await page.getByRole("button", { name: "Collapse all" }).click();
    await page.getByRole("button", { name: "Expand Contract" }).click();
    const eyes = page.getByRole("grid").getByRole("button", { name: "Preview" });
    await expect(eyes.first()).toBeVisible();
    const contracts = await eyes.count();
    await page.getByRole("button", { name: "Expand Health" }).click();
    await eyes.first().click();
    await expect(page.getByRole("button", { name: "Previous document" })).toBeDisabled();
    // Past the last contract it goes on in the next open group.
    const seen = new Set([await titleIn(page).innerText()]);
    for (let i = 0; i < contracts; i += 1) {
      await page.getByRole("button", { name: "Next document" }).click();
      await expect.poll(async () => seen.has(await titleIn(page).innerText())).toBe(false);
      seen.add(await titleIn(page).innerText());
    }
    const shown = page.locator('.ag-row:has(button[aria-pressed="true"])');
    await expect(shown.first()).toBeInViewport();
    await expect(shown).toHaveAttribute("row-id", /:\d+$/);
    for (let i = 0; i < contracts; i += 1) {
      await page.getByRole("button", { name: "Previous document" }).click();
    }
    await expect(page.getByRole("button", { name: "Previous document" })).toBeDisabled();
  });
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
    // A tap opens the document, on its preview.
    await expect(page.getByRole("button", { name: "Preview" })).toHaveCount(0);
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
