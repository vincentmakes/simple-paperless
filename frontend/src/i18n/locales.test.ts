import fs from "node:fs";
import path from "node:path";
import { SRC } from "@/test/sourceFiles";
import { type Files, languageProblems } from "./tools";

const LOCALES = path.join(SRC, "i18n/locales");
const folder = (name: string) =>
  fs.readdirSync(path.join(LOCALES, name), { withFileTypes: true, encoding: "utf-8" });
const read = (code: string, file: string) =>
  fs.readFileSync(path.join(LOCALES, code, file), "utf-8");

const english = Object.fromEntries(
  folder("en")
    .filter(({ name }) => name !== "language.json")
    .map(({ name }) => [name, JSON.parse(read("en", name))]),
) as Files;

it("has only sound translations", () => {
  const problems = folder(".")
    .filter(({ name }) => name !== "en")
    .flatMap((entry) => {
      if (!entry.isDirectory()) return [`${entry.name}: only folders of languages belong here`];
      const entries = folder(entry.name);
      // A link would take a file from elsewhere into the client.
      const files = entries.filter((e) => e.isFile()).map(({ name }) => name);
      return [
        ...entries.filter((e) => !e.isFile()).map((e) => `${entry.name}/${e.name}: is not a file`),
        ...languageProblems(
          entry.name,
          Object.fromEntries(files.map((file) => [file, read(entry.name, file)])),
          english,
        ),
      ];
    });
  expect(problems).toEqual([]);
});

describe("the rules", () => {
  const texts: Files = {
    "common.json": {
      save: "Save",
      tags: { hello: "Hello {{name}}", more_one: "{{count}} more: {{names}}", more_other: "{{count}} more: {{names}}" },
    },
  };
  /** The problems of a language whose `common.json` has this content. */
  const problems = (code: string, common: unknown, more: Record<string, string> = {}) =>
    languageProblems(
      code,
      {
        "language.json": '{"name": "Somewhat"}',
        "common.json": typeof common === "string" ? common : JSON.stringify(common),
        ...more,
      },
      texts,
    );

  it("accept a language that has everything, some of it, or only its name", () => {
    const all = { save: "S", tags: { hello: "{{name}}, H", more_one: "Eins: {{names}}", more_other: "{{count}}: {{names}}" } };
    expect(problems("de", all)).toEqual([]);
    expect(problems("de", { tags: { hello: "H {{ name }}" } })).toEqual([]);
    expect(languageProblems("de", { "language.json": '{"name": "Deutsch"}' }, texts)).toEqual([]);
  });

  it.each<[string, unknown, string[]]>([
    ["an unknown key", { save: "S", tags: { nope: "N" } }, ["tags.nope: English has no such key"]],
    ["a group in place of a text", { save: { now: "S" } }, ["save.now: English has no such key"]],
    ["a list in place of a text", { save: ["S"] }, ["save: is not a text"]],
    ["an empty text", { save: " " }, ["save: is empty; leave the key out to show the English text"]],
    ["a number", { save: 5 }, ["save: is not a text"]],
    ["null", { save: null }, ["save: is not a text"]],
    [
      "a renamed placeholder",
      { tags: { hello: "H {{nom}}" } },
      ["tags.hello: {{nom}} is not in the English text", "tags.hello: {{name}} is missing"],
    ],
    ["an added placeholder", { save: "S {{name}}" }, ["save: {{name}} is not in the English text"]],
    ["a text put in by i18next", { save: "$t(save)" }, ["save: $t(save) is not in the English text"]],
    ["a dropped placeholder", { tags: { hello: "H" } }, ["tags.hello: {{name}} is missing"]],
    ["a broken placeholder", { tags: { hello: "H {name}" } }, ["tags.hello: {{name}} is missing"]],
    [
      "a renamed placeholder in a plural",
      { tags: { more_one: "{{anzahl}} {{names}}", more_other: "{{names}}" } },
      ["tags.more_one: {{anzahl}} is not in the English text"],
    ],
    [
      "a plural that loses more than the number",
      { tags: { more_one: "Eins", more_other: "{{count}}" } },
      ["tags.more_one: {{names}} is missing", "tags.more_other: {{names}} is missing"],
    ],
    [
      "a plural that English does not have",
      { save_one: "S", save_other: "S" },
      ["save_one: is not a plural in English", "save_other: is not a plural in English"],
    ],
    ["a plural without its forms", { tags: { more: "M" } }, ["tags.more: English has no such key"]],
    ["no object", ["S"], ["is not a JSON object"]],
    ["broken JSON", '{"save": "S",}', ["is not a JSON object"]],
  ])("refuse %s", (_, common, expected) => {
    expect(problems("de", common)).toEqual(expected.map((p) => `de/common.json: ${p}`));
  });

  it.each([
    ["broken bytes", "\uFFFD", "U+FFFD"],
    ["a line break", "\n", "U+000A"],
    ["a control character", "\u0000", "U+0000"],
    ["a control character above ASCII", "\u0085", "U+0085"],
    ["a mark for the direction", "\u200E", "U+200E"],
    ["an Arabic mark for the direction", "\u061C", "U+061C"],
    ["an override of the direction", "\u202E", "U+202E"],
    ["an isolate", "\u2066", "U+2066"],
    ["a byte order mark", "\uFEFF", "U+FEFF"],
    ["a space without a width", "\u200B", "U+200B"],
  ])("refuse %s, and name it", (_, character, name) => {
    const problem = `contains ${name}, which is broken or cannot be seen`;
    expect(problems("de", { save: `Spei${character}chern` })).toEqual([
      `de/common.json: save: ${problem}`,
    ]);
    const file = JSON.stringify({ name: `Deu${character}tsch` });
    expect(problems("de", {}, { "language.json": file })).toEqual([
      `de/language.json: "name" ${problem}`,
    ]);
  });

  it("name each hidden character once", () => {
    expect(problems("de", { save: "\u202ES\u200B\u202E" })).toEqual([
      "de/common.json: save: contains U+202E, U+200B, which is broken or cannot be seen",
    ]);
  });

  it.each([
    ["no-break spaces", "Enregistrer\u00A0? Oui\u202F!"],
    ["joiners", "\u0915\u094D\u200D\u0937 \u200C"],
  ])("accept %s", (_, save) => {
    expect(problems("fr", { save })).toEqual([]);
  });

  it("want every plural form of the language, and no other", () => {
    const [one, many, other] = ["more_one", "more_many", "more_other"].map((k) => ({ [k]: "{{names}}" }));
    expect(problems("fr", { tags: { ...one, ...many, ...other } })).toEqual([]);
    expect(problems("fr", { tags: { ...one, ...other } })).toEqual([
      "fr/common.json: tags.more: the plural needs _many as well",
    ]);
    expect(problems("fr", { tags: { ...one, more_many: "{{count}}", ...other } })).toEqual([
      "fr/common.json: tags.more_many: {{names}} is missing",
    ]);
    expect(problems("de", { tags: { ...one, ...many, ...other } })).toEqual([
      "de/common.json: tags.more_many: this language has no plural form _many",
    ]);
    for (const code of ["ko", "zh-CN"]) {
      expect(problems(code, { tags: other })).toEqual([]);
      expect(problems(code, { tags: { ...one, ...other } })).toEqual([
        `${code}/common.json: tags.more_one: this language has no plural form _one`,
      ]);
    }
  });

  it("compare each form with the English one that is closest, and let the number go in any format", () => {
    const english: Files = {
      "common.json": { x_one: "{{a}}", x_other: "{{count, number}} {{b}}" },
    };
    const check = (x: object) =>
      languageProblems("fr", { "language.json": '{"name": "F"}', "common.json": JSON.stringify(x) }, english);
    expect(check({ x_one: "{{a}}", x_many: "{{b}}", x_other: "{{b}}" })).toEqual([]);
    expect(check({ x_one: "{{b}}", x_many: "{{a}}", x_other: "{{b}}" })).toEqual([
      "fr/common.json: x_one: {{a}} is missing",
      "fr/common.json: x_many: {{b}} is missing",
    ]);
  });

  describe("for a text with tags", () => {
    const english: Files = {
      "website.json": {
        lead: 'A <em>clean</em> client, <em>here</em>. <a href="/docs/">More</a>',
        x_one: "<b>One</b>",
        x_other: "<i>{{count}}</i>",
      },
    };
    const check = (texts: object) =>
      languageProblems(
        "fr",
        { "language.json": '{"name": "F"}', "website.json": JSON.stringify(texts) },
        english,
      );

    it("accept the same tags in another order", () => {
      const lead = '<a href="/docs/">Plus</a> : <em>ici</em>, un client <em>clair</em>, 1 < 2';
      expect(check({ lead })).toEqual([]);
    });

    it.each([
      ["an added tag", '<em>a</em> <em>b</em> <a href="/docs/">c</a><script>d</script>', ["<script>, </script> is not in the English text"]],
      ["a dropped tag", '<em>a</em> b <a href="/docs/">c</a>', ["<em>, </em> is missing"]],
      [
        "another address",
        '<em>a</em> <em>b</em> <a href="https://example.com/">c</a>',
        ['<a href="https://example.com/"> is not in the English text', '<a href="/docs/"> is missing'],
      ],
      [
        "an event handler",
        '<em onclick="x()">a</em> <em>b</em> <a href="/docs/">c</a>',
        ['<em onclick="x()"> is not in the English text', "<em> is missing"],
      ],
    ])("refuse %s", (_, lead, expected) => {
      expect(check({ lead })).toEqual(expected.map((p) => `fr/website.json: lead: ${p}`));
    });

    it("compare a plural with the English form that is closest", () => {
      expect(check({ x_one: "<b>1</b>", x_many: "<i>2</i>", x_other: "<i>3</i>" })).toEqual([]);
      expect(check({ x_one: "<i>1</i>", x_many: "<i>2</i>", x_other: "<i>3</i>" })).toEqual([
        "fr/website.json: x_one: <i>, </i> is not in the English text",
        "fr/website.json: x_one: <b>, </b> is missing",
      ]);
    });
  });

  it("refuse a file that English does not have", () => {
    expect(problems("de", {}, { "README.md": "Hello", "constructor": "{}" })).toEqual([
      "de/README.md: English has no such file",
      "de/constructor: English has no such file",
    ]);
  });

  it.each([
    ["DE", "DE: the folder name has to be written de"],
    ["zh-cn", "zh-cn: the folder name has to be written zh-CN"],
    ["zh_CN", "zh_CN: the folder name is not a language tag (BCP 47), such as de or pt-BR"],
  ])("refuse the folder name %s", (code, problem) => {
    expect(problems(code, {})).toEqual([problem]);
  });

  it.each(["ar", "he", "fa", "ur", "ar-EG"])("refuse %s, and say why", (code) => {
    expect(problems(code, {})).toEqual([expect.stringContaining("from right to left")]);
  });

  it.each(['{"name": " "}', "{}", '{"name": 5}'])("refuse the language file %s", (file) => {
    expect(problems("de", {}, { "language.json": file })).toEqual([
      `de/language.json: "name" has to be the language's name`,
    ]);
  });

  it("refuse a language without a name", () => {
    expect(languageProblems("de", { "common.json": "{}" }, texts)).toEqual([
      "de/language.json: is missing; it holds the language's name",
    ]);
  });
});
