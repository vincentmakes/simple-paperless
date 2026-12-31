import fs from "node:fs";
import path from "node:path";
import { SRC, sourceFiles } from "@/test/sourceFiles";

type Json = { [key: string]: string | Json };

const dir = path.join(SRC, "i18n/locales/en");
const flatten = (node: Json, prefix = ""): string[] =>
  Object.entries(node).flatMap(([key, value]) =>
    typeof value === "string" ? [prefix + key] : flatten(value, `${prefix}${key}.`),
  );
const keys = new Set(
  fs
    .readdirSync(dir)
    // The name of the language, not a namespace.
    .filter((file) => file !== "language.json")
    .flatMap((file) =>
      flatten(JSON.parse(fs.readFileSync(path.join(dir, file), "utf-8")) as Json).map(
        (key) => `${path.basename(file, ".json")}:${key}`,
      ),
    ),
);

/** `namespace:key` for each static `t("…")` / `i18nKey="…"`, with the namespaces it may mean. */
function usedKeys(text: string): string[][] {
  const declared = [...text.matchAll(/useTranslation\(\s*\[?\s*["'](\w+)["']/g)].map((m) => m[1]);
  const plain = /useTranslation\(\s*\)/.test(text) || declared.length === 0;
  const namespaces = [...declared, ...(plain ? ["common"] : [])];
  const used = [...text.matchAll(/(?:\bt\(\s*|i18nKey=\{?)["']([^"']+)["']/g)].map((m) => m[1]);
  return used.map((key) => (key.includes(":") ? [key] : namespaces.map((ns) => `${ns}:${key}`)));
}

const exists = (key: string) =>
  keys.has(key) || (keys.has(`${key}_one`) && keys.has(`${key}_other`));

it("reads keys with their namespace", () => {
  expect(usedKeys('useTranslation("auth"); t("title"); t( "common:x" )')).toEqual([
    ["auth:title"],
    ["common:x"],
  ]);
});

it("has an English text for every key the code uses", () => {
  const missing = sourceFiles().flatMap(([file, text]) =>
    usedKeys(text)
      .filter((candidates) => !candidates.some(exists))
      .map((candidates) => `${file}: ${candidates.join(" | ")}`),
  );
  expect(missing).toEqual([]);
});

it("has no text that nothing uses", () => {
  const code = sourceFiles().map(([, text]) => text).join("\n");
  const unused = [...keys].filter((key) => {
    const name = key.slice(key.indexOf(":") + 1).replace(/_(one|other)$/, "");
    // Looked up by the code of the error; see lib/apiErrorMessage.ts.
    if (key.startsWith("common:errors.")) return false;
    return !new RegExp(`[":]${name.replaceAll(".", "\\.")}"`).test(code);
  });
  expect(unused).toEqual([]);
});

it("has both plural forms", () => {
  const lonely = [...keys].filter(
    (k) => (k.endsWith("_one") && !keys.has(k.replace(/_one$/, "_other"))) ||
      (k.endsWith("_other") && !keys.has(k.replace(/_other$/, "_one"))),
  );
  expect(lonely).toEqual([]);
});
