import type { BackendModule, InitOptions, ReadCallback } from "i18next";

export interface Language {
  /** The BCP 47 tag that names the folder. */
  code: string;
  /** The language's name in itself. */
  label: string;
}

/** What a language lacks is shown in this one, and it comes with the app. */
export const FALLBACK = "en";

export const LANGUAGE_KEY = "simplepaperless.language";

/** `./locales/zh-CN/common.json` → `["zh-CN", "common"]` */
const parts = (path: string) => path.replace(/\.json$/, "").split("/").slice(-2);

/** The languages of all `locales/<code>/language.json`: English first, the others by name. */
export function buildLanguages(names: Record<string, { name: string }>): Language[] {
  const byName = new Intl.Collator(FALLBACK);
  const rank = ({ code }: Language) => (code === FALLBACK ? 0 : 1);
  return Object.entries(names)
    .map(([path, { name }]) => ({ code: parts(path)[0], label: name }))
    .sort((a, b) => rank(a) - rank(b) || byName.compare(a.label, b.label));
}

/**
 * The language to use for a code that the browser names, or undefined: `de-CH` is served by `de`,
 * and `zh-TW` by `zh-CN`, which is closer than English.
 */
export function matchLanguage(code: string, supported: readonly string[]): string | undefined {
  const base = (tag: string) => tag.toLowerCase().split("-")[0];
  return (
    supported.find((s) => s.toLowerCase() === code.toLowerCase()) ??
    supported.find((s) => s.toLowerCase() === base(code)) ??
    supported.find((s) => base(s) === base(code))
  );
}

/** Loads the texts of a language when it is chosen. `loaders` has one function per file. */
export function createLocaleBackend(
  loaders: Record<string, () => Promise<unknown>>,
): BackendModule {
  const byFile = new Map(
    Object.entries(loaders).map(([path, load]) => [parts(path).join("/"), load]),
  );
  return {
    type: "backend",
    callbackApi: true,
    init() {},
    read(language: string, namespace: string, callback: ReadCallback) {
      const load = byFile.get(`${language}/${namespace}`);
      // A language may lack whole files: no texts, hence English, and no failure.
      if (!load) return callback(null, {});
      load().then(
        (texts) => callback(null, texts as Record<string, string>),
        (error: Error) => callback(error, null),
      );
    },
  };
}

/** How i18next finds the language and falls back. `index.ts` adds the texts. */
export function languageOptions(languages: readonly Language[]): InitOptions {
  const codes = languages.map((l) => l.code);
  return {
    fallbackLng: FALLBACK,
    supportedLngs: codes,
    // Each folder is a language of its own: zh-TW may stand beside zh-CN, and does not mix with it.
    load: "currentOnly",
    // English is in the bundle, the others come through the backend.
    partialBundledLanguages: true,
    defaultNS: "common",
    returnEmptyString: false,
    interpolation: { escapeValue: false },
    detection: {
      order: ["localStorage", "navigator"],
      lookupLocalStorage: LANGUAGE_KEY,
      // A detected language is not a choice: only `setLanguage` stores one.
      caches: [],
      // i18next looks for exact matches through the whole list first. A browser set to de-CH and
      // then en would get English, although there is German.
      convertDetectedLanguage: (code: string) => matchLanguage(code, codes) ?? code,
    },
  };
}
