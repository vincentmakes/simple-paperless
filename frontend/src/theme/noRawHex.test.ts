import { sourceFiles } from "@/test/sourceFiles";

const HEX = /["'`\s:(]#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/gi;

it("finds a hex colour when there is one", () => {
  expect('color: "#0f766e"'.match(HEX)).toHaveLength(1);
  expect("border: 1px solid #fff".match(HEX)).toHaveLength(1);
});

it("keeps every hex colour inside src/theme", () => {
  const offenders = sourceFiles()
    .filter(([file]) => !file.startsWith("theme/"))
    .flatMap(([file, text]) => (text.match(HEX) ?? []).map((hex) => `${file}: ${hex.trim()}`));
  expect(offenders).toEqual([]);
});
