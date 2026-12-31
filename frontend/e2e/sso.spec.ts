import { expect, listReady, test } from "./fixtures";
import type { Page } from "@playwright/test";

// Its identity provider is on 127.0.0.1, another site to the browser: the way there and back is a
// cross-site navigation, as in production, and decides which cookies come along.
test.use({ baseURL: "http://localhost:8106" });

const IDP = /^http:\/\/127\.0\.0\.1:8113\/__fake__\/idp\/authorize\?/;

/** From the sign-in page to the identity provider, and there to one of its links. */
async function chooseAtProvider(page: Page, link: string): Promise<void> {
  await page.getByRole("button", { name: "Sign in with Fake SSO" }).click();
  await expect(page).toHaveURL(IDP);
  await page.getByRole("link", { name: link, exact: true }).click();
}

test("signs in through the identity provider, and stays signed in", async ({ page, context }) => {
  await page.goto("/login");
  await chooseAtProvider(page, "Continue as demo");
  await listReady(page);
  await expect(page).toHaveURL(/^http:\/\/localhost:8106\/documents$/);
  // The one of the sign-on is gone, and the session is as strict as after a password.
  const cookies = await context.cookies("http://localhost:8106");
  expect(cookies.map(({ name, sameSite }) => [name, sameSite])).toEqual([["sp_session", "Strict"]]);

  await page.reload();
  await listReady(page);
});

test("goes on to where the user was heading", async ({ page }) => {
  await page.goto("/manage/tags");
  await expect(page).toHaveURL(/\/login\?next=/);
  await chooseAtProvider(page, "Continue as demo");
  await expect(page).toHaveURL(/^http:\/\/localhost:8106\/manage\/tags$/);
  await expect(page.getByRole("tab", { name: "Tags", selected: true })).toBeVisible();
});

test("comes back after a cancelled sign-on, and a password still works", async ({ page }) => {
  await page.goto("/login");
  await chooseAtProvider(page, "Cancel");
  await expect(page.getByRole("alert")).toContainText("The sign-in was cancelled.");
  await page.getByLabel("Username").fill("demo");
  await page.getByLabel("Password", { exact: true }).fill("demo");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await listReady(page);
});

test("explains that an account with a one-time code needs another way in", async ({ page }) => {
  await page.goto("/login");
  await chooseAtProvider(page, "Continue as mfa");
  await expect(page.getByRole("alert")).toContainText("also asks for a one-time code");
  await expect(page.getByRole("button", { name: "Sign in with Fake SSO" })).toBeEnabled();
});
