import { expect, listReady, openList, signIn, test } from "./fixtures";

test("refuses a wrong password, then lets the right one in", async ({ page }) => {
  await signIn(page, "demo", "wrong");
  await expect(page.getByRole("alert")).toHaveText("The username or password is wrong.");
  await page.getByLabel("Password", { exact: true }).fill("demo");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await listReady(page);
});

test("asks for a one-time code where the account needs one", async ({ page }) => {
  await signIn(page, "mfa");
  await page.getByLabel("One-time code").fill("123456");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await listReady(page);
});

test("signs out", async ({ page }) => {
  await openList(page);
  await page.getByRole("button", { name: /^Open user menu/ }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page.getByLabel("Username")).toBeVisible();
  await page.goto("/documents");
  await expect(page.getByLabel("Username")).toBeVisible();
});
