import { expect, expectRenderedPdf, listReady, openList, signIn, test } from "./fixtures";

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

test("signs out the other tabs too", async ({ page, context }) => {
  await openList(page);
  const other = await context.newPage();
  await other.goto("/documents");
  await listReady(other);
  await page.getByRole("button", { name: /^Open user menu/ }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  // Nobody has touched it.
  await expect(other.getByLabel("Username")).toBeVisible();
  await expect(other).toHaveURL(/\/login$/);
  await expect(other.getByRole("grid")).toHaveCount(0);
});

test("leaves nothing of the documents in the browser's cache after signing out", async ({ page }) => {
  await openList(page);
  const row = page.getByRole("row", { name: /housing association/ });
  await row.getByText("Letter from the housing association").click();
  await expect(page).toHaveURL(/\/documents\/\d+$/);
  const id = page.url().split("/").pop();
  /** Whether the browser can show the thumbnail without asking the gateway. */
  const cached = () =>
    page.evaluate(async (url) => {
      const options: RequestInit = { cache: "only-if-cached", mode: "same-origin" };
      return (await fetch(url, options).catch(() => null))?.ok ?? false;
    }, `/api/v1/documents/${id}/thumb`);
  await page.evaluate(async (url) => (await fetch(url)).blob(), `/api/v1/documents/${id}/thumb`);
  expect(await cached()).toBe(true);

  const cookies = await page.context().cookies();
  await page.goto("/settings");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByLabel("Username")).toBeVisible();
  // `Vary: Cookie` hides a cached file from others. With the old cookie back,
  // it would be found if it were still there.
  await page.context().addCookies(cookies);
  expect(await cached()).toBe(false);
});

test.describe("what the sign-in page loads", () => {
  // The service worker stores the app in the background, the grid included.
  test.use({ serviceWorkers: "block" });

  test("is neither the grid nor pdf.js", async ({ page }) => {
    const heavy: string[] = [];
    page.on("request", (request) => {
      const { pathname } = new URL(request.url());
      if (/ag-grid|pdfjs|pdf\.worker/.test(pathname)) heavy.push(pathname);
    });
    await page.goto("/login", { waitUntil: "networkidle" });
    await expect(page.getByLabel("Username")).toBeVisible();
    expect(heavy).toEqual([]);

    // They still go by these names: later, both are loaded.
    await signIn(page);
    await listReady(page);
    expect(heavy.some((path) => path.includes("ag-grid"))).toBe(true);
    await page.getByText("Letter from the housing association").click();
    await expectRenderedPdf(page);
    expect(heavy.some((path) => path.includes("/pdfjs-"))).toBe(true);
    expect(heavy.some((path) => path.includes("pdf.worker"))).toBe(true);
  });
});
