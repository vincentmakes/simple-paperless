/**
 * Looks after the translations in src/i18n/locales. The rules are in src/i18n/tools.ts.
 *
 *   npm run i18n:status [-- <code>]     How much is translated; with a code, what is missing.
 *   npm run i18n:prune [-- --base <rev>]
 *       Removes translations that English no longer has, or whose English text has changed since
 *       <rev> (default: where this branch left origin/main) while they did not. Objects and files
 *       left empty go as well; language.json stays.
 *   npm run i18n:check -- --base <rev> [--outside] [--summary <file>]
 *       What CI runs. Fails if a translation stayed although its English text has changed; with
 *       --outside also if translations come together with other files. --summary adds a table of
 *       the shares before and after to a file.
 *
 * Names of files and folders come from pull requests: git gets them as arguments, never through a
 * shell, and gives them separated by NUL.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  codeProblem,
  coverage,
  flatten,
  foreignFiles,
  percent,
  prune,
  staleKeys,
  translationFile,
} from "../src/i18n/tools.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const LOCALES = "frontend/src/i18n/locales";

class Failure extends Error {}

const git = (...args) =>
  execFileSync("git", args, { cwd: root, encoding: "utf-8", maxBuffer: 64 * 1024 * 1024 });
const lines = (output) => output.split("\0").filter(Boolean);

/** `{ de: { "common.json": {…} } }` from pairs of path and text. */
function locales(entries) {
  const result = {};
  for (const [name, text] of entries.sort(([a], [b]) => (a < b ? -1 : 1))) {
    const [code, file, ...deeper] = name.slice(LOCALES.length + 1).split("/");
    // What does not belong here is for locales.test.ts to report.
    if (!file?.endsWith(".json") || deeper.length || codeProblem(code)) continue;
    try {
      (result[code] ??= {})[file] = JSON.parse(text);
    } catch (error) {
      throw new Failure(`${name}: ${error.message}`);
    }
  }
  return result;
}

function current() {
  const files = fs
    .readdirSync(path.join(root, LOCALES), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name));
  return locales(
    files.map((file) => [
      path.relative(root, file).split(path.sep).join("/"),
      fs.readFileSync(file, "utf-8"),
    ]),
  );
}

function at(rev) {
  const names = lines(git("ls-tree", "-r", "-z", "--name-only", rev, "--", LOCALES));
  return locales(names.map((name) => [name, git("show", `${rev}:${name}`)]));
}

const others = (...versions) =>
  [...new Set(versions.flatMap(Object.keys))].filter((code) => code !== "en").sort();

function commit(rev) {
  try {
    return git("rev-parse", "--verify", "--quiet", "--end-of-options", `${rev}^{commit}`).trim();
  } catch {
    throw new Failure(`There is no commit "${rev}" here. Name another one with --base <rev>.`);
  }
}

function branchStart() {
  try {
    return git("merge-base", "HEAD", "origin/main").trim();
  } catch {
    throw new Failure("Cannot tell where this branch left origin/main. Name it with --base <rev>.");
  }
}

function status(code) {
  const now = current();
  if (code) {
    if (!now[code] || code === "en") {
      throw new Failure(`There is no translation "${code}". There are: ${others(now).join(", ") || "none"}`);
    }
    const result = coverage(code, now[code], now.en);
    for (const { file, key, english } of result.missing) {
      console.log(`${code}/${file}: ${key}`);
      for (const [name, text] of Object.entries(english)) {
        // A plural has an English text for each form.
        console.log(`    ${name === key ? "" : `${name.slice(key.length)}: `}${text}`);
      }
    }
    console.log(`${code}: ${result.translated} of ${result.total} translated, ${percent(result)}`);
    return;
  }
  const rows = others(now).map((name) => {
    const result = coverage(name, now[name], now.en);
    return [name, `${result.translated}/${result.total}`, percent(result)];
  });
  if (!rows.length) {
    console.log("There are no languages besides English.");
    return;
  }
  for (const row of [["Language", "Translated", "Share"], ...rows]) {
    console.log(`${row[0].padEnd(12)}${row[1].padStart(10)}${row[2].padStart(8)}`);
  }
}

function pruneAll(base) {
  const before = at(base);
  const now = current();
  let count = 0;
  for (const code of others(now)) {
    const { files, removed } = prune(
      { before: before.en ?? {}, after: now.en },
      { before: before[code] ?? {}, after: now[code] },
    );
    for (const { file, key } of removed) console.log(`${code}/${file}: ${key}`);
    count += removed.length;
    // Files that lose nothing are left alone, however they are formatted.
    for (const file of new Set(removed.map((entry) => entry.file))) {
      const target = path.join(root, LOCALES, code, file);
      if (files[file]) fs.writeFileSync(target, `${JSON.stringify(files[file], null, 2)}\n`);
      else fs.rmSync(target);
    }
  }
  console.log(count ? `Removed: ${count}. These texts are shown in English now.` : "Nothing to remove.");
}

const sorted = (files) =>
  JSON.stringify(
    Object.entries(files)
      .flatMap(([file, content]) => [...flatten(content)].map(([key, text]) => [file, key, text]))
      .sort(([a, b], [c, d]) => (`${a}:${b}` < `${c}:${d}` ? -1 : 1)),
  );

/** Something that is not plain text could be read as a command by the log of GitHub Actions. */
const shown = (name) => (/^[\x21-\x7e][\x20-\x7e]*$/.test(name) ? name : JSON.stringify(name));

function check({ base, outside, summary }) {
  const before = at(base);
  const now = current();
  const codes = others(before, now);
  const english = { before: before.en ?? {}, after: now.en };
  let failed = false;

  if (summary) {
    const share = (version, texts, code) =>
      version[code] ? percent(coverage(code, version[code], texts)) : "–";
    const rows = codes.map(
      (code) => `| ${code} | ${share(before, english.before, code)} | ${share(now, now.en, code)} |`,
    );
    const table = ["| Language | Before | After |", "| --- | --- | --- |", ...rows];
    fs.appendFileSync(summary, `## Translations\n\n${table.join("\n")}\n`);
  }

  const stale = codes.flatMap((code) =>
    staleKeys(english, { before: before[code] ?? {}, after: now[code] ?? {} }).map(
      ({ file, key }) => `${code}/${file}: ${key}`,
    ),
  );
  if (stale.length) {
    failed = true;
    console.error("The English text of these keys has changed, but the translation has not:");
    for (const entry of stale) console.error(`  ${entry}`);
    console.error('Translate them again, or run "npm run i18n:prune" in frontend/, which removes them.');
  }

  if (outside) {
    const changed = lines(git("diff", "--name-only", "--no-renames", "-z", base));
    const onlyPruned = (code) => {
      const files = changed.map(translationFile).filter((entry) => entry?.[0] === code);
      if (!files.every(([, file]) => file in english.before || file in english.after)) return false;
      const old = before[code] ?? {};
      const pruned = prune(english, { before: old, after: old }).files;
      return sorted(pruned) === sorted(now[code] ?? {});
    };
    const foreign = foreignFiles(changed, onlyPruned);
    if (foreign.length) {
      failed = true;
      console.error("A pull request with translations may contain nothing else, but this one changes:");
      for (const name of foreign) console.error(`  ${shown(name)}`);
      console.error("Please open a separate pull request for these files.");
    }
  }

  if (failed) process.exitCode = 1;
  else console.log("The translations fit the English texts.");
}

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      base: { type: "string" },
      outside: { type: "boolean" },
      summary: { type: "string" },
    },
  });
  const [command, code] = positionals;
  if (command === "status") status(code);
  else if (command === "prune") pruneAll(values.base ? commit(values.base) : branchStart());
  else if (command === "check" && values.base) check({ ...values, base: commit(values.base) });
  else throw new Failure("Usage: i18n.mjs status [<code>] | prune [--base <rev>] | check --base <rev> [--outside] [--summary <file>]");
} catch (error) {
  // Anything else is a mistake in here, and its stack helps.
  if (!(error instanceof Failure) && !String(error.code).startsWith("ERR_PARSE_ARGS")) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
