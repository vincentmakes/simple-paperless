import i18n from "i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import { initReactI18next } from "react-i18next";

import {
  buildLanguages,
  createLocaleBackend,
  FALLBACK,
  LANGUAGE_KEY,
  languageOptions,
} from "./languages";
import auth from "./locales/en/auth.json";
import common from "./locales/en/common.json";
import detail from "./locales/en/detail.json";
import documents from "./locales/en/documents.json";
import manage from "./locales/en/manage.json";
import settings from "./locales/en/settings.json";
import upload from "./locales/en/upload.json";

/**
 * Languages the UI ships with, each named in its own language. A language is a folder in
 * `locales/`, found by itself: see TRANSLATING.md.
 */
export const SUPPORTED_LANGUAGES = buildLanguages(
  import.meta.glob<{ name: string }>("./locales/*/language.json", {
    eager: true,
    import: "default",
  }),
);

/**
 * One function per file that is loaded with its language. `website.json` is not among them: its
 * texts are those of the website, which `website/tools/localize.py` builds with them.
 */
export const localeLoaders = import.meta.glob(
  [
    "./locales/*/*.json",
    "!./locales/en/*",
    "!./locales/*/language.json",
    "!./locales/*/website.json",
  ],
  { import: "default" },
);

const resources = {
  en: { common, auth, settings, documents, detail, upload, manage },
};

void i18n
  .use(LanguageDetector)
  .use(createLocaleBackend(localeLoaders))
  .use(initReactI18next)
  .init({
    ...languageOptions(SUPPORTED_LANGUAGES),
    resources,
    ns: Object.keys(resources.en),
  });

const syncDocumentLanguage = () => {
  document.documentElement.lang = i18n.resolvedLanguage ?? FALLBACK;
};
syncDocumentLanguage();
i18n.on("languageChanged", syncDocumentLanguage);

export async function setLanguage(code: string): Promise<void> {
  try {
    localStorage.setItem(LANGUAGE_KEY, code);
  } catch {
    // Storage can be blocked; the choice then lasts for this visit.
  }
  await i18n.changeLanguage(code);
}

export default i18n;
