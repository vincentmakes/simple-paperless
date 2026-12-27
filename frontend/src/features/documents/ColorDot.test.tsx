import { render } from "@testing-library/react";
import ColorDot from "./ColorDot";

const colorOf = (color: string) => {
  const { container } = render(<ColorDot color={color} />);
  return getComputedStyle(container.firstElementChild!).backgroundColor;
};

it("shows a hex colour, and the neutral one for anything else", () => {
  expect(colorOf("#1f3a5f")).toBe("rgb(31, 58, 95)");
  expect(colorOf("red")).toBe(colorOf(""));
  expect(colorOf("red")).not.toBe(colorOf("#ff0000"));
});
