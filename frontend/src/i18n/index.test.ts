import { localeLoaders } from "./index";

it("loads the texts of the app, and leaves those of the website out of the client", () => {
  const files = Object.keys(localeLoaders);
  expect(files).toContain("./locales/de/common.json");
  expect(files.filter((file) => file.endsWith("/website.json"))).toEqual([]);
});
