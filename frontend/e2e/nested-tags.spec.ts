import type { Page } from "@playwright/test";
import { expect, listReady, makePdf, openList, test, touchSize, unique } from "./fixtures";

/**
 * Parent ─ Child ─ Grandchild, with a document that has only Parent and one in each branch. They
 * belong to one test alone: the four workers share the fake server, whose archive must stay as it is.
 */
interface Family {
  parent: string;
  child: string;
  grandchild: string;
  ids: { parent: number; child: number; grandchild: number };
  documents: { top: number; deep: number };
}

const CSRF = { "X-Requested-With": "SimplePaperless", Origin: "http://localhost:8103" };

async function withFamily(page: Page, run: (family: Family) => Promise<void>) {
  const { request } = page;
  const [parent, child, grandchild] = ["Parent", "Child", "Grandchild"].map(unique);
  const makeTag = async (name: string, parentId: number | null) => {
    const data = { name, color: "#3f7d3a", parent: parentId };
    const answer = await request.post("/api/v1/tags", { headers: CSRF, data });
    expect(answer.status()).toBe(201);
    return (await answer.json()).id as number;
  };
  const makeDocument = async (title: string, tag: number) => {
    const file = { name: "nested.pdf", mimeType: "application/pdf", buffer: makePdf(title) };
    const answer = await request.post("/api/v1/documents/upload", {
      headers: CSRF,
      multipart: { file, title, tags: String(tag) },
    });
    expect(answer.status(), await answer.text()).toBe(202);
    const { task_id: task } = await answer.json();
    let id = 0;
    await expect
      .poll(async () => (id = (await (await request.get(`/api/v1/tasks/${task}`)).json()).document_id))
      .toBeTruthy();
    // Without the inbox tag, which a new document gets, it is in this family's groups only.
    const { tags } = await (await request.get(`/api/v1/documents/${id}`)).json();
    const { results } = await (await request.get("/api/v1/tags")).json();
    const inbox = results.filter((t: { is_inbox_tag: boolean }) => t.is_inbox_tag).map((t: { id: number }) => t.id);
    const data = { tags: tags.filter((t: number) => !inbox.includes(t)) };
    const patched = await request.patch(`/api/v1/documents/${id}`, { headers: CSRF, data });
    expect(patched.status(), await patched.text()).toBe(200);
    return id;
  };
  const top = await makeTag(parent, null);
  const documents: number[] = [];
  try {
    const middle = await makeTag(child, top);
    const bottom = await makeTag(grandchild, middle);
    documents.push(await makeDocument("Nested top", top), await makeDocument("Nested deep", bottom));
    await run({
      parent, child, grandchild,
      ids: { parent: top, child: middle, grandchild: bottom },
      documents: { top: documents[0], deep: documents[1] },
    });
  } finally {
    for (const id of documents) await request.delete(`/api/v1/documents/${id}`, { headers: CSRF });
    // With all below it. 404 when the test has deleted it itself.
    const deleted = await request.delete(`/api/v1/tags/${top}`, { headers: CSRF });
    expect([204, 404]).toContain(deleted.status());
  }
}

const show = async (page: Page, { ids }: Family) => {
  await page.goto(`/documents?tags_any=${ids.parent}`);
  await listReady(page);
};
/** "level name count" of the headers, in the order in which they are drawn. */
const headers = (page: Page) =>
  page.locator(".ag-full-width-row").evaluateAll((rows) =>
    rows
      .sort((a, b) => Number(a.getAttribute("row-index")) - Number(b.getAttribute("row-index")))
      .map((row) => {
        const label = row.querySelector("button[aria-expanded]")!.getAttribute("aria-label")!;
        const name = label.replace(/^(Collapse|Expand) /, "");
        // The name can end with a digit.
        const count = row.textContent!.split(name.split(" › ").at(-1)!).at(-1);
        return `${row.getAttribute("aria-level")} ${name} ${count}`;
      }),
  );
const lines = ({ parent, child, grandchild }: Family) => [
  `1 ${parent} 2`,
  `2 ${parent} › ${child} 1`,
  `3 ${parent} › ${child} › ${grandchild} 1`,
];
/** Where a row begins, by what is first in it. */
const start = async (page: Page, group: number, document: number, what: string) => {
  const row = page.locator(`.ag-row[row-id="/${group}:${document}"]`);
  return (await row.locator(what).first().boundingBox())!.x;
};
const previewOf = (page: Page) => page.getByRole("complementary", { name: "Document preview" });

test("groups by nested tags as it does by folders", async ({ page }) => {
  await openList(page);
  await withFamily(page, async (family) => {
    const { ids, documents, parent, child } = family;
    await show(page, family);
    const eye = 'button[aria-pressed="false"]';
    const plain = (await page.locator(".ag-row").first().locator(eye).boundingBox())!.x;
    await page.getByRole("button", { name: "Group by" }).click();
    await page.getByRole("menuitemradio", { name: "Tags" }).click();
    await expect.poll(() => headers(page)).toEqual(lines(family));
    // 20 px a level, one more than the header has.
    expect(await start(page, ids.parent, documents.top, eye)).toBe(plain + 20);
    expect(await start(page, ids.grandchild, documents.deep, eye)).toBe(plain + 60);
    await expect(page.locator(`.ag-row[row-id="/${ids.parent}:${documents.deep}"]`)).toHaveCount(0);

    // A tick on the parent takes everything below it.
    await page.getByRole("checkbox", { name: `Select all in ${parent}`, exact: true }).click();
    await expect(page.getByRole("toolbar", { name: "2 selected" })).toBeVisible();
    await page.keyboard.press("Escape");

    // The arrow keys close and open it, and what is closed stays closed.
    const middle = page.locator(`.ag-full-width-row[row-id$=":/${ids.child}"]`);
    await middle.click({ position: { x: 700, y: 20 } });
    if ((await middle.getAttribute("aria-expanded")) === "true") await page.keyboard.press("ArrowLeft");
    await expect.poll(() => headers(page)).toEqual(lines(family).slice(0, 2));
    await page.reload();
    await expect.poll(() => headers(page)).toEqual(lines(family).slice(0, 2));
    await page.getByRole("button", { name: "Expand all" }).click();

    // Off, a document is under each of its tags.
    await page.getByRole("button", { name: "Group by: Tags" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Show nested" }).click();
    await page.keyboard.press("Escape");
    // Flat groups have no level.
    const flat = [`null ${child} 1`, `null ${family.grandchild} 1`, `null ${parent} 2`];
    await expect.poll(() => headers(page)).toEqual(flat);
    await page.reload();
    await expect.poll(() => headers(page)).toEqual(flat);
  });
});

test("brings the parents of a tag along in the preview, and takes its children away with it", async ({ page }) => {
  await openList(page);
  await withFamily(page, async (family) => {
    const { parent, child, grandchild, documents, ids } = family;
    const stored = async () =>
      new Set((await (await page.request.get(`/api/v1/documents/${documents.top}`)).json()).tags);
    await show(page, family);
    await page.locator(`.ag-row[row-id="${documents.top}"]`).getByRole("button", { name: "Preview" }).click();
    const panel = previewOf(page);
    const chip = (name: string) => panel.getByRole("button", { name: `Remove tag ${name}` });
    await panel.getByRole("button", { name: "Add tag" }).click();
    await page.getByRole("dialog", { name: "Add tag" }).getByRole("combobox").fill(grandchild);
    await page.getByRole("option", { name: new RegExp(grandchild) }).click();
    await expect(page.getByText(`Tag “${grandchild}” added, with 1 tag above it`)).toBeVisible();
    await page.keyboard.press("Escape");
    for (const name of [parent, child, grandchild]) await expect(chip(name)).toBeVisible();
    expect(await stored()).toEqual(new Set([ids.parent, ids.child, ids.grandchild]));

    await chip(child).click();
    await expect(page.getByText(`Tag “${child}” removed, with 1 tag below it`)).toBeVisible();
    await expect(chip(grandchild)).toHaveCount(0);
    expect(await stored()).toEqual(new Set([ids.parent]));
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(chip(grandchild)).toBeVisible();
    await expect.poll(stored).toEqual(new Set([ids.parent, ids.child, ids.grandchild]));
  });
});

test("nests a tag in Manage, and warns before a parent is deleted", async ({ page }) => {
  await openList(page);
  await withFamily(page, async (family) => {
    const { parent, child, grandchild } = family;
    const loose = unique("Loose");
    await page.goto("/manage/tags");
    await page.getByRole("button", { name: "New tag" }).click();
    const dialog = page.getByRole("dialog", { name: "New tag" });
    await dialog.getByLabel("Name").fill(loose);
    await dialog.getByRole("combobox", { name: "Parent tag" }).fill(grandchild);
    await page.getByRole("option", { name: new RegExp(grandchild) }).click();
    await dialog.getByRole("button", { name: "Create" }).click();
    await expect(page.getByText(`“${loose}” created`)).toBeVisible();

    await page.getByRole("textbox", { name: "Search tags" }).fill(loose);
    const rows = page.getByRole("table").getByRole("row");
    // With the way to it, each moved in below the last.
    await expect(rows).toHaveCount(5);
    const lefts: number[] = [];
    for (const name of [parent, child, grandchild, loose]) lefts.push((await rows.getByTitle(name).boundingBox())!.x);
    expect(lefts.map((x) => x - lefts[0])).toEqual([0, 20, 40, 60]);

    await page.getByRole("button", { name: `Delete ${parent}` }).click();
    const warning = page.getByRole("alertdialog");
    await expect(warning).toContainText(`The 3 tags below it are deleted too: ${child}, ${grandchild}, ${loose}.`);
    await warning.getByRole("button", { name: "Delete" }).click();
    await expect(page.getByText(`“${parent}” deleted`)).toBeVisible();
    const { results } = await (await page.request.get("/api/v1/tags")).json();
    const left = results.map((tag: { name: string }) => tag.name);
    for (const name of [parent, child, grandchild, loose]) expect(left).not.toContain(name);
  });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("groups by nested tags, and moves the documents in", async ({ page }) => {
    await openList(page);
    await withFamily(page, async (family) => {
      const { ids, documents, parent } = family;
      await show(page, family);
      await page.getByRole("button", { name: "View options" }).click();
      await page.getByRole("button", { name: "Tags" }).first().click();
      await expect(page.getByRole("switch", { name: "Show nested" })).toBeChecked();
      await page.getByRole("button", { name: "Close" }).click();
      await expect.poll(() => headers(page)).toEqual(lines(family));
      // 12 px a level.
      const outer = await start(page, ids.parent, documents.top, "img");
      expect((await start(page, ids.grandchild, documents.deep, "img")) - outer).toBe(24);

      // The filter: one tag a row, large enough for a finger, and only the tag that was ticked.
      await page.getByRole("button", { name: /^Show filters/ }).click();
      const section = page.getByRole("button", { name: /^Tags/ });
      if ((await section.getAttribute("aria-expanded")) !== "true") await section.click();
      await page.getByLabel("Find a tag").fill(family.grandchild);
      const box = page.getByRole("checkbox", { name: new RegExp(`${family.grandchild}, `) });
      const arrow = page.getByRole("button", { name: `Collapse ${parent}`, exact: true });
      expect(await touchSize(arrow.last())).toBeGreaterThanOrEqual(44);
      await box.click();
      await expect(page).toHaveURL(new RegExp(`tags_any=${ids.parent},${ids.grandchild}$`));
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
    });
  });
});
