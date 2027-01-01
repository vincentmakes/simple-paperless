import type { Locator, Page } from "@playwright/test";
import { colourOf, expect, expectRenderedPdf, listReady, makePdf, openList, test, touchSize, unique } from "./fixtures";
import {
  cellOf,
  cellsOf,
  documentRows,
  focusIsOnCell,
  groupBars,
  groupHeaders,
  headerCell,
  headerCells,
  idsInOrder,
  inboxCell,
  previewedRows,
  resizeHandle,
  rowAt,
  rowOf,
  scroller,
  scrollTo,
  scrollToPart,
  scrollTop,
} from "./grid";

const HEADERS = { "X-Requested-With": "SimplePaperless" };

/** Documents of its own for each test: the others look at those of the archive. */
async function withOwnDocuments(
  page: Page,
  titles: { title: string; created: string }[],
  run: (ids: number[]) => Promise<void>,
) {
  await openList(page);
  const headers = { ...HEADERS, Origin: new URL(page.url()).origin };
  const ids: number[] = [];
  const find = async (title: string) => {
    const found = await page.request.get("/api/v1/documents", { params: { query: title } });
    const { results } = (await found.json()) as { results: { id: number; title: string }[] };
    return results.find((document) => document.title === title)?.id;
  };
  try {
    for (const { title, created } of titles) {
      const file = { name: "quick.pdf", mimeType: "application/pdf", buffer: makePdf(title) };
      const answer = await page.request.post("/api/v1/documents/upload", {
        headers,
        multipart: { file, title, created },
      });
      expect(answer.ok()).toBe(true);
    }
    for (const { title } of titles) {
      // The server takes a moment to read it.
      await expect(async () => {
        const id = await find(title);
        expect(id).toBeDefined();
        ids.push(id!);
      }).toPass();
    }
    await run(ids);
  } finally {
    for (const id of ids) await page.request.delete(`/api/v1/documents/${id}`, { headers });
  }
}

test("lists the archive", async ({ page }) => {
  await openList(page);
  const count = await page.getByText(/^[\d,]+ documents$/).innerText();
  // Other tests add and delete a few of the 375 it starts with.
  expect(parseInt(count, 10)).toBeGreaterThan(350);
  const row = page.getByRole("row", { name: /Letter from the housing association/ });
  await expect(row).toBeVisible();
  // The app's words, not the grid's own.
  await expect(row.getByRole("checkbox")).toHaveAccessibleName(/^Press Space to select this document/);
});

test("groups by tag, and folds a group", async ({ page }) => {
  await openList(page);
  await page.getByRole("button", { name: "Group by" }).click();
  await page.getByRole("menuitemradio", { name: "Tags" }).click();
  // The filter in the sidebar has the same tree.
  const car = page.getByRole("treegrid").getByRole("button", { name: "Collapse Car", exact: true });
  const closed = page.getByRole("treegrid").getByRole("button", { name: "Expand Car", exact: true });
  await expect(car).toBeVisible();
  await page.getByRole("button", { name: "Collapse all" }).click();
  await expect(closed).toBeVisible();
  const cells = page.getByRole("treegrid").getByRole("gridcell", { name: "Car" });
  await expect(cells).toHaveCount(0);
  await closed.click();
  await expect(car).toBeVisible();
  await expect(cells.first()).toBeVisible();
  await car.click();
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

test("says what left the inbox above the bar, which stays for the others", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const name = unique("Mixed");
  const documents = [1, 2].map((n) => ({ title: `${name} ${n}`, created: `2020-05-0${n}` }));
  await withOwnDocuments(page, documents, async (ids) => {
    // The server puts a new document in the inbox by itself.
    const taken = await page.request.patch(`/api/v1/documents/${ids[1]}`, {
      headers: { ...HEADERS, Origin: new URL(page.url()).origin },
      data: { remove_inbox_tags: true },
    });
    expect(taken.ok()).toBe(true);
    await page.goto(`/documents?query=${encodeURIComponent(name)}`);
    for (const id of ids) {
      await rowOf(page, id).getByRole("checkbox").click();
    }
    const outOfInbox = /^Out of inbox/;
    await page.getByRole("toolbar", { name: "2 selected" }).getByRole("button", { name: outOfInbox }).click();

    const message = page.getByRole("alert");
    await expect(message).toHaveText("1 document is now out of the inbox");
    const bar = page.getByRole("toolbar", { name: "1 selected" });
    await expect(bar.getByRole("button", { name: outOfInbox })).toHaveCount(0);
    await expect(rowOf(page, ids[1]).getByRole("checkbox")).toBeChecked();
    // It grows into place.
    await expect
      .poll(async () => {
        const [above, below] = [(await message.boundingBox())!, (await bar.boundingBox())!];
        return above.y + above.height <= below.y;
      })
      .toBe(true);
  });
});

test.describe("the preview beside the list", () => {
  /** Not the newest ones: another test adds a document of today and deletes it. */
  const OLDER = { search: "created_to=2025-12-31" };
  const panelOf = (page: Page) => page.getByRole("complementary", { name: "Document preview" });
  const titleIn = (page: Page) => panelOf(page).getByRole("heading");
  /** The title of a row, as the panel shows it. */
  const titleAt = (page: Page, index: number) => cellOf(rowAt(page, index), "title").innerText();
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
    await cellOf(rowAt(page, 3), "title").getByText(await titleAt(page, 3)).click();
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
    await expect(cellOf(rowAt(page, 1), "title")).toBeFocused();
  });

  test("is still there after the document was open", async ({ page }) => {
    await openPreview(page, 0);
    await scroller(page).hover({ position: { x: 100, y: 200 } });
    await page.mouse.wheel(0, 1500);
    const top = () => scrollTop(page);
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
    await cellOf(rowAt(page, 2), "title").getByText(title).dblclick();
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
    const eyes = page.getByRole("treegrid").getByRole("button", { name: "Preview" });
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
    const shown = previewedRows(page);
    await expect(shown.first()).toBeInViewport();
    await expect(shown).toHaveAttribute("row-id", /:\d+$/);
    for (let i = 0; i < contracts; i += 1) {
      await page.getByRole("button", { name: "Previous document" }).click();
    }
    await expect(page.getByRole("button", { name: "Previous document" })).toBeDisabled();
  });
});

test("turns a PDF, and shows the turned page in the preview and on the full page", async ({ page }) => {
  const title = unique("Upside down");
  await withOwnDocuments(page, [{ title, created: "2020-04-01" }], async ([id]) => {
    const address = `/api/v1/documents/${id}`;
    const { file_version: version } = await (await page.request.get(address)).json();
    await page.goto(`/documents?query=${encodeURIComponent(title)}`);
    await documentRows(page).getByRole("button", { name: "Preview" }).click();
    const panel = page.getByRole("complementary", { name: "Document preview" });
    const wide = async (of: Locator) => {
      const { width, height } = (await of.getByTestId("preview-page-box").first().boundingBox())!;
      return width > height;
    };
    await expectRenderedPdf(page);
    expect(await wide(panel)).toBe(false);

    const turn = panel.getByRole("button", { name: "Rotate right" });
    await turn.click();
    await expect(turn).toHaveAttribute("aria-busy", "true");
    await expect(page.getByText(`“${title}” rotated`)).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => wide(panel).catch(() => false)).toBe(true);
    await expectRenderedPdf(page);
    // The page came with a toolbar of its own.
    await expect(turn).toBeFocused();
    await expect(turn).toHaveAttribute("aria-busy", "false");
    expect((await (await page.request.get(address)).json()).file_version).not.toBe(version);

    await panel.getByRole("button", { name: "Open", exact: true }).click();
    const opened = page.getByTestId("document-overlay");
    await expect.poll(() => wide(opened).catch(() => false)).toBe(true);
    await expect(opened.getByRole("button", { name: "Rotate left" })).toBeVisible();
  });
});

test.describe("editing in the preview", () => {
  const panelOf = (page: Page) => page.getByRole("complementary", { name: "Document preview" });

  async function withOwnDocument(
    page: Page,
    run: (title: string, row: Locator, id: number) => Promise<void>,
  ) {
    const title = unique("Quick edit");
    await withOwnDocuments(page, [{ title, created: "2020-05-06" }], async ([id]) => {
      await page.goto(`/documents?query=${encodeURIComponent(title)}`);
      const row = rowOf(page, id);
      await row.getByRole("button", { name: "Preview" }).click();
      await expect(panelOf(page).getByRole("heading", { name: title })).toBeVisible();
      await expectRenderedPdf(page);
      await run(title, row, id);
    });
  }

  test("keeps a tag that was added elsewhere after the list was loaded", async ({ page }) => {
    await withOwnDocument(page, async (_title, row, id) => {
      const panel = panelOf(page);
      await panel.getByRole("button", { name: "Close preview" }).click();
      await expect(panel).toHaveCount(0);
      const { results: tags } = await (await page.request.get("/api/v1/tags")).json();
      const idOf = (name: string) => tags.find((tag: { name: string }) => tag.name === name).id;
      const headers = { ...HEADERS, Origin: new URL(page.url()).origin };
      const answer = await page.request.patch(`/api/v1/documents/${id}`, {
        headers,
        data: { tags: [idOf("Health")] },
      });
      expect(answer.ok()).toBe(true);
      // The list knows nothing of it.
      await expect(row.getByText("Health", { exact: true })).toHaveCount(0);
      await row.getByRole("button", { name: "Preview" }).click();
      await panel.getByRole("button", { name: "Add tag" }).click();
      await page.getByRole("dialog", { name: "Add tag" }).getByRole("option", { name: /^Car \d/ }).click();
      await expect(row.getByText("Car", { exact: true })).toBeVisible();
      await expect(row.getByText("Health", { exact: true })).toBeVisible();
      const stored = await (await page.request.get(`/api/v1/documents/${id}`)).json();
      expect(new Set(stored.tags)).toEqual(new Set([idOf("Health"), idOf("Car")]));
    });
  });

  test("goes on where it was after an edit has moved the row", async ({ page }) => {
    const name = unique("In order");
    const titles = [1, 2, 3, 4].map((n) => ({ title: `${name} ${n}`, created: `2020-05-0${9 - n}` }));
    await withOwnDocuments(page, titles, async (ids) => {
      await page.goto(`/documents?query=${encodeURIComponent(name)}`);
      const [first, second, third, fourth] = ids.map((id) => rowOf(page, id));
      // Newest first.
      const byDate = page.getByRole("grid").getByRole("columnheader", { name: "Created" });
      await expect(async () => {
        await byDate.click();
        await expect(byDate).toHaveAttribute("aria-sort", "descending", { timeout: 1000 });
      }).toPass();
      await expect(first).toHaveAttribute("row-index", "0");
      await second.getByRole("button", { name: "Preview" }).click();
      const panel = panelOf(page);
      await panel.getByLabel("Date created").fill("2019-01-01");
      await panel.getByLabel("Date created").press("Enter");
      await expect(second).toHaveAttribute("row-index", "3");
      await expect(fourth).toHaveAttribute("row-index", "2");
      await panel.getByRole("button", { name: "Next document" }).click();
      await expect(panel.getByRole("heading", { name: titles[2].title })).toBeVisible();
      await expect(third.getByRole("button", { name: "Preview" })).toHaveAttribute("aria-pressed", "true");
      await panel.getByRole("button", { name: "Previous document" }).click();
      await expect(panel.getByRole("heading", { name: titles[0].title })).toBeVisible();
    });
  });

  test("adds a tag, which the row shows, and takes it back", async ({ page }) => {
    await withOwnDocument(page, async (_title, row) => {
      const panel = panelOf(page);
      await panel.getByRole("button", { name: "Add tag" }).click();
      const picker = page.getByRole("dialog", { name: "Add tag" });
      await picker.getByRole("option", { name: /^Car \d/ }).click();
      // The panel has it too, behind the picker, where roles do not reach.
      await expect(page.getByLabel("Remove tag Car")).toBeVisible();
      await expect(row.getByText("Car", { exact: true })).toBeVisible();
      // It is still open, for the next one.
      await expect(picker.getByRole("combobox")).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(picker).toHaveCount(0);
      await expect(panel).toBeVisible();
      await page.getByRole("button", { name: "Undo" }).click();
      await expect(panel.getByRole("button", { name: "Remove tag Car" })).toHaveCount(0);
      await expect(row.getByText("Car", { exact: true })).toHaveCount(0);
      await expect(page.getByText("Change undone")).toBeVisible();
    });
  });

  test("changes the correspondent and the title", async ({ page }) => {
    await withOwnDocument(page, async (title, row) => {
      const panel = panelOf(page);
      const correspondent = panel.getByRole("combobox", { name: "Correspondent" });
      await correspondent.click();
      await page.getByRole("option", { name: /^Fibernet/ }).click();
      await expect(row.getByText("Fibernet")).toBeVisible();
      await page.getByRole("button", { name: "Undo" }).click();
      await expect(row.getByText("Fibernet")).toHaveCount(0);
      await expect(correspondent).toHaveValue("");

      await panel.getByRole("button", { name: title }).press("F2");
      await page.keyboard.press("End");
      await page.keyboard.type(" B");
      await page.keyboard.press("Enter");
      await expect(row.getByText(`${title} B`)).toBeVisible();
      await expect(panel.getByRole("button", { name: `${title} B` })).toBeFocused();
      await page.keyboard.press("Enter");
      await page.keyboard.type("Not this");
      await page.keyboard.press("Escape");
      await expect(panel.getByRole("heading", { name: `${title} B` })).toBeVisible();
      await page.getByRole("button", { name: "Undo" }).click();
      await expect(row.getByText(title, { exact: true })).toBeVisible();
    });
  });

  test("gives the file the room of the details", async ({ page }) => {
    await openList(page, { search: "created_to=2025-12-31" });
    await page.getByRole("grid").getByRole("button", { name: "Preview" }).first().click();
    await expectRenderedPdf(page);
    const panel = panelOf(page);
    const height = async () => (await panel.locator("header").boundingBox())!.height;
    const open = await height();
    await expect(panel.getByLabel("Date created")).toBeVisible();
    await panel.getByRole("button", { name: "Hide details" }).click();
    await expect(panel.getByLabel("Date created")).toHaveCount(0);
    expect(await height()).toBeLessThan(open - 80);
    await page.reload();
    await listReady(page);
    await page.getByRole("grid").getByRole("button", { name: "Preview" }).first().click();
    await panel.getByRole("button", { name: "Show details" }).click();
    await expect(panel.getByLabel("Date created")).toBeVisible();
  });

  test("is not offered to someone who may only look", async ({ page }) => {
    await openList(page, { user: "reader" });
    await page.getByRole("grid").getByRole("button", { name: "Preview" }).first().click();
    await expectRenderedPdf(page);
    const panel = panelOf(page);
    await expect(panel.getByRole("combobox")).toHaveCount(0);
    await expect(panel.getByRole("button", { name: /tag|title|details/i })).toHaveCount(0);
  });
});

test("ends with the last document above the bar of the selected ones", async ({ page }) => {
  await openList(page, { search: "created_to=2025-12-31" });
  await rowAt(page, 0).getByRole("checkbox").click();
  const bar = page.getByRole("toolbar", { name: "1 selected" });
  await expect(bar).toBeVisible();
  const atTheEnd = () => scroller(page).evaluate((node) => node.scrollHeight - node.clientHeight - node.scrollTop);
  /** What is free between the two. Measured in one go: the grid takes rows away while it gets there. */
  const gap = async () => {
    const end = await documentRows(page).evaluateAll((rows) =>
      Math.max(...rows.map((row) => row.getBoundingClientRect().bottom)),
    );
    return (await bar.boundingBox())!.y - end;
  };
  for (const go of [() => scrollToPart(page, 1), () => page.keyboard.press("Control+End")]) {
    await cellOf(rowAt(page, 1), "title").focus();
    await go();
    await expect.poll(atTheEnd).toBeLessThan(1);
    // It grows into place.
    await expect.poll(gap).toBeCloseTo(13.5, 0);
    await scrollTo(page, { top: 0 });
    await expect(rowAt(page, 1)).toBeInViewport();
  }
});

test("selects with the space bar, and opens nothing", async ({ page }) => {
  await openList(page, { search: "created_to=2025-12-31" });
  await scrollTo(page, { top: 500 });
  const selected = async () =>
    documentRows(page).evaluateAll((rows) =>
      rows
        .filter((row) => row.getAttribute("aria-selected") === "true")
        .map((row) => Number(row.getAttribute("row-index")))
        .sort((a, b) => a - b),
    );
  const from = 15;
  await cellOf(rowAt(page, from), "title").focus();
  const place = await scrollTop(page);
  expect(place).toBe(500);
  await page.keyboard.press("Space");
  await expect.poll(selected).toEqual([from]);
  await expect(page.getByRole("toolbar", { name: "1 selected" })).toBeVisible();
  for (const key of ["ArrowDown", "ArrowDown", "ArrowDown", "Shift+Space"]) await page.keyboard.press(key);
  await expect.poll(selected).toEqual([from, from + 1, from + 2, from + 3]);
  await page.keyboard.press("Space");
  await expect.poll(selected).toEqual([from, from + 1, from + 2]);
  // The browser would scroll by a page.
  expect(await scrollTop(page)).toBe(place);
  expect(new URL(page.url()).pathname).toBe("/documents");

  await page.getByRole("button", { name: "Clear selection" }).click();
  await page.getByRole("button", { name: "Group by" }).click();
  await page.getByRole("menuitemradio", { name: "Document type" }).click();
  await page.getByRole("button", { name: "Collapse all" }).click();
  const all = page.getByRole("checkbox", { name: "Select all in Contract", exact: true });
  const header = groupHeaders(page).filter({ has: all });
  await header.focus();
  await page.keyboard.press("Space");
  await expect(all).toBeChecked();
  const count = Number((await header.innerText()).match(/\d+$/)![0]);
  expect(count).toBeGreaterThan(1);
  await expect(page.getByRole("toolbar", { name: `${count} selected` })).toBeVisible();
  await page.keyboard.press("Space");
  await expect(all).not.toBeChecked();
});

test("has a column for the type of the file, which can be hidden", async ({ page }) => {
  await openList(page);
  const grid = page.getByRole("grid");
  const row = page.getByRole("row", { name: /Letter from the housing association/ });
  const header = grid.getByRole("columnheader").filter({ has: page.getByRole("img", { name: "File type" }) });
  await expect(header).toBeVisible();
  await expect(row.getByRole("img", { name: "PDF document" })).toBeVisible();
  const [type, title] = [
    await header.boundingBox(),
    await grid.getByRole("columnheader", { name: "Title" }).boundingBox(),
  ];
  expect(type!.x + type!.width).toBeLessThanOrEqual(title!.x + 1);
  await page.getByRole("tab", { name: "Columns" }).click();
  await page.getByRole("checkbox", { name: "File type" }).click();
  await expect(header).toHaveCount(0);
  await expect(row).toBeVisible();
});

test.describe("with a mouse", () => {
  const widthOf = async (page: Page, id: string) => Math.round((await headerCell(page, id).boundingBox())!.width);
  /** Pulls the right edge of a column, and says where all edges are before and after the mouse lets go. */
  async function drag(page: Page, id: string, distance: number) {
    const handle = resizeHandle(page, id);
    const middle = async () => {
      const box = (await handle.boundingBox())!;
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    const from = await middle();
    const width = await widthOf(page, id);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + distance, from.y, { steps: 10 });
    await expect.poll(() => widthOf(page, id)).toBe(width + distance);
    /** Of all columns: none may jump. */
    const edges = () =>
      headerCells(page).evaluateAll((cells) => cells.map((cell) => Math.round(cell.getBoundingClientRect().right)));
    const held = await edges();
    await page.mouse.up();
    // The new width is stored and has come back to the grid.
    await expect
      .poll(() =>
        page.evaluate((column) => {
          const prefs = JSON.parse(localStorage.getItem("simplepaperless.documents") ?? "{}");
          return prefs.columnWidths?.[column];
        }, id),
      )
      .toBe(width + distance);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    return { held, released: await edges() };
  }

  test("shows a thumbnail from the eye, below its row or above it", async ({ page }) => {
    await openList(page, { search: "created_to=2025-12-31" });
    const thumbnail = page.getByTestId("thumbnail-preview");
    const eye = (index: number) => rowAt(page, index).getByRole("button", { name: "Preview" });
    await eye(1).hover();
    await expect(thumbnail).toBeVisible();
    await expect(page.getByRole("tooltip")).toHaveCount(0);
    const row = async (index: number) => (await rowAt(page, index).boundingBox())!;
    const box = async () => (await thumbnail.boundingBox())!;
    await expect.poll(async () => (await box()).y).toBeGreaterThanOrEqual((await row(1)).y + 44);
    // Low in the window there is room above only.
    const low = Math.floor((page.viewportSize()!.height - 100 - (await row(0)).y) / 44);
    await eye(low).hover();
    await expect.poll(async () => (await box()).y + (await box()).height).toBeLessThanOrEqual((await row(low)).y);

    await eye(low).click();
    await expect(page.getByRole("complementary", { name: "Document preview" })).toBeVisible();
    await expect(thumbnail).toHaveCount(0);
    await eye(1).hover();
    await expect(page.getByRole("tooltip")).toHaveText("Preview");
    await expect(thumbnail).toHaveCount(0);
  });

  test("makes the file type and the title wider and narrower, and remembers it", async ({ page }) => {
    await openList(page);
    const name = cellOf(rowAt(page, 0), "file_type").getByText("PDF document");
    // It is there for the grid to measure, but in a second line, which is cut off.
    await expect(name).not.toBeInViewport();
    await drag(page, "file_type", 116);
    await expect(name).toBeInViewport({ ratio: 1 });
    await drag(page, "title", 120 - (await widthOf(page, "title")));
    await page.reload();
    await listReady(page);
    await expect.poll(() => widthOf(page, "file_type")).toBe(160);
    expect(await widthOf(page, "title")).toBe(120);
    await page.getByRole("tab", { name: "Columns" }).click();
    await page.getByRole("button", { name: "Reset columns" }).click();
    await expect.poll(() => widthOf(page, "file_type")).toBe(44);
    expect(await widthOf(page, "title")).toBeGreaterThanOrEqual(260);
  });

  test("leaves the edge of a column where the mouse let go of it", async ({ page }) => {
    // Wide enough for the title to have room to spare.
    await page.setViewportSize({ width: 1920, height: 900 });
    await openList(page);
    const title = await widthOf(page, "title");
    expect(title).toBeGreaterThan(400);
    for (const distance of [80, -50]) {
      const { held, released } = await drag(page, "correspondent", distance);
      expect(released).toEqual(held);
    }
    // The next time it takes the room that is left again.
    await page.reload();
    await listReady(page);
    await expect.poll(() => widthOf(page, "title")).toBe(title - 30);
  });

  test("does not squeeze the title below 260 px by the edge of a column before it", async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 900 });
    await openList(page);
    // Now there is less room to spare than the file type is about to take.
    await page.setViewportSize({ width: 1920 - (await widthOf(page, "title")) + 326, height: 900 });
    await expect.poll(() => widthOf(page, "title")).toBe(326);
    const { held, released } = await drag(page, "file_type", 116);
    expect(released).toEqual(held);
    expect(await widthOf(page, "title")).toBe(260);
    // Its own edge goes further, also while it still stretches.
    await page.getByRole("tab", { name: "Columns" }).click();
    await page.getByRole("button", { name: "Reset columns" }).click();
    await expect.poll(() => widthOf(page, "title")).toBe(326);
    const own = await drag(page, "title", 150 - 326);
    expect(own.released).toEqual(own.held);
  });
});

test.describe("the button in a list of the inbox", () => {
  const NAME = { name: "Remove from inbox" };
  const titled = (name: string) => [1, 2, 3].map((n) => ({ title: `${name} ${n}`, created: `2020-07-0${n}` }));
  const buttonOf = (page: Page, id: number) => inboxCell(page, id).getByRole("button", NAME);
  /** The documents as they are listed, from the top. The server puts a new one in the inbox by itself. */
  const openInbox = async (page: Page, name: string) => {
    await page.goto(`/documents?inbox=true&query=${encodeURIComponent(name)}`);
    await expect(page.getByRole("button", NAME)).toHaveCount(3);
    return (await idsInOrder(documentRows(page))).map(Number);
  };

  test("takes a document out with a click, and Undo puts it back", async ({ page }) => {
    const name = unique("Click away");
    await withOwnDocuments(page, titled(name), async () => {
      const [first, second, third] = await openInbox(page, name);
      await buttonOf(page, second).click();
      await expect(page.getByRole("alert")).toContainText("Removed from the inbox");
      await expect(rowOf(page, second)).toHaveCount(0);
      await expect(buttonOf(page, first)).toBeVisible();
      await expect(buttonOf(page, third)).toBeVisible();
      expect(new URL(page.url()).pathname).toBe("/documents");
      // At a cell, not at the next button: a stray Enter or Space must not take that one out too.
      expect(await focusIsOnCell(page)).toBe(true);
      await page.getByRole("button", { name: "Undo" }).click();
      await expect(page.getByText("Change undone")).toBeVisible();
      await expect(buttonOf(page, second)).toBeVisible();

      // Without the filter there is no such column.
      await page.goto(`/documents?query=${encodeURIComponent(name)}`);
      await expect(documentRows(page)).toHaveCount(3);
      await expect(page.getByRole("button", NAME)).toHaveCount(0);
    });
  });

  test("goes through the inbox with Enter", async ({ page }) => {
    const name = unique("Press on");
    await withOwnDocuments(page, titled(name), async () => {
      const [first, second, third] = await openInbox(page, name);
      // From the cell, as with the arrow keys, Tab leads to the button.
      await inboxCell(page, second).getByRole("gridcell").focus();
      await page.keyboard.press("Tab");
      await expect(buttonOf(page, second)).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(buttonOf(page, third)).toBeFocused();
      await expect(rowOf(page, second)).toHaveCount(0);
      await page.keyboard.press("Enter");
      // Nothing is below it any more.
      await expect(buttonOf(page, first)).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page.getByText("No documents match")).toBeVisible();
      expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
    });
  });

  test("goes through the inbox in the quick preview", async ({ page }) => {
    const name = unique("Look through");
    await withOwnDocuments(page, titled(name), async (ids) => {
      const [first, second, third] = await openInbox(page, name);
      const titleOf = (id: number) => `${name} ${ids.indexOf(id) + 1}`;
      const panel = page.getByRole("complementary", { name: "Document preview" });
      const shown = panel.getByRole("heading", { level: 2 });
      const remove = panel.getByRole("button", NAME);
      await rowOf(page, second).getByRole("button", { name: "Preview" }).click();
      await expect(shown).toHaveText(titleOf(second));

      // The panel waits for the answer, with the focus on the button.
      let answer!: () => void;
      const held = new Promise<void>((resolve) => (answer = resolve));
      await page.route(`**/api/v1/documents/${second}`, async (route) => {
        if (route.request().method() === "PATCH") await held;
        await route.continue();
      });
      await remove.focus();
      await page.keyboard.press("Enter");
      await expect(remove).toHaveAttribute("aria-busy", "true");
      await expect(shown).toHaveText(titleOf(second));
      answer();
      await expect(shown).toHaveText(titleOf(third));
      await expect(remove).toBeFocused();
      await expect(page.getByRole("alert")).toContainText("Removed from the inbox");
      await expect(rowOf(page, second)).toHaveCount(0);

      // Nothing is below it any more.
      await page.keyboard.press("Enter");
      await expect(shown).toHaveText(titleOf(first));
      await expect(remove).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page.getByText("No documents match")).toBeVisible();
      await expect(shown).toHaveText(titleOf(first));
      await expect(remove).toHaveCount(0);
      await expect(panel.getByRole("button", { name: "Open" })).toBeFocused();
    });
  });

  test("goes on past the header of the next group", async ({ page }) => {
    const name = unique("Over the header");
    await withOwnDocuments(page, titled(name), async (ids) => {
      const { results: tags } = await (await page.request.get("/api/v1/tags")).json();
      const idOf = (tag: string) => tags.find((other: { name: string }) => other.name === tag).id;
      const answer = await page.request.patch(`/api/v1/documents/${ids[2]}`, {
        headers: { ...HEADERS, Origin: new URL(page.url()).origin },
        data: { tags: [idOf("Inbox"), idOf("Contract")] },
      });
      expect(answer.ok()).toBe(true);
      await openInbox(page, name);
      await page.getByRole("button", { name: "Group by" }).click();
      await page.getByRole("menuitemradio", { name: "Tags" }).click();
      // Newest first, so the last of the first group is the oldest. The newest is in the second one too.
      await page.getByRole("columnheader", { name: "Created" }).click();
      const inGroup = (tag: string, id: number) => rowOf(page, `/${idOf(tag)}:${id}`).getByRole("button", NAME);
      await expect(rowAt(page, 3)).toHaveAttribute(
        "row-id",
        `/${idOf("Inbox")}:${ids[0]}`,
      );
      await inGroup("Inbox", ids[0]).focus();
      await page.keyboard.press("Enter");
      await expect(inGroup("Inbox", ids[0])).toHaveCount(0);
      await expect(inGroup("Contract", ids[2])).toBeFocused();
    });
  });

  /**
   * What the lists of Paperless-ngx count and the documents list does not: old versions. The test
   * has a tag of its own below Inbox, which leaves with it: how many documents are in the inbox
   * changes while other tests upload and delete, so an exact number is compared for that tag only.
   */
  test("agrees with the counts beside the filters, which leave out old versions", async ({ page, request }) => {
    const name = unique("Counted");
    await withOwnDocuments(page, titled(name), async (ids) => {
      const headers = { ...HEADERS, Origin: new URL(page.url()).origin };
      const get = async (path: string) => (await page.request.get(`/api/v1${path}`)).json();
      const inTheList = async (id: number): Promise<number> =>
        (await get("/tags")).results.find((tag: { id: number }) => tag.id === id).document_count;
      const { results: tags } = await get("/tags");
      const inbox: number = tags.find((tag: { is_inbox_tag: boolean }) => tag.is_inbox_tag).id;
      const made = await page.request.post("/api/v1/tags", {
        headers,
        data: { name, color: "#3f7d3a", parent: inbox },
      });
      expect(made.status()).toBe(201);
      const { id: own } = await made.json();
      try {
        for (const id of ids) {
          const data = { tags: [inbox, own] };
          expect((await page.request.patch(`/api/v1/documents/${id}`, { headers, data })).ok()).toBe(true);
        }
        // They have the tags of their documents, and go with them.
        for (const id of [ids[0], ids[0], ids[1]]) {
          const version = await request.post(`http://localhost:8113/__fake__/documents/${id}/versions`);
          expect(version.status()).toBe(201);
        }
        expect(await inTheList(own)).toBe(6);

        const [, second] = await openInbox(page, name);
        // Asked again until no other test came between.
        await expect(async () => {
          await page.getByRole("button", { name: "Refresh" }).click();
          const { count: listed } = await get("/documents?inbox=true&page_size=1");
          const options = { timeout: 1000 };
          const inboxSwitch = page.locator("label").filter({ hasText: "Only documents in the inbox" });
          await expect(inboxSwitch).toHaveText(`Only documents in the inbox${listed}`, options);
          await expect(page.getByRole("checkbox", { name: `Inbox, ${listed} documents`, exact: true })).toBeVisible(options);
        }).toPass();

        await page.getByRole("textbox", { name: "Find a tag" }).fill(name);
        const counted = (documents: string) =>
          page.getByRole("complementary").getByRole("checkbox", { name: new RegExp(`${name}, ${documents}$`) });
        await expect(counted("3 documents")).toBeVisible();
        await buttonOf(page, second).click();
        await expect(rowOf(page, second)).toHaveCount(0);
        await expect(counted("2 documents")).toBeVisible();
      } finally {
        await page.request.delete(`/api/v1/tags/${own}`, { headers });
      }
    });
  });

  test("stays at the right edge, and a row is one row in both of its parts", async ({ page }) => {
    const name = unique("Two parts");
    await page.setViewportSize({ width: 1024, height: 700 });
    await withOwnDocuments(page, titled(name), async () => {
      const [first, second, third] = await openInbox(page, name);
      const boxOf = async (part: Locator) => (await part.boundingBox())!;
      const frame = await boxOf(scroller(page));
      const expectAtTheEdge = async () => {
        const box = await boxOf(inboxCell(page, first));
        expect(Math.round(box.x + box.width)).toBe(Math.round(frame.x + frame.width));
      };
      await expectAtTheEdge();
      // The others are wider than the grid, and scroll below it.
      const title = async () => (await boxOf(headerCell(page, "title"))).x;
      const before = await title();
      const { left: scrolled } = await scrollTo(page, { left: 200 });
      expect(scrolled).toBeGreaterThan(0);
      await expect.poll(title).toBeCloseTo(before - scrolled, 0);
      await expectAtTheEdge();
      await buttonOf(page, first).click({ trial: true });
      const divider = () =>
        inboxCell(page, first).getByRole("gridcell").evaluate((cell) => getComputedStyle(cell).borderLeftWidth);
      expect(await divider()).toBe("1px");
      await scrollTo(page, { left: 0 });

      // The mark of the row in the preview, on both parts as they are painted.
      const centre = (id: number) => colourOf(page, cellOf(rowOf(page, id), "title"));
      const edge = (id: number) => colourOf(page, inboxCell(page, id));
      const plain = await centre(third);
      expect(await edge(third)).toBe(plain);
      await rowOf(page, second).getByRole("button", { name: "Preview" }).click();
      await page.mouse.move(0, 0);
      await expect.poll(() => centre(second)).not.toBe(plain);
      expect(await edge(second)).toBe(await centre(second));
      expect(await edge(third)).toBe(plain);
      await page.keyboard.press("Escape");
      await expect.poll(() => edge(second)).toBe(plain);

      // Headers of groups, and the bars over them, go across the column.
      await page.getByRole("button", { name: "Group by" }).click();
      await page.getByRole("menuitemradio", { name: "Tags" }).click();
      const header = groupHeaders(page).first();
      await expect(header).toBeVisible();
      for (const part of [header.locator("> *"), groupBars(page).first()]) {
        const box = await boxOf(part);
        expect([Math.round(box.x), Math.round(box.width)]).toEqual([Math.round(frame.x), Math.round(frame.width)]);
      }
      await expect(page.getByRole("button", NAME)).toHaveCount(3);

      // With room for all, the title takes what the pinned column leaves, and nothing scrolls sideways.
      await page.setViewportSize({ width: 1280, height: 700 });
      await page.getByRole("tab", { name: "Columns" }).click();
      for (const column of ["Created", "Added", "ASN"]) await page.getByRole("checkbox", { name: column, exact: true }).click();
      // From one edge to the other, each column begins where the one before it ends. The last is the button's.
      const columns = async () => {
        const list = await boxOf(scroller(page));
        const boxes = await cellsOf(documentRows(page).first()).evaluateAll((cells) =>
          cells.map((cell) => cell.getBoundingClientRect().toJSON() as DOMRect).sort((a, b) => a.x - b.x),
        );
        const ends = [list.x, ...boxes.map(({ x, width }) => x + width)];
        const gaps = [...boxes.map(({ x }) => x), list.x + list.width].map((x, i) => Math.abs(Math.round(x - ends[i])));
        const sideways = await scroller(page).evaluate((node) => node.scrollWidth - node.clientWidth);
        return { gaps: Math.max(...gaps), sideways };
      };
      await expect(async () => expect(await columns()).toEqual({ gaps: 0, sideways: 0 })).toPass();
      const width = async (part: Locator) => (await boxOf(part)).width;
      expect(await width(inboxCell(page, (await idsInOrder(documentRows(page)))[0]))).toBe(44);
      const stretched = await width(headerCell(page, "title"));
      expect(stretched).toBeGreaterThan(260);

      // With 20 px too few for its 260, it does not stretch. If the button's column were counted as room, it would: to
      // no more than 260 px either, but it would shrink as soon as its edge is pressed.
      await page.setViewportSize({ width: 1280 - (stretched - 240), height: 700 });
      await expect.poll(async () => (await columns()).sideways).toBe(20);
      await resizeHandle(page, "title").hover();
      await page.mouse.down();
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      expect(await width(headerCell(page, "title"))).toBe(260);
      await page.mouse.up();
    });
  });

  test("keeps the mark of the previewed row while its eye is out of sight", async ({ page }) => {
    const name = unique("Out of sight");
    await page.setViewportSize({ width: 1024, height: 700 });
    await withOwnDocuments(page, titled(name), async () => {
      const [first, second, third] = await openInbox(page, name);
      // The grid keeps the cells within 200 px. With one more column, the title goes further than that.
      await page.getByRole("tab", { name: "Columns" }).click();
      await page.getByRole("checkbox", { name: "Storage path", exact: true }).click();
      await expect(headerCells(page).filter({ hasText: "Storage path" })).toHaveCount(1);
      // By the button of the panel: a cell with the focus would stay in the page.
      const eye = (id: number) => rowOf(page, id).getByRole("button", { name: "Preview" });
      await eye(first).click();
      await page.getByRole("button", { name: "Next document" }).click();
      await expect(eye(second)).toHaveAttribute("aria-pressed", "true");
      await page.mouse.move(0, 0);
      await scrollTo(page, { left: 10_000 });
      await expect(eye(second)).toHaveCount(0);

      /** Of the first cell that is all in sight, and of the one that is always there. */
      const colours = async (id: number) => {
        const { x } = (await scroller(page).boundingBox())!;
        const cells = cellsOf(rowOf(page, id));
        const first = await cells.evaluateAll((all, left) => all.findIndex((cell) => cell.getBoundingClientRect().x >= left), x);
        return [await colourOf(page, cells.nth(first)), await colourOf(page, inboxCell(page, id))];
      };
      const marked = await colours(second);
      const plain = await colours(third);
      expect(marked[1]).toBe(marked[0]);
      expect(plain[1]).toBe(plain[0]);
      expect(marked[0]).not.toBe(plain[0]);

      // The grid paints a row under the mouse, but not over the mark.
      const hover = async (id: number) => {
        const [list, row] = [(await scroller(page).boundingBox())!, (await inboxCell(page, id).boundingBox())!];
        await page.mouse.move(list.x + 40, row.y + row.height / 2);
      };
      await hover(third);
      await expect.poll(() => colours(third)).not.toEqual(plain);
      await hover(second);
      await expect.poll(() => colours(third)).toEqual(plain);
      expect(await colours(second)).toEqual(marked);
    });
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

  test("works through the inbox with its button", async ({ page }) => {
    const name = unique("To file");
    const documents = [1, 2].map((n) => ({ title: `${name} ${n}`, created: `2020-05-0${n}` }));
    // The server puts a new document in the inbox by itself.
    await withOwnDocuments(page, documents, async (ids) => {
      await page.goto(`/documents?inbox=true&query=${encodeURIComponent(name)}`);
      const rows = documentRows(page);
      await expect(rows).toHaveCount(2);
      // A search sorts by relevance, which says nothing about these two.
      const top = rowAt(page, 0);
      const first = ids.indexOf(Number(await top.getAttribute("row-id")));
      const second = 1 - first;

      await top.getByText(documents[first].title).tap();
      const heading = page.getByRole("heading", { level: 1 });
      await expect(heading).toHaveText(documents[first].title);
      const done = page.getByRole("button", { name: "Remove from inbox", exact: true });
      const save = page.getByRole("button", { name: "Save", exact: true });
      const discard = page.getByRole("button", { name: "Discard", exact: true });
      // The hidden list has a filter of the same name.
      const opened = page.getByTestId("document-overlay");
      /** The bar on the smaller phones: its text on one line, beside buttons a finger can hit, with theirs on one. */
      const expectBar = async (text: string, buttons: Locator[]) => {
        for (const width of [360, 390]) {
          await page.setViewportSize({ width, height: 844 });
          const label = (await opened.getByText(text, { exact: true }).boundingBox())!;
          expect(label.height).toBeLessThan(30);
          for (const button of buttons) {
            const box = (await button.boundingBox())!;
            expect(box.x).toBeGreaterThanOrEqual(label.x + label.width);
            expect(box.x + box.width).toBeLessThanOrEqual(width);
            expect(await touchSize(button)).toBeGreaterThanOrEqual(44);
            // A second line of the label would make it higher.
            expect(Math.round(box.height)).toBe(44);
          }
        }
      };
      await expectBar("In the inbox", [done]);

      // While something is changed there is only Save; then the button is back.
      await page.getByRole("tab", { name: "Details" }).tap();
      await page.getByLabel("Title", { exact: true }).fill(`${documents[first].title} filed`);
      await expect(save).toBeVisible();
      await expect(done).toHaveCount(0);
      await expectBar("Unsaved changes", [discard, save]);
      await save.tap();
      await expect(page.getByText("Changes saved")).toBeVisible();
      await expect(save).toHaveCount(0);
      await done.tap();

      await expect(page.getByText("Removed from the inbox", { exact: true })).toBeVisible();
      await expect(heading).toHaveText(documents[second].title);
      expect(new URL(page.url()).pathname).toBe(`/documents/${ids[second]}`);
      const { results: tags } = await (await page.request.get("/api/v1/tags")).json();
      const inbox = tags.find((tag: { name: string }) => tag.name === "Inbox").id;
      const stored = await (await page.request.get(`/api/v1/documents/${ids[first]}`)).json();
      expect(stored.title).toBe(`${documents[first].title} filed`);
      expect(stored.tags).not.toContain(inbox);

      // After the last one, the list is there again, and empty.
      await done.tap();
      await expect(page.getByText("No documents match")).toBeVisible();
      expect(new URL(page.url()).pathname).toBe("/documents");
    });
  });

  test("has room for the button of an AI tool, and for the ones that rotate", async ({ page }) => {
    const title = unique("For the AI");
    await withOwnDocuments(page, [{ title, created: "2020-05-03" }], async ([id]) => {
      // The gateway with RESCAN_TAG, see playwright.config.ts. A cookie is for all ports of a host.
      await page.goto(`http://localhost:8105/documents/${id}`);
      const opened = page.getByTestId("document-overlay");
      const toolbar = opened.getByRole("toolbar", { name: "Preview controls" });
      const analyse = opened.getByRole("button", { name: "Analyse again" });
      const done = opened.getByRole("button", { name: "Remove from inbox" });
      const waiting = opened.getByText("Waiting for analysis");
      const expectInView = async (controls: Locator[]) => {
        // The last one has the details beside the file, in a narrow column.
        for (const width of [360, 390, 800]) {
          await page.setViewportSize({ width, height: 844 });
          // With another layout, the file is loaded once more.
          await expect(async () => {
            for (const control of controls) {
              const box = (await control.boundingBox({ timeout: 1_000 }))!;
              expect(box.x).toBeGreaterThanOrEqual(0);
              expect(box.x + box.width).toBeLessThanOrEqual(width);
            }
          }).toPass();
          if (width > 600) continue;
          for (const button of await toolbar.getByRole("button").all()) {
            expect(await touchSize(button)).toBeGreaterThanOrEqual(44);
          }
        }
      };
      await expect(toolbar).toBeVisible();
      await expect(toolbar.getByRole("button")).toHaveCount(5);
      await expectInView([toolbar, analyse, done]);
      // One row on a phone and on a desktop: the text, and both buttons beside it. Between them, the
      // column with the details is narrower, and the text goes above.
      for (const width of [1280, 360, 390]) {
        await page.setViewportSize({ width, height: 844 });
        await expect(async () => {
          const middles = [opened.getByText("In the inbox"), analyse, done].map(async (part) => {
            const box = (await part.boundingBox({ timeout: 1_000 }))!;
            return box.y + box.height / 2;
          });
          const [text, ...buttons] = await Promise.all(middles);
          for (const middle of buttons) expect(Math.abs(middle - text)).toBeLessThan(2);
        }).toPass();
        if (width > 600) continue;
        for (const button of [analyse, done]) expect(await touchSize(button)).toBeGreaterThanOrEqual(44);
      }

      await analyse.tap();
      await expect(waiting).toBeVisible();
      await expect(analyse).toHaveCount(0);
      await expectInView([waiting, done]);
    });
  });

  test("goes from one document in the inbox to the next, past those that are not", async ({ page }) => {
    const name = unique("To sort");
    const documents = [1, 2, 3].map((n) => ({ title: `${name} ${n}`, created: `2020-06-0${n}` }));
    await withOwnDocuments(page, documents, async (ids) => {
      const headers = { ...HEADERS, Origin: new URL(page.url()).origin };
      const second = `/api/v1/documents/${ids[1]}`;
      const answer = await page.request.patch(second, { headers, data: { remove_inbox_tags: true } });
      expect(answer.ok()).toBe(true);

      // Not filtered by the inbox. A search sorts by relevance, which says nothing about these three.
      await page.goto(`/documents?query=${encodeURIComponent(name)}`);
      await page.getByRole("button", { name: "View options" }).tap();
      const sheet = page.getByRole("dialog");
      await sheet.getByRole("button", { name: "Title", exact: true }).tap();
      await page.keyboard.press("Escape");
      await expect(sheet).toHaveCount(0);
      const rowIds = async () => (await idsInOrder(documentRows(page))).map(Number);
      await expect.poll(rowIds).toEqual(ids);

      await page.getByText(documents[0].title).tap();
      const heading = page.getByRole("heading", { level: 1 });
      await expect(heading).toHaveText(documents[0].title);
      const remove = page.getByRole("button", { name: "Remove from inbox", exact: true });
      await remove.tap();
      await expect(heading).toHaveText(documents[2].title);
      expect(new URL(page.url()).pathname).toBe(`/documents/${ids[2]}`);

      // The other two are not in the inbox any more: the list, which still has all three.
      await remove.tap();
      await expect(page.getByTestId("document-overlay")).toHaveCount(0);
      expect(new URL(page.url()).pathname).toBe("/documents");
      await expect.poll(rowIds).toEqual(ids);
    });
  });
});
