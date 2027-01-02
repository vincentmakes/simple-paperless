import { screen } from "@testing-library/react";
import { renderWithProviders } from "@/test/render";
import { NO_DETAILS } from "./uploadFiles";
import UploadList from "./UploadList";

const show = (progress: number | null) =>
  renderWithProviders(
    <UploadList
      items={[
        {
          id: 1,
          file: new File(["x"], "a.pdf"),
          details: NO_DETAILS,
          state: { status: "uploading", progress },
        },
      ]}
      onOpen={vi.fn()}
      onRetry={vi.fn()}
      onCancel={vi.fn()}
    />,
  );

it("says how much of a file is sent", () => {
  show(0.42);
  expect(screen.getByRole("progressbar", { name: "a.pdf" })).toHaveAttribute("aria-valuenow", "42");
  expect(screen.getByRole("listitem")).toHaveTextContent("Uploading, 42%");
});

it("names no share when it is not known", () => {
  show(null);
  expect(screen.getByRole("progressbar", { name: "a.pdf" })).not.toHaveAttribute("aria-valuenow");
  expect(screen.getByRole("listitem")).toHaveTextContent("Uploading…");
  expect(screen.getByRole("listitem")).not.toHaveTextContent("%");
});
