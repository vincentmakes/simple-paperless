import { render, screen } from "@testing-library/react";
import ErrorBoundary from "./ErrorBoundary";

it("replaces a crashed app with a way to reload it", () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const Broken = (): never => {
    throw new Error("boom");
  };
  render(<ErrorBoundary><Broken /></ErrorBoundary>);
  expect(screen.getByRole("alert")).toHaveTextContent("This page stopped working");
  expect(screen.getByRole("button", { name: "Reload" })).toBeInTheDocument();
  log.mockRestore();
});
