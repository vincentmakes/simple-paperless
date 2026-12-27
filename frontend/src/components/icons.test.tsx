import fs from "node:fs";
import { render } from "@testing-library/react";
import { ICON_PATHS } from "./icons.generated";
import MaterialSymbol from "./MaterialSymbol";

it("is generated from the current list of names (npm run gen:icons)", () => {
  const names = JSON.parse(fs.readFileSync("scripts/icon-names.json", "utf-8")) as string[];
  expect(Object.keys(ICON_PATHS)).toEqual([...new Set(names)].sort());
});

it("draws the icon for sighted users only", () => {
  const { container } = render(<MaterialSymbol icon="check" size={18} />);
  const svg = container.querySelector("svg");
  expect(svg).toHaveAttribute("aria-hidden", "true");
  expect(svg).toHaveAttribute("width", "18");
  expect(svg?.querySelector("path")).toHaveAttribute("d", ICON_PATHS.check);
});
