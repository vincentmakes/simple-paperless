/**
 * What may be in `locales/`, and what a change does to it: the rules behind `locales.test.ts` and
 * `scripts/i18n.mjs`. Pure functions; not part of the client. Node runs this file as it is, so it
 * has to stay without imports and without TypeScript that needs compiling, such as enums.
 */

export type Json = { [key: string]: unknown };
/** The files of one language by name, `common.json`, with their content. */
export type Files = Record<string, Json>;

/** Every folder has this file with the language's name in itself. It holds no texts of the app. */
export const LANGUAGE_FILE = "language.json";

const PLURAL = /_(zero|one|two|few|many|other)$/;
/** `{{count}}`, with or without a format. */
const COUNT = /^\{\{count(,.*)?\}\}$/;
const FORMS = ["zero", "one", "two", "few", "many", "other"];
/**
 * What nobody sees in a review: control characters, marks that turn the direction of writing, spaces
 * without a width, and U+FFFD, which stands for broken bytes. Not refused are the no-break spaces of
 * French (U+00A0, U+202F) and the joiners that some scripts need (U+200C, U+200D).
 */
const HIDDEN = /[\p{Cc}\u061C\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF\uFFFD]/gu;
const RIGHT_TO_LEFT = new Set(["Arab", "Hebr", "Syrc", "Thaa", "Nkoo", "Adlm", "Rohg", "Mand"]);

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The files with texts. */
const namespaces = (files: Files) => Object.keys(files).filter((file) => file !== LANGUAGE_FILE);

/** Every value with its path, `tags.label`. */
export function flatten(node: Json, prefix = ""): Map<string, unknown> {
  const texts = new Map<string, unknown>();
  for (const [key, value] of Object.entries(node)) {
    if (isObject(value)) {
      for (const [path, text] of flatten(value, `${prefix}${key}.`)) texts.set(path, text);
    } else {
      texts.set(prefix + key, value);
    }
  }
  return texts;
}

/** `x` for each English pair of `x_one` and `x_other`. */
export function pluralKeys(texts: Map<string, unknown>): Set<string> {
  const names = [...texts.keys()].filter((key) => key.endsWith("_one")).map((k) => k.slice(0, -4));
  return new Set(names.filter((name) => texts.has(`${name}_other`)));
}

/** The plural forms that a language has: one and other in English, only other in Korean. */
export function pluralForms(code: string): string[] {
  const has = new Intl.PluralRules(code).resolvedOptions().pluralCategories as string[];
  return FORMS.filter((form) => has.includes(form));
}

/**
 * What i18next fills in, sorted: `{{count, number}}` with its format, and `$t(…)`, which puts in
 * another text.
 */
export function placeholders(text: unknown): string[] {
  const found = String(text).match(/\{\{.+?\}\}|\$t\(.*?\)/g) ?? [];
  return [...new Set(found.map((p) => p.replace(/\s+/g, "").replace(",", ", ")))].sort();
}

/** `<em>` and `</em>` as they are written, each as often as it is there. */
const tags = (text: unknown) => String(text).match(/<[^>]*>/g) ?? [];

/** What `list` has more often than `other`, each once. */
function surplus(list: string[], other: string[]): string[] {
  const rest = [...other];
  const more = list.filter((entry) => {
    const at = rest.indexOf(entry);
    if (at >= 0) rest.splice(at, 1);
    return at < 0;
  });
  return [...new Set(more)];
}

/** What is wrong with the characters of a text, by code point because they cannot be seen, or null. */
function characterProblem(text: string): string | null {
  const found = [...new Set(text.match(HIDDEN))].map(
    (c) => `U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`,
  );
  return found.length ? `contains ${found.join(", ")}, which is broken or cannot be seen` : null;
}

/** The reason why no language can have this folder name, or null. */
export function codeProblem(code: string): string | null {
  let canonical: string;
  try {
    canonical = Intl.getCanonicalLocales(code)[0];
  } catch {
    return "the folder name is not a language tag (BCP 47), such as de or pt-BR";
  }
  if (canonical !== code) return `the folder name has to be written ${canonical}`;
  if (RIGHT_TO_LEFT.has(new Intl.Locale(code).maximize().script ?? "")) {
    return "languages written from right to left cannot be added yet: the layout of the app cannot be mirrored";
  }
  return null;
}

function parse(text: string): Json | null {
  try {
    const content: unknown = JSON.parse(text);
    return isObject(content) ? content : null;
  } catch {
    return null;
  }
}

/** What is wrong with one language. What is missing is not wrong: it is shown in English. */
export function languageProblems(
  code: string,
  sources: Record<string, string>,
  english: Files,
): string[] {
  const wrongCode = codeProblem(code);
  // The plural rules below need a tag that Intl knows.
  if (wrongCode) return [`${code}: ${wrongCode}`];

  const problems: string[] = [];
  if (!(LANGUAGE_FILE in sources)) {
    problems.push(`${code}/${LANGUAGE_FILE}: is missing; it holds the language's name`);
  }
  for (const [file, source] of Object.entries(sources)) {
    const report = (problem: string) => problems.push(`${code}/${file}: ${problem}`);
    if (file !== LANGUAGE_FILE && !Object.hasOwn(english, file)) {
      report("English has no such file");
      continue;
    }
    const content = parse(source);
    if (!content) {
      report("is not a JSON object");
    } else if (file === LANGUAGE_FILE) {
      const { name } = content;
      if (typeof name !== "string" || !name.trim()) report('"name" has to be the language\'s name');
      else {
        const hidden = characterProblem(name);
        if (hidden) report(`"name" ${hidden}`);
      }
    } else {
      textProblems(code, flatten(content), flatten(english[file])).forEach(report);
    }
  }
  return problems;
}

function textProblems(
  code: string,
  texts: Map<string, unknown>,
  english: Map<string, unknown>,
): string[] {
  const problems: string[] = [];
  const plurals = pluralKeys(english);
  const forms = pluralForms(code);
  const usedPlurals = new Set<string>();

  for (const [key, text] of texts) {
    const name = key.replace(PLURAL, "");
    const isPlural = name !== key && plurals.has(name);
    if (isPlural) {
      const form = key.slice(name.length + 1);
      usedPlurals.add(name);
      if (!forms.includes(form)) {
        problems.push(`${key}: this language has no plural form _${form}`);
        continue;
      }
    } else if (!english.has(key)) {
      const why = name !== key && english.has(name) ? "is not a plural in English" : "English has no such key";
      problems.push(`${key}: ${why}`);
      continue;
    }

    if (typeof text !== "string") {
      problems.push(`${key}: is not a text`);
      continue;
    }
    if (!text.trim()) {
      problems.push(`${key}: is empty; leave the key out to show the English text`);
      continue;
    }
    const hidden = characterProblem(text);
    if (hidden) problems.push(`${key}: ${hidden}`);

    const own = placeholders(text);
    // "One document" may leave the number out. Anything else has to be there, as in the English
    // form that is closest: _one for _one, _other for all the rest.
    const allowed = isPlural
      ? [`${name}_one`, `${name}_other`].flatMap((k) => placeholders(english.get(k)))
      : placeholders(english.get(key));
    const extra = own.filter((p) => !allowed.includes(p));
    const needed = isPlural
      ? placeholders(english.get(key.endsWith("_one") ? key : `${name}_other`)).filter((p) => !COUNT.test(p))
      : allowed;
    const lost = needed.filter((p) => !own.includes(p));
    if (extra.length) problems.push(`${key}: ${extra.join(", ")} is not in the English text`);
    if (lost.length) problems.push(`${key}: ${lost.join(", ")} is missing`);

    // The texts of the website have tags, which its build puts into the page as they are. It looks
    // at them again (website/tools/localize.py), because a translation must never add one.
    const englishTags = tags(
      english.get(isPlural && !key.endsWith("_one") ? `${name}_other` : key),
    );
    const extraTags = surplus(tags(text), englishTags);
    const lostTags = surplus(englishTags, tags(text));
    if (extraTags.length) problems.push(`${key}: ${extraTags.join(", ")} is not in the English text`);
    if (lostTags.length) problems.push(`${key}: ${lostTags.join(", ")} is missing`);
  }

  for (const name of usedPlurals) {
    const missing = forms.filter((form) => !texts.has(`${name}_${form}`));
    if (missing.length) {
      problems.push(`${name}: the plural needs ${missing.map((f) => `_${f}`).join(", ")} as well`);
    }
  }
  return problems;
}

/**
 * The texts of a file by what is translated as one: a key, or a plural with all its forms. A
 * change of `x_one` concerns `x_many` too, which English does not have.
 */
function units(content: Json | undefined, plurals: Set<string>): Map<string, Map<string, unknown>> {
  const result = new Map<string, Map<string, unknown>>();
  for (const [key, text] of flatten(content ?? {})) {
    const unit = unitOf(key, plurals);
    result.set(unit, (result.get(unit) ?? new Map<string, unknown>()).set(key, text));
  }
  return result;
}

function unitOf(key: string, plurals: Set<string>): string {
  const name = key.replace(PLURAL, "");
  return plurals.has(name) ? name : key;
}

const sameTexts = (a?: Map<string, unknown>, b?: Map<string, unknown>) => {
  const list = (texts?: Map<string, unknown>) => JSON.stringify([...(texts ?? [])].sort());
  return list(a) === list(b);
};

/** The plurals of before and after: a text that has become one counts as changed. */
const pluralsOf = (file: string, ...versions: Files[]) =>
  new Set(versions.flatMap((files) => [...pluralKeys(flatten(files[file] ?? {}))]));

export interface Versions {
  before: Files;
  after: Files;
}

/** The keys whose English text has changed while the translation stayed as it was, by file. */
export function staleKeys(english: Versions, language: Versions): { file: string; key: string }[] {
  return namespaces(language.after).flatMap((file) => {
    const plurals = pluralsOf(file, english.before, english.after);
    const [englishBefore, englishAfter, before, after] = [
      english.before,
      english.after,
      language.before,
      language.after,
    ].map((files) => units(files[file], plurals));
    return [...before.keys()]
      .filter(
        (key) =>
          englishBefore.has(key) &&
          englishAfter.has(key) &&
          !sameTexts(englishBefore.get(key), englishAfter.get(key)) &&
          sameTexts(before.get(key), after.get(key)),
      )
      .map((key) => ({ file, key }));
  });
}

/**
 * The language without its stale keys and without those that English does not have. Objects and
 * files that lose their last text go too; `language.json` stays, because it makes the language.
 */
export function prune(
  english: Versions,
  language: Versions,
): { files: Files; removed: { file: string; key: string }[] } {
  const stale = new Set(staleKeys(english, language).map(({ file, key }) => `${file}:${key}`));
  const removed: { file: string; key: string }[] = [];
  const files: Files = {};
  for (const [file, content] of Object.entries(language.after)) {
    if (file === LANGUAGE_FILE) {
      files[file] = content;
      continue;
    }
    const plurals = pluralsOf(file, english.before, english.after);
    const known = units(english.after[file], plurals);
    const keep = (key: string) => {
      const unit = unitOf(key, plurals);
      if (known.has(unit) && !stale.has(`${file}:${unit}`)) return true;
      removed.push({ file, key });
      return false;
    };
    const rest = without(content, keep);
    if (Object.keys(rest).length) files[file] = rest;
  }
  return { files, removed };
}

function without(node: Json, keep: (key: string) => boolean, prefix = ""): Json {
  const entries: [string, unknown][] = [];
  for (const [key, value] of Object.entries(node)) {
    if (isObject(value)) {
      const rest = without(value, keep, `${prefix}${key}.`);
      if (Object.keys(rest).length) entries.push([key, rest]);
    } else if (keep(prefix + key)) {
      entries.push([key, value]);
    }
  }
  return Object.fromEntries(entries);
}

export interface Coverage {
  translated: number;
  total: number;
  /** What is shown in English, with its English texts. */
  missing: { file: string; key: string; english: Record<string, unknown> }[];
}

/** How much of the English texts a language has. A plural counts once, and only if complete. */
export function coverage(code: string, language: Files, english: Files): Coverage {
  const forms = pluralForms(code);
  const missing: Coverage["missing"] = [];
  let total = 0;
  for (const file of namespaces(english)) {
    const plurals = pluralsOf(file, english);
    const texts = flatten(language[file] ?? {});
    for (const [key, originals] of units(english[file], plurals)) {
      total += 1;
      const needed = plurals.has(key) ? forms.map((form) => `${key}_${form}`) : [key];
      if (!needed.every((name) => texts.has(name))) {
        missing.push({ file, key, english: Object.fromEntries(originals) });
      }
    }
  }
  return { translated: total - missing.length, total, missing };
}

/** "99%" until nothing is missing. */
export const percent = ({ translated, total }: Coverage) =>
  `${total ? Math.floor((100 * translated) / total) : 0}%`;

/** `frontend/src/i18n/locales/de/common.json` → `["de", "common.json"]`; null for anything else. */
export function translationFile(path: string): [code: string, file: string] | null {
  const match = /^frontend\/src\/i18n\/locales\/([^/]+)\/(.+)$/s.exec(path);
  return match && match[1] !== "en" ? [match[1], match[2]] : null;
}

/**
 * The files that a pull request with translations from outside may not contain; empty if all is
 * well. `onlyPruned` says of a language that nothing happened to it but `i18n:prune`: whoever
 * changes an English text has to do that, and has not translated anything.
 */
export function foreignFiles(changed: string[], onlyPruned: (code: string) => boolean): string[] {
  const codes = new Set(changed.map((path) => translationFile(path)?.[0]));
  const translates = [...codes].some((code) => code !== undefined && !onlyPruned(code));
  return translates ? changed.filter((path) => !translationFile(path)) : [];
}
