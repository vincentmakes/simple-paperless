import { createInstance } from "i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import { SUPPORTED_LANGUAGES } from ".";
import { buildLanguages, createLocaleBackend, LANGUAGE_KEY, languageOptions } from "./languages";

const english = {
  common: { save: "Save", cancel: "Cancel", files_one: "{{count}} file", files_other: "{{count}} files" },
  auth: { title: "Sign in" },
};
const languages = ["en", "fr", "de", "it", "es", "pt-PT", "zh-CN", "ko"].map((code) => ({
  code,
  label: code,
}));

/** The app's own configuration, with invented texts and a browser that prefers `browser`. */
async function start(browser: string[], loaders: Parameters<typeof createLocaleBackend>[0] = {}) {
  vi.spyOn(navigator, "languages", "get").mockReturnValue(browser);
  const i18n = createInstance();
  await i18n
    .use(LanguageDetector)
    .use(createLocaleBackend(loaders))
    .init({ ...languageOptions(languages), resources: { en: english }, ns: ["common", "auth"] });
  return i18n;
}

afterEach(() => vi.restoreAllMocks());

it("has English first and the others by their names", () => {
  const names = {
    "./locales/es/language.json": { name: "Español" },
    "./locales/en/language.json": { name: "English" },
    "./locales/zh-CN/language.json": { name: "简体中文" },
    "./locales/de/language.json": { name: "Deutsch" },
  };
  expect(buildLanguages(names)).toEqual([
    { code: "en", label: "English" },
    { code: "de", label: "Deutsch" },
    { code: "es", label: "Español" },
    { code: "zh-CN", label: "简体中文" },
  ]);
});

it("finds the folders of the app", () => {
  expect(SUPPORTED_LANGUAGES[0]).toEqual({ code: "en", label: "English" });
});

describe("the backend", () => {
  const read = (backend: ReturnType<typeof createLocaleBackend>, language: string, file: string) =>
    new Promise<[unknown, unknown]>((resolve) =>
      backend.read(language, file, (error, texts) => resolve([error, texts])),
    );
  const failure = new Error("offline");
  const backend = createLocaleBackend({
    "./locales/de/common.json": async () => ({ save: "Speichern" }),
    "./locales/de/auth.json": () => Promise.reject(failure),
  });

  it("gives the texts of a file", async () => {
    expect(await read(backend, "de", "common")).toEqual([null, { save: "Speichern" }]);
  });

  it("gives no texts, and no failure, for a file that the language lacks", async () => {
    expect(await read(backend, "de", "manage")).toEqual([null, {}]);
    expect(await read(backend, "fr", "common")).toEqual([null, {}]);
  });

  it("passes on that a file did not load", async () => {
    expect(await read(backend, "de", "auth")).toEqual([failure, null]);
  });
});

it("shows English for each text that a language lacks", async () => {
  const i18n = await start(["de"], {
    "./locales/de/common.json": async () => ({
      save: "Speichern",
      files_one: "{{count}} Datei",
      files_other: "{{count}} Dateien",
    }),
  });
  expect(i18n.resolvedLanguage).toBe("de");
  expect(i18n.t("save")).toBe("Speichern");
  expect(i18n.t("files", { count: 2 })).toBe("2 Dateien");
  expect(i18n.t("cancel")).toBe("Cancel");
  expect(i18n.t("auth:title")).toBe("Sign in");
});

it("shows English when a language does not load", async () => {
  const i18n = await start(["de"], {
    "./locales/de/common.json": () => Promise.reject(new Error("offline")),
  });
  expect(i18n.t("save")).toBe("Save");
  expect(i18n.resolvedLanguage).toBe("en");
});

it("shows the English plural to a language with other forms", async () => {
  const i18n = await start(["ko"]);
  expect(i18n.t("files", { count: 1 })).toBe("1 file");
  expect(i18n.t("files", { count: 5 })).toBe("5 files");
});

it("has English ready at once, without waiting", () => {
  vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-GB"]);
  const i18n = createInstance();
  void i18n
    .use(LanguageDetector)
    .use(createLocaleBackend({}))
    .init({ ...languageOptions(languages), resources: { en: english }, ns: ["common", "auth"] });
  expect(i18n.isInitialized).toBe(true);
  expect(i18n.t("save")).toBe("Save");
});

it.each([
  [["de"], "de"],
  [["de-CH"], "de"],
  // European Portuguese has the folder. Until somebody adds pt-BR it serves Brazil too.
  [["pt-PT"], "pt-PT"],
  [["pt-BR"], "pt-PT"],
  [["pt"], "pt-PT"],
  [["zh-CN"], "zh-CN"],
  [["zh-TW"], "zh-CN"],
  [["zh-Hant-HK"], "zh-CN"],
  [["zh"], "zh-CN"],
  [["en-GB"], "en"],
  [["nl"], "en"],
  [["nl", "fr"], "fr"],
  // The first language counts, not the first that has a folder of exactly that name.
  [["de-CH", "en"], "de"],
])("takes for a browser set to %j the language %s", async (browser, expected) => {
  expect((await start(browser)).language).toBe(expected);
});

it("takes the language that was chosen before that of the browser", async () => {
  localStorage.setItem(LANGUAGE_KEY, "fr");
  expect((await start(["de"])).language).toBe("fr");
});
