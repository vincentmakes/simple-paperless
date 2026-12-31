import de from "../src/i18n/locales/de/auth.json" with { type: "json" };
import deCommon from "../src/i18n/locales/de/common.json" with { type: "json" };
import deSettings from "../src/i18n/locales/de/settings.json" with { type: "json" };
import frSettings from "../src/i18n/locales/fr/settings.json" with { type: "json" };
import { expect, shellStored, test } from "./fixtures";

// The texts come from the files: a pull request that only words a translation better does not run
// this test, and must not break it.
test.use({ locale: "de-CH" });

test("speaks the browser's language, then the chosen one", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await page.getByLabel(de.username).fill("demo");
  await page.getByLabel(de.password, { exact: true }).fill("demo");
  await page.getByRole("button", { name: de.submit, exact: true }).click();
  await expect(page.getByRole("link", { name: deCommon.nav.manage })).toBeVisible();

  await page.goto("/settings");
  await page.getByRole("combobox", { name: deSettings.language.label }).click();
  await page.getByRole("option", { name: "Français" }).click();
  const heading = page.getByRole("heading", { name: frSettings.title, level: 1 });
  await expect(heading).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");

  // Now the service worker answers, which has to have the texts as well.
  await shellStored(page);
  await page.reload();
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  await expect(heading).toBeVisible();
  await expect(page.getByRole("combobox", { name: frSettings.language.label })).toHaveText("Français");
});
