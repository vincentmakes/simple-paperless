import fs from "node:fs";
import path from "node:path";

const FOLDERS = ["src", "e2e", "scripts"];

/** Groups of files whose paths are equal once case and the extension are left out. */
function collisions(files: string[]): string[][] {
  const groups = new Map<string, string[]>();
  for (const file of files) {
    const { dir, name } = path.parse(file);
    const key = path.join(dir, name).toLowerCase();
    groups.set(key, [...(groups.get(key) ?? []), file]);
  }
  return [...groups.values()].filter((group) => group.length > 1);
}

it.each([
  ["a/Foo.tsx", "a/foo.ts"],
  ["a/Foo.ts", "A/foo.ts"],
])("finds that %s and %s collide", (one, other) => {
  expect(collisions([one, "a/bar.ts", other])).toEqual([[one, other]]);
});

it.each([
  ["a/Foo.tsx", "b/foo.ts"],
  ["Foo.tsx", "Foo.test.tsx"],
])("lets %s and %s stand side by side", (one, other) => {
  expect(collisions([one, other])).toEqual([]);
});

// The file system of a Mac or of Windows does not tell upper from lower case: it cannot hold both
// `Foo.ts` and `foo.ts`, and an import of `./Foo` finds `foo.ts` before `Foo.tsx`.
it("has no two files that a Mac or Windows would mix up", () => {
  const files = FOLDERS.flatMap((folder) =>
    fs
      .readdirSync(path.resolve(process.cwd(), folder), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => path.relative(process.cwd(), path.join(entry.parentPath, entry.name))),
  );
  const offenders = collisions(files).map(
    (group) =>
      `${group.join(" and ")} differ only in case or extension: a Mac or Windows checkout cannot hold or resolve both`,
  );
  expect(offenders).toEqual([]);
});
