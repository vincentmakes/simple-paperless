import { ThemeProvider } from "@mui/material/styles";
import { render } from "@testing-library/react";
import fs from "node:fs";
import { brand, buildTheme, logo, type ThemeMode } from "@/theme";
import { LOGO, LOGO_SMALL_BELOW } from "./logo";
import LogoMark from "./LogoMark";
import { WORDMARK } from "./wordmark";

function draw(size?: number, mode: ThemeMode = "light") {
  const { container } = render(
    <ThemeProvider theme={buildTheme(mode)}>
      <LogoMark size={size} />
    </ThemeProvider>,
  );
  const part = (d: string) => container.querySelector(`path[d="${d}"]`);
  return { outline: part(LOGO.outline), lines: part(LOGO.lines), leaf: part(LOGO.leaf) };
}

it("draws document, lines and leaf at the size of the header", () => {
  const { outline, lines, leaf } = draw();
  expect(outline).toHaveAttribute("stroke-width", "0");
  expect(lines).toBeInTheDocument();
  expect(leaf).toBeInTheDocument();
});

it("leaves out the lines and thickens the outline where they would run together", () => {
  expect(draw(LOGO_SMALL_BELOW).lines).toBeInTheDocument();
  const { outline, lines, leaf } = draw(LOGO_SMALL_BELOW - 1);
  expect(lines).not.toBeInTheDocument();
  expect(Number(outline?.getAttribute("stroke-width"))).toBeGreaterThan(0);
  expect(leaf).toBeInTheDocument();
});

it.each<ThemeMode>(["light", "dark"])("keeps leaf and document apart in the %s theme", (mode) => {
  const { outline, leaf } = draw(undefined, mode);
  expect(outline).toHaveAttribute("fill", logo.sheet[mode]);
  expect(leaf).toHaveAttribute("fill", brand.primaryLight);
  expect(logo.sheet[mode]).not.toBe(logo.leaf);
});

// After a change to the shapes or the colours: npm run gen:app-icons.
it("has the same shapes and colours in the generated pictures", () => {
  const read = (file: string) => fs.readFileSync(file, "utf-8");
  const leaf = `fill="${logo.leaf}" d="${LOGO.leaf}"`;

  const favicon = read("public/favicon.svg");
  expect(favicon).toContain(leaf);
  expect(favicon).toContain(`d="${LOGO.outline}"`);
  expect(favicon).not.toContain(LOGO.lines);

  for (const [file, mode] of [
    ["../docs/logo.svg", "light"],
    ["../docs/logo-dark.svg", "dark"],
  ] as const) {
    const picture = read(file);
    expect(picture).toContain(leaf);
    expect(picture).toContain(`fill="${logo.sheet[mode]}" d="${LOGO.outline}"`);
    expect(picture).toContain(LOGO.lines);
    expect(picture).toContain(WORDMARK.simple);
    expect(picture).toContain(WORDMARK.paperless);
  }
});
