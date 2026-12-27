import fs from "node:fs";
import path from "node:path";

export const SRC = path.resolve(process.cwd(), "src");

/** Every non-test source file under `src/`, as `[path relative to src, text]`. */
export function sourceFiles(): [string, string][] {
  return fs
    .readdirSync(SRC, { recursive: true, encoding: "utf-8" })
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) && !f.startsWith("test/"))
    .map((f) => [f, fs.readFileSync(path.join(SRC, f), "utf-8")]);
}
