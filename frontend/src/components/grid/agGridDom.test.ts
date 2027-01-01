import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { sourceFiles } from "@/test/sourceFiles";
import * as agGridDom from "./agGridDom";

/**
 * A selector that matches nothing fails without a word, and so does a variable with a fallback. This is
 * the first alarm when the grid is upgraded, and no more: a name that is still there may have come to
 * mean something else. That is for the browser tests to find.
 */

/** What the app bundles, with the grid's style sheets in it as text. */
const gridSource = () => {
  const dist = path.dirname(createRequire(import.meta.url).resolve("ag-grid-community"));
  return fs.readFileSync(path.join(dist, "main.esm.mjs"), "utf-8");
};

/** The classes, private variables and prefixes of AG Grid in a value of `agGridDom.ts`. */
const namesIn = (value: string) => value.match(/(?:--)?\bag-[\w-]+/gi) ?? [];

/** As a whole: `ag-row` is not found in `ag-row-hover`. A prefix, which ends with a dash, goes on by nature. */
const mentions = (source: string, name: string) =>
  new RegExp(`(?<![\\w-])${name}${name.endsWith("-") ? "\\w" : "(?![\\w-])"}`).test(source);

/** In source code: a selector, a bare class, a variable or a prefix, but not the two packages. */
const literalsOfTheGrid = (text: string) => text.match(/\bag-(?!grid-(?:community|react)["'])[\w-]+/gi) ?? [];

describe("the names of the grid's DOM that the app relies on", () => {
  const source = gridSource();

  it("reads the names out of the constants", () => {
    expect(namesIn(agGridDom.ROW_PARTS)).toEqual([
      "ag-grid-pinned-left-cells",
      "ag-grid-scrolling-cells",
      "ag-grid-pinned-right-cells",
    ]);
    expect(namesIn(agGridDom.STUCK_HEIGHT)).toEqual([
      "--ag-internal-header-rows-height",
      "--ag-internal-top-rows-height",
    ]);
    expect(namesIn(agGridDom.OWN_COLUMN_PREFIX)).toEqual(["ag-Grid-"]);
  });

  it("takes whole names only", () => {
    expect(mentions(".ag-row-hover{}", "ag-row")).toBe(false);
    expect(mentions(".ag-row{}", "ag-row")).toBe(true);
    expect(mentions("var(--ag-internal-x-width)", "--ag-internal-x")).toBe(false);
    expect(mentions('"ag-Grid-AutoColumn"', "ag-Grid-")).toBe(true);
  });

  it.each(Object.entries(agGridDom))("%s is in the installed version", (constant, value) => {
    const names = namesIn(value);
    expect(names, `${constant} has no name of the grid in it that this test can find`).not.toEqual([]);
    expect(
      names.filter((name) => !mentions(source, name)),
      `The installed ag-grid-community does not know what ${constant} in agGridDom.ts names. ` +
        "Its comment says what is broken now: find the new name, and check that feature in a browser",
    ).toEqual([]);
  });
});

describe("where these names are", () => {
  it("finds one when there is one", () => {
    for (const code of ['"& .ag-row"', '".ag-cell"', "`div.ag-cell`", 'classList.contains("ag-cell")', '"var(--ag-border-color)"', 'id.startsWith("ag-Grid-")']) {
      expect(literalsOfTheGrid(code), code).toHaveLength(1);
    }
    expect(literalsOfTheGrid('import { AgGridReact } from "ag-grid-react";')).toEqual([]);
    expect(literalsOfTheGrid('"tag-list"')).toEqual([]);
  });

  it("is agGridDom.ts alone", () => {
    const offenders = sourceFiles()
      .filter(([file]) => file !== "components/grid/agGridDom.ts")
      .flatMap(([file, text]) => literalsOfTheGrid(text).map((name) => `${file}: ${name}`));
    expect(offenders).toEqual([]);
  });
});
