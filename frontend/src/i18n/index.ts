import i18n from "i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import { initReactI18next } from "react-i18next";

import auth from "./locales/en/auth.json";
import common from "./locales/en/common.json";
import detail from "./locales/en/detail.json";
import documents from "./locales/en/documents.json";
import manage from "./locales/en/manage.json";
import settings from "./locales/en/settings.json";
import upload from "./locales/en/upload.json";

/**
 * Languages the UI ships with, each named in its own language. To add one,
 * copy `locales/en`, translate it, and register it here and in `resources`.
 */
export const SUPPORTED_LANGUAGES = [{ code: "en", label: "English" }] as const;

const LANGUAGE_KEY = "simplepaperless.language";

const resources = {
  en: { common, auth, settings, documents, detail, upload, manage },
};

void i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources,
    fallbackLng: "en",
    supportedLngs: SUPPORTED_LANGUAGES.map((l) => l.code),
    load: "languageOnly",
    ns: Object.keys(resources.en),
    defaultNS: "common",
    returnEmptyString: false,
    interpolation: { escapeValue: false },
    detection: {
      order: ["localStorage", "navigator"],
      lookupLocalStorage: LANGUAGE_KEY,
      // A detected language is not a choice: only `setLanguage` stores one.
      caches: [],
    },
  });

const syncDocumentLanguage = () => {
  document.documentElement.lang = i18n.resolvedLanguage ?? "en";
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
