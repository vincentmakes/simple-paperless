import {
  coverage,
  type Files,
  foreignFiles,
  percent,
  placeholders,
  pluralForms,
  prune,
  staleKeys,
} from "./tools";

const english: Files = {
  "auth.json": { title: "Sign in" },
  "common.json": { save: "Save", tags: { label: "Tags", more_one: "{{count}} more tag", more_other: "{{count}} more tags" } },
};
const french: Files = {
  "language.json": { name: "Français" },
  "auth.json": { title: "Connexion" },
  "common.json": { tags: { more_one: "1", more_many: "2", more_other: "3", label: "Étiquettes" }, save: "Enregistrer" },
};
/** A copy of `files` with other texts in `common.json`. */
const withCommon = (files: Files, common: object): Files => ({
  ...files,
  "common.json": { ...files["common.json"], ...common },
});
const unchanged = { before: french, after: french };

it("reads what i18next fills in", () => {
  expect(placeholders("{{ b }}, {{count,number}}, {{b}} $t(x) {c}")).toEqual([
    "$t(x)",
    "{{b}}",
    "{{count, number}}",
  ]);
  expect(placeholders("none")).toEqual([]);
});

it("knows the plural forms of a language", () => {
  expect(pluralForms("de")).toEqual(["one", "other"]);
  expect(pluralForms("fr")).toEqual(["one", "many", "other"]);
  expect(pluralForms("ko")).toEqual(["other"]);
});

describe("coverage", () => {
  it("counts a plural once", () => {
    expect(coverage("fr", french, english)).toEqual({ translated: 4, total: 4, missing: [] });
  });

  it("names what is missing, with the English texts", () => {
    const partly = { "common.json": { save: "S", tags: { more_one: "1", more_other: "3" } } };
    const result = coverage("fr", partly, english);
    expect(result.missing).toEqual([
      { file: "auth.json", key: "title", english: { title: "Sign in" } },
      { file: "common.json", key: "tags.label", english: { "tags.label": "Tags" } },
      {
        file: "common.json",
        key: "tags.more",
        english: { "tags.more_one": "{{count}} more tag", "tags.more_other": "{{count}} more tags" },
      },
    ]);
    expect(percent(result)).toBe("25%");
  });

  it("does not count the name of the language", () => {
    const named = { ...english, "language.json": { name: "English" } };
    expect(coverage("fr", french, named)).toEqual({ translated: 4, total: 4, missing: [] });
  });

  it("says 100% only when nothing is missing", () => {
    expect(percent({ translated: 999, total: 1000, missing: [] })).toBe("99%");
    expect(percent({ translated: 1000, total: 1000, missing: [] })).toBe("100%");
  });
});

describe("a changed English text", () => {
  const changed = { before: english, after: withCommon(english, { save: "Keep" }) };

  it("makes the translation stale", () => {
    expect(staleKeys(changed, unchanged)).toEqual([{ file: "common.json", key: "save" }]);
  });

  it("does not when the translation changed or went as well, or was not there", () => {
    const { save: _, ...rest } = french["common.json"];
    const without = { ...french, "common.json": rest };
    expect(staleKeys(changed, { before: french, after: withCommon(french, { save: "Garder" }) })).toEqual([]);
    expect(staleKeys(changed, { before: french, after: without })).toEqual([]);
    expect(staleKeys(changed, { before: without, after: french })).toEqual([]);
    expect(staleKeys(changed, { before: french, after: {} })).toEqual([]);
  });

  it("does not concern the name of the language", () => {
    const named = (name: string) => ({ ...english, "language.json": { name } });
    expect(staleKeys({ before: named("English"), after: named("English (UK)") }, unchanged)).toEqual([]);
  });

  it("takes a plural as one, whatever forms the language has", () => {
    const tags = { label: "Tags", more_one: "One more tag", more_other: "{{count}} more tags" };
    const plural = { before: english, after: withCommon(english, { tags }) };
    expect(staleKeys(plural, unchanged)).toEqual([{ file: "common.json", key: "tags.more" }]);
    expect(prune(plural, unchanged).files["common.json"]).toEqual({
      tags: { label: "Étiquettes" },
      save: "Enregistrer",
    });
  });

  it("counts a text that has become a plural", () => {
    const after = { "common.json": { save_one: "Save", save_other: "Save all" } };
    const versions = { before: { "common.json": { save: "Save" } }, after };
    const language = { "common.json": { save: "Enregistrer" } };
    expect(staleKeys(versions, { before: language, after: language })).toHaveLength(1);
  });
});

describe("prune", () => {
  it("leaves everything alone when English has not changed", () => {
    expect(prune({ before: english, after: english }, unchanged)).toEqual({ files: french, removed: [] });
  });

  it("keeps the order of the keys", () => {
    const after = withCommon(english, { save: "Keep" });
    const { files } = prune({ before: english, after }, unchanged);
    expect(Object.keys(files["common.json"].tags as object)).toEqual([
      "more_one",
      "more_many",
      "more_other",
      "label",
    ]);
  });

  it("removes what English no longer has, with what that leaves empty, but not the name", () => {
    const after = { "common.json": { save: "Save" } };
    const { files, removed } = prune({ before: english, after }, unchanged);
    expect(files).toEqual({
      "language.json": { name: "Français" },
      "common.json": { save: "Enregistrer" },
    });
    expect(removed.map(({ file, key }) => `${file}:${key}`)).toEqual([
      "auth.json:title",
      "common.json:tags.more_one",
      "common.json:tags.more_many",
      "common.json:tags.more_other",
      "common.json:tags.label",
    ]);
  });

  it("keeps a translation that was changed as well", () => {
    const versions = { before: english, after: withCommon(english, { save: "Keep" }) };
    const after = withCommon(french, { save: "Garder" });
    expect(prune(versions, { before: french, after })).toEqual({ files: after, removed: [] });
  });
});

describe("a pull request from outside", () => {
  const de = "frontend/src/i18n/locales/de/common.json";
  const fr = "frontend/src/i18n/locales/fr/language.json";
  const en = "frontend/src/i18n/locales/en/common.json";
  const never = () => false;

  it("may change translations, or anything else", () => {
    expect(foreignFiles([de, fr], never)).toEqual([]);
    expect(foreignFiles([en, "README.md"], never)).toEqual([]);
  });

  it("may not mix them", () => {
    expect(foreignFiles([de, en, "README.md"], never)).toEqual([en, "README.md"]);
    expect(foreignFiles([de, "frontend/src/i18n/locales/de.json"], never)).toHaveLength(1);
  });

  it("may prune the translations of an English text that it changes", () => {
    expect(foreignFiles([de, en], () => true)).toEqual([]);
    expect(foreignFiles([de, fr, en], (code) => code === "de")).toEqual([en]);
  });
});
