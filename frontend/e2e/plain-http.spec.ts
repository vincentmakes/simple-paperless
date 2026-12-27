import { expect, listReady, signIn, test } from "./fixtures";

/**
 * Opened from another device over plain http. A name that is not localhost, as
 * browsers make an exception for that one.
 */
test.use({
  launchOptions: { args: ["--host-resolver-rules=MAP nas.test 127.0.0.1", "--no-proxy-server"] },
});

test.describe("with the default settings", () => {
  test.use({ baseURL: "http://nas.test:8104" });

  test("says why the sign-in does not last, instead of asking again and again", async ({ page }) => {
    await signIn(page);
    await expect(page.getByRole("alert")).toContainText("opened over plain http");
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeEnabled();
    await expect(page.getByText("Your session has ended")).toHaveCount(0);
    expect(await page.context().cookies()).toEqual([]);
  });
});

test.describe("with the default settings on localhost", () => {
  test.use({ baseURL: "http://localhost:8104" });

  test("signs in, with a cookie no other host can set", async ({ page }) => {
    await signIn(page);
    await listReady(page);
    expect(await page.context().cookies()).toMatchObject([
      { name: "__Host-sp_session", secure: true, httpOnly: true, sameSite: "Strict" },
    ]);
  });
});

test.describe("with SESSION_COOKIE_SECURE=false", () => {
  test.use({ baseURL: "http://nas.test:8103" });

  test("signs in, and stays signed in", async ({ page }) => {
    await signIn(page);
    await listReady(page);
    await page.reload();
    await listReady(page);
  });
});
