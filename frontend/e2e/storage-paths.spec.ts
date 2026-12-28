import type { Page } from "@playwright/test";
import { expect, listReady, openList, test, touchSize, unique } from "./fixtures";

/** Folders of the fake server's archive, as the list knows them: level and smallest id of a storage path. */
const FOLDER = { home: "f1:4", contracts: "f2:5", car: "f1:7", work: "f1:9", receipts: "f3:10" };
const headerId = (folder: string) => `header:storage_path:${folder}`;

const toggle = (page: Page) => page.getByRole("button", { name: "Show as folders" });
const openSection = async (page: Page) => {
  const section = page.getByRole("button", { name: /^Storage path/ });
  if ((await section.getAttribute("aria-expanded")) !== "true") await section.click();
  // Wait until nothing of it is cut off any more. Scrolling to a row that is still cut off shifts the
  // rows, and they slide back while the section grows: a click then begins on one and ends on another.
  const content = page.locator(`[id="${await section.getAttribute("aria-controls")}"]`);
  await expect.poll(() => content.evaluate((node) => node.scrollHeight - node.clientHeight)).toBe(0);
};
const groupByStoragePath = async (page: Page) => {
  await page.getByRole("button", { name: "Group by" }).click();
  await page.getByRole("menuitemradio", { name: "Storage path" }).click();
};
/** The header rows in the order in which they are drawn, moved in by their level. */
const headers = (page: Page) =>
  page.locator(".ag-full-width-row").evaluateAll((rows) =>
    rows
      .sort((a, b) => Number(a.getAttribute("row-index")) - Number(b.getAttribute("row-index")))
      .map((row) => {
        const button = row.querySelector("button[aria-expanded]");
        const label = button?.getAttribute("aria-label")?.replace(/^(Collapse|Expand) /, "");
        return `${row.getAttribute("aria-level")} ${label}`;
      }),
  );

test("filters by a folder of storage paths, in the address too", async ({ page }) => {
  await openList(page);
  await openSection(page);
  await page.getByRole("checkbox", { name: /^Finance, / }).click();
  await expect(page).toHaveURL(/\/documents\?storage_paths=1,11,3,2,12,13,14$/);
  const chips = page.getByRole("group", { name: "Active filters" });
  await expect(chips.getByRole("button", { name: /^Remove filter/ })).toHaveAccessibleName("Remove filter Finance");
  await expect(page.getByText("101 documents", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Expand Finance" }).click();
  // It is a storage path and a folder, with "Cards" inside: both go.
  await page.getByRole("checkbox", { name: /^Finance\/Bank, / }).click();
  await expect(page.getByText("48 documents", { exact: true })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /^Finance, / })).toHaveAttribute("data-indeterminate", "true");
  await page.reload();
  await expect(chips.getByRole("button", { name: /^Remove filter/ })).toHaveCount(2);
  // Opened by itself, since only a part of it is ticked.
  await expect(page.getByRole("checkbox", { name: /^Finance\/Taxes, / })).toBeChecked();
});

test("groups by storage path, in folders, and remembers which are closed", async ({ page }) => {
  await openList(page);
  await groupByStoragePath(page);
  await page.getByRole("button", { name: "Collapse all" }).click();
  const top = ["1 Car", "1 Finance", "1 Health", "1 Home", "1 Work", "1 No storage path"];
  const workOpen = [...top.slice(0, -1), "2 Work/Clients", "2 Work/Invoices", "2 Work/Travel", "1 No storage path"];
  await expect.poll(() => headers(page)).toEqual(top);

  // The arrow keys open and close it; what is inside is moved in.
  const work = page.locator(`.ag-full-width-row[row-id="${headerId(FOLDER.work)}"]`);
  await work.click({ position: { x: 600, y: 20 } });
  if ((await work.getAttribute("aria-expanded")) === "true") await page.keyboard.press("ArrowLeft");
  await expect(work).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => headers(page)).toEqual(workOpen);
  const left = async (name: string) => (await page.getByRole("button", { name }).boundingBox())!.x;
  expect(await left("Expand Work/Invoices")).toBe((await left("Collapse Work")) + 20);
  await expect(page.getByRole("treegrid")).toBeVisible();

  await page.reload();
  await expect.poll(() => headers(page)).toEqual(workOpen);
  // By force: the pinned bar lies over the header and takes the click.
  await page.getByRole("button", { name: "Collapse Work" }).click({ force: true });
  await expect.poll(() => headers(page)).toEqual(top);
});

test("shows full names when the folders are switched off, and remembers it", async ({ page }) => {
  await openList(page);
  await groupByStoragePath(page);
  await page.getByRole("button", { name: "Collapse all" }).click();
  const folders = ["Car", "Finance", "Health", "Home", "Work", "No storage path"];
  const names = async () => (await headers(page)).map((header) => header.replace(/^\S+ /, ""));
  await expect.poll(names).toEqual(folders);

  await page.getByRole("button", { name: "Group by: Storage path" }).click();
  const item = page.getByRole("menuitemcheckbox", { name: "Show as folders" });
  await expect(item).toBeChecked();
  await item.click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Collapse all" }).click();
  const list = [
    "No storage path", "Car", "Car/Parking", "Car/Service", "Finance/Bank", "Finance/Bank/Cards",
    "Finance/Insurance", "Finance/Taxes", "Finance/Taxes/2024", "Finance/Taxes/2025",
    "Finance/Taxes/2025/Receipts", "Health", "Home", "Home/Contracts", "Home/Devices",
    "Home/Devices/Manuals", "Home/Utilities", "Home/Utilities/Power", "Home/Utilities/Water",
    "Work/Clients/Brightside Studio", "Work/Clients/Brightside Studio/Invoices",
    "Work/Clients/Meridian Publishing/Invoices", "Work/Clients/Orchard & Finch/Invoices",
    "Work/Invoices", "Work/Travel/Receipts",
  ];
  await expect.poll(names).toEqual(list);
  await page.reload();
  await expect.poll(names).toEqual(list);

  // The filter follows the same switch, and its button turns the folders on again.
  await openSection(page);
  await expect(page.getByRole("checkbox", { name: /^Finance\/Bank, / })).toBeVisible();
  await toggle(page).click();
  await expect(page.getByRole("checkbox", { name: /^Finance, / })).toBeVisible();
  // Collapsing the list was about its own groups.
  await page.getByRole("button", { name: "Collapse all" }).click();
  await expect.poll(names).toEqual(folders);
  await page.reload();
  await expect.poll(names).toEqual(folders);
});

test("shows in the pinned bar which folder this is", async ({ page }) => {
  await openList(page, { search: "storage_paths=1,2" });
  await groupByStoragePath(page);
  await expect.poll(async () => (await headers(page))[0]).toBe("1 Finance");
  await page.locator(".ag-body-viewport").evaluate((node) => node.scrollTo({ top: 600 }));
  await expect(page.locator(".sp-group-range > *").filter({ hasText: "Finance›Bank" })).toBeInViewport();
});

/** Where the first document of a folder begins, by what is first in its cell. */
const firstIn = async (page: Page, folder: string, what: string) =>
  (await page.locator(`.ag-row[row-id^="${folder}:"]`).first().locator(what).first().boundingBox())!.x;

test("moves documents in with their folder, and only there", async ({ page }) => {
  await openList(page, { search: "storage_paths=5,10&created_to=2025-12-31" });
  const eye = 'button[aria-pressed="false"]';
  const plain = (await page.locator(".ag-row").first().locator(eye).boundingBox())!.x;
  await groupByStoragePath(page);
  await expect.poll(() => headers(page)).toEqual([
    "1 Home", "2 Home/Contracts", "1 Work", "2 Work/Travel", "3 Work/Travel/Receipts",
  ]);
  expect(await firstIn(page, FOLDER.contracts, eye)).toBe(plain + 40);
  expect(await firstIn(page, FOLDER.receipts, eye)).toBe(plain + 60);
  const type = async (folder: string) => firstIn(page, folder, '[col-id="file_type"]');
  expect(await type(FOLDER.contracts)).toBe(await type(FOLDER.receipts));

  await page.getByRole("button", { name: "Group by: Storage path" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Show as folders" }).click();
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await headers(page)).length).toBe(2);
  expect((await page.locator(".ag-center-cols-container .ag-row").first().locator(eye).boundingBox())!.x).toBe(plain);
});

test("moves the documents without a storage path back and forth with the switch", async ({ page }) => {
  // The group is there both ways, and the grid must not take its rows for unchanged.
  await openList(page, { search: "no_storage_path=true&created_to=2024-12-31&created_from=2023-06-01" });
  const eye = () =>
    page.locator(".ag-center-cols-container .ag-row").first().getByRole("button").boundingBox().then((box) => box!.x);
  const plain = await eye();
  await groupByStoragePath(page);
  await expect.poll(eye).toBe(plain + 20);
  for (const x of [plain, plain + 20]) {
    await page.getByRole("button", { name: "Group by: Storage path" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Show as folders" }).click();
    await page.keyboard.press("Escape");
    await expect.poll(eye).toBe(x);
  }
});

test("steps from one folder to the next in the preview", async ({ page }) => {
  await openList(page, { search: "storage_paths=5,10" });
  await groupByStoragePath(page);
  await expect.poll(async () => (await headers(page)).length).toBe(5);
  // Three documents in Home/Contracts, then two in Work/Travel/Receipts, with three headers between them.
  const rows = page.getByRole("row").filter({ has: page.getByRole("button", { name: "Preview" }) });
  await expect(rows).toHaveCount(5);
  const panel = page.getByRole("complementary", { name: "Document preview" });
  const path = panel.getByRole("combobox", { name: "Storage path" });
  await page.locator(`.ag-row[row-id^="${FOLDER.contracts}:"]`).last().waitFor();
  await page.locator('.ag-center-cols-container [row-index="4"]').getByRole("button", { name: "Preview" }).click();
  await expect(panel.getByRole("heading")).toBeVisible();
  await expect(path).toHaveValue("Home/Contracts");
  await panel.getByRole("button", { name: "Next document" }).click();
  await expect(path).toHaveValue("Work/Travel/Receipts");
  await panel.getByRole("button", { name: "Previous document" }).click();
  await expect(path).toHaveValue("Home/Contracts");
});

test("goes on among the loose documents after one got a path, also when the folders were switched", async ({ page }) => {
  // The open panel covers the menu; the switch of the filter does the same. High enough for all rows.
  await page.setViewportSize({ width: 1920, height: 1700 });
  await openList(page, { search: "created_to=2024-04-30&created_from=2024-02-01" });
  await groupByStoragePath(page);
  await openSection(page);
  const panel = page.getByRole("complementary", { name: "Document preview" });
  const loose = (prefix: string) =>
    page
      .locator(`.ag-center-cols-container .ag-row[row-id^="${prefix}:"]`)
      .evaluateAll((rows) =>
        rows
          .sort((a, b) => Number(a.getAttribute("row-index")) - Number(b.getAttribute("row-index")))
          .map((row) => Number(row.getAttribute("row-id")!.split(":")[1])),
      );
  await expect.poll(async () => (await loose("__not_set__/")).length).toBeGreaterThan(2);
  const [, id, next] = await loose("__not_set__/");
  const row = (rowId: string) => page.locator(`.ag-center-cols-container [row-id="${rowId}"]`);
  const title = await row(`__not_set__/:${next}`).locator('[col-id="title"]').innerText();
  await row(`__not_set__/:${id}`).getByRole("button", { name: "Preview" }).click();
  await toggle(page).click();
  await expect.poll(() => loose("__not_set__")).toEqual(expect.arrayContaining([id, next]));
  // Nothing is stored: the other tests look at the same documents.
  await page.route(`**/api/v1/documents/${id}`, async (route) => {
    const answer = await route.fetch({ method: "GET" });
    await route.fulfill({ json: { ...(await answer.json()), storage_path: 5 } });
  });
  await panel.getByRole("combobox", { name: "Storage path" }).click();
  await page.getByRole("option", { name: "Home/Contracts" }).click();
  await expect(row(`5:${id}`)).toBeVisible();
  await panel.getByRole("button", { name: "Next document" }).click();
  await expect(panel.getByRole("heading")).toHaveText(title);
});

test("sets the storage path of several documents while Paperless-ngx queues the change", async ({ page, request }) => {
  const FAKE = "http://localhost:8113/__fake__/bulk";
  // Few enough for the grid to draw every row.
  const old = "created_to=2022-12-31";
  const titles = ["Business registration", "Framework agreement"];
  await openList(page, { search: `no_storage_path=true&${old}` });
  const row = (title: string) => page.getByRole("row", { name: new RegExp(title) });
  const tick = async () => {
    for (const title of titles) await row(title).getByRole("checkbox").click();
    await page.getByRole("toolbar", { name: "2 selected" }).getByRole("button", { name: "Storage path" }).click();
  };
  const dialog = page.getByRole("dialog", { name: "Set storage path of 2 documents" });
  // The switch is the whole server's. No other test makes a bulk edit, and a queued one ends the same.
  await request.post(`${FAKE}/async`);
  try {
    await tick();
    await dialog.getByRole("combobox", { name: "Storage path" }).click();
    await page.getByRole("option", { name: /^Car \d/ }).click();
    await dialog.getByRole("button", { name: "Apply" }).click();
    // Accepted, not done: the dialog waits, and the rows behind it are still there.
    await expect(dialog.getByRole("button", { name: "Apply" })).toBeDisabled();
    await expect(page.locator(".ag-row").filter({ hasText: titles[0] })).toBeAttached();
    await expect(page.getByText("2 documents updated")).toBeVisible();
    for (const title of titles) await expect(row(title)).toHaveCount(0);
  } finally {
    await request.post(`${FAKE}/sync`);
  }
  await page.goto(`/documents?storage_paths=7&${old}`);
  await listReady(page);
  await tick();
  await dialog.getByRole("button", { name: "Remove storage path" }).click();
  for (const title of titles) await expect(row(title)).toHaveCount(0);
});

test("creates and deletes a storage path", async ({ page }) => {
  const name = unique("Smoke/Path");
  await openList(page);
  await page.getByRole("link", { name: "Manage" }).click();
  await page.getByRole("tab", { name: "Storage paths" }).click();
  await page.getByRole("button", { name: "New storage path", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "New storage path" });
  await dialog.getByLabel("Name").fill(name);
  await dialog.getByLabel("Path template").fill("{{ title");
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(dialog.getByLabel("Path template")).toHaveAttribute("aria-invalid", "true");
  await dialog.getByLabel("Path template").fill("smoke/{title}");
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(page.getByText(`“${name}” created`)).toBeVisible();

  await page.getByRole("textbox", { name: "Search storage paths" }).fill(name);
  // As the server wrote it down, not as it was typed.
  await expect(page.getByText("smoke/{{ title }}")).toBeVisible();
  await page.getByRole("button", { name: `Delete ${name}` }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText(`“${name}” deleted`)).toBeVisible();
});

test("shows storage paths as a tree in Manage, and renames a whole folder", async ({ page }) => {
  const [before, after] = [unique("Before"), unique("After")];
  await openList(page);
  const headers = { "X-Requested-With": "SimplePaperless", Origin: new URL(page.url()).origin };
  const ids: number[] = [];
  try {
    for (const name of [`${before}/One`, `${before}/Two`]) {
      const response = await page.request.post("/api/v1/storage-paths", { headers, data: { name, path: "{{ title }}" } });
      expect(response.status()).toBe(201);
      ids.push((await response.json()).id);
    }
    await page.goto("/manage/storage-paths");
    await page.getByRole("textbox", { name: "Search storage paths" }).fill(`${before}/`);
    const cells = page.getByRole("table").getByRole("row").filter({ has: page.getByText("{{ title }}") }).locator("td:first-child");
    await expect(cells).toHaveCount(2);
    await expect(page.getByText("Folder only")).toBeVisible();

    // What is to be seen of the upright line in each row: it goes on where the row above ends.
    const lines = await cells.evaluateAll((nodes) =>
      nodes.map((cell) => {
        const row = cell.getBoundingClientRect();
        const column = cell.querySelector("[data-line]")!;
        const box = column.getBoundingClientRect();
        const line = getComputedStyle(column, "::before");
        const top = Math.max(row.top, box.top + parseFloat(line.top));
        const bottom = Math.min(row.bottom, box.bottom - parseFloat(line.bottom));
        return { kind: column.getAttribute("data-line"), clip: getComputedStyle(cell).clipPath, x: box.x, top, bottom, row: [row.top, row.bottom] };
      }),
    );
    expect(lines.map(({ kind }) => kind)).toEqual(["branch", "last"]);
    expect(lines.map(({ clip }) => clip)).toEqual(["inset(0px)", "inset(0px)"]);
    expect(lines[0].x).toBe(lines[1].x);
    expect([lines[0].top, lines[0].bottom]).toEqual(lines[0].row);
    expect(lines[1].top).toBeCloseTo(lines[0].bottom, 1);
    expect(lines[1].bottom).toBeLessThan(lines[1].row[1]);

    await page.getByRole("button", { name: `Rename folder ${before}` }).click();
    const dialog = page.getByRole("dialog", { name: "Rename folder" });
    await expect(dialog.getByText("2 storage paths are renamed.")).toBeVisible();
    await dialog.getByLabel("Name").fill(after);
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("2 storage paths renamed")).toBeVisible();
    const { results } = await (await page.request.get("/api/v1/storage-paths")).json();
    const names = results.filter(({ id }: { id: number }) => ids.includes(id)).map(({ name }: { name: string }) => name);
    expect(names.sort()).toEqual([`${after}/One`, `${after}/Two`]);
  } finally {
    for (const id of ids) await page.request.delete(`/api/v1/storage-paths/${id}`, { headers });
  }
});

test("does not call a storage path that is hidden “none”", async ({ page }) => {
  await openList(page, { user: "reader" });
  await groupByStoragePath(page);
  await page.getByRole("button", { name: "Collapse all" }).click();
  await page.getByRole("button", { name: "Expand Not visible to you" }).click();
  await expect(page.locator('.ag-full-width-row[row-id$=":__not_visible__"]')).toContainText("27");
  const first = page.getByRole("gridcell").filter({ has: page.getByRole("button", { name: "Preview" }) }).first();
  await first.click();
  await expect(page).toHaveURL(/\/documents\/\d+$/);
  await expect(page.getByRole("tabpanel").getByText("Not visible to you")).toBeVisible();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("shows folders as soon as the list is grouped by storage path", async ({ page }) => {
    await openList(page, { search: "storage_paths=5,10" });
    await page.getByRole("button", { name: "View options" }).click();
    await page.getByRole("button", { name: "Storage path" }).first().click();
    await expect(page.getByRole("switch", { name: "Show as folders" })).toBeChecked();
    await page.getByRole("button", { name: "Close" }).click();
    await expect
      .poll(() => headers(page))
      .toEqual(["1 Home", "2 Home/Contracts", "1 Work", "2 Work/Travel", "3 Work/Travel/Receipts"]);
    // 12 px a level, one more than the header has.
    const [outer, inner] = [await firstIn(page, FOLDER.contracts, "img"), await firstIn(page, FOLDER.receipts, "img")];
    expect(inner - outer).toBe(12);
    expect(outer).toBeGreaterThan(16 + 24);
  });

  test("keeps the bars on their headers far down the list", async ({ page }) => {
    await openList(page);
    await page.getByRole("button", { name: "View options" }).click();
    await page.getByRole("button", { name: "Storage path" }).first().click();
    await page.getByRole("button", { name: "Close" }).click();
    await expect.poll(async () => (await headers(page))[0]).toBe("1 Car");
    // Past rows the grid has never drawn, whose heights it only guesses, to the header of Home.
    await page.locator(".ag-body-viewport").evaluate((node) => node.scrollTo({ top: node.scrollHeight * 0.46 }));
    const top = (selector: string) =>
      page.locator(selector).evaluate((node) => Math.round(node.getBoundingClientRect().top));
    const home = `.ag-full-width-row[row-id="${headerId(FOLDER.home)}"]`;
    await page.locator(home).waitFor();
    await expect
      .poll(async () => (await top('.sp-group-range:has([aria-label="Collapse Home"])')) - (await top(home)))
      .toBe(0);
  });

  test("begins with a folder and ends with the documents without a storage path", async ({ page }) => {
    await openList(page);
    await page.getByRole("button", { name: "View options" }).click();
    await page.getByRole("button", { name: "Storage path" }).first().click();
    await page.getByRole("button", { name: "Close" }).click();
    await expect(page.locator('.ag-full-width-row[row-index="0"]')).toHaveAttribute("row-id", headerId(FOLDER.car));
    await expect(page.getByRole("button", { name: "Collapse Car" }).first()).toBeInViewport();

    // Each jump gives the rows it comes to their real heights, which moves the end.
    const bar = page.locator('.sp-group-range:has([aria-label="Collapse No storage path"]) > *');
    await expect(async () => {
      await page.locator(".ag-body-viewport").evaluate((node) => node.scrollTo({ top: node.scrollHeight }));
      await expect(bar).toBeInViewport({ timeout: 500 });
    }).toPass();
    // The pinned bar of the last group is the only one left, and says no more than its name and a
    // number. Which number is not for this test: others give documents a storage path meanwhile.
    await expect(bar).toHaveText(/^No storage path\d+$/);
    await page.getByRole("button", { name: "View options" }).click();
    await page.getByRole("button", { name: "Collapse all" }).click();
    await expect
      .poll(() => headers(page))
      .toEqual(["1 Car", "1 Finance", "1 Health", "1 Home", "1 Work", "1 No storage path"]);
  });

  test("fits the folders on the screen, large enough for a finger", async ({ page }) => {
    await openList(page);
    await page.getByRole("button", { name: "View options" }).click();
    await page.getByRole("button", { name: "Storage path" }).first().click();
    await page.getByRole("button", { name: "Close" }).click();
    await page.getByRole("button", { name: /^Show filters/ }).click();
    await openSection(page);
    expect(await touchSize(page.getByRole("button", { name: "Expand Work" }))).toBeGreaterThanOrEqual(44);
    await page.getByRole("checkbox", { name: /^Work, / }).click();
    await page.getByRole("button", { name: "Show 72 documents" }).click();

    await expect.poll(async () => (await headers(page)).slice(0, 2)).toEqual(["1 Work", "2 Work/Clients"]);
    const collapse = (name: string) => page.getByRole("button", { name: `Collapse ${name}`, exact: true });
    const [outer, inner] = [await collapse("Work").boundingBox(), await collapse("Work/Clients").boundingBox()];
    expect(inner!.x - outer!.x).toBe(12);
    await collapse("Work/Clients").tap();
    await collapse("Work/Invoices").tap();
    await expect
      .poll(() => headers(page))
      .toEqual(["1 Work", "2 Work/Clients", "2 Work/Invoices", "2 Work/Travel", "3 Work/Travel/Receipts"]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  });
});
