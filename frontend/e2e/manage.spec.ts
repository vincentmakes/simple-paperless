import { expect, openList, test, unique } from "./fixtures";

test("creates and deletes a tag", async ({ page }) => {
  const name = unique("Smoke");
  await openList(page);
  await page.getByRole("link", { name: "Manage" }).click();
  await page.getByRole("button", { name: "New tag" }).click();
  const dialog = page.getByRole("dialog", { name: "New tag" });
  await dialog.getByLabel("Name").fill(name);
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(page.getByText(`“${name}” created`)).toBeVisible();
  await expect(dialog).toHaveCount(0);

  await page.getByRole("textbox", { name: "Search tags" }).fill(name);
  await page.getByRole("button", { name: `Delete ${name}` }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText(`“${name}” deleted`)).toBeVisible();
  await expect(page.getByText(`No matches for “${name}”`)).toBeVisible();
});

test.describe("when a call fails", () => {
  // `page.route` does not see what passes a service worker.
  test.use({ serviceWorkers: "block" });

  test("says so in the dialog", async ({ page }) => {
    await openList(page);
    await page.getByRole("link", { name: "Manage" }).click();
    await page.route("**/api/v1/tags", (route) =>
      route.request().method() === "POST" ? route.abort() : route.fallback(),
    );
    await page.getByRole("button", { name: "New tag" }).click();
    const dialog = page.getByRole("dialog", { name: "New tag" });
    await dialog.getByLabel("Name").fill(unique("Smoke"));
    await dialog.getByRole("button", { name: "Create" }).click();
    // Found by role inside the dialog: so a screen reader is told as well.
    await expect(dialog.getByRole("alert")).toContainText("cannot be reached");
  });
});
