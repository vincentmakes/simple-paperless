import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiError } from "@/api/client";
import NotifyProvider from "./NotifyProvider";
import { useNotify, type Notify } from "./useNotify";

let notify: Notify;
function Probe() {
  notify = useNotify();
  return null;
}
beforeEach(() => {
  render(<NotifyProvider><Probe /></NotifyProvider>);
});

it("shows messages one after the other, each kind of failure once", async () => {
  act(() => {
    notify.apiError(new ApiError(404, "not_found", "x"));
    notify.apiError(new ApiError(404, "not_found", "x"));
    notify.success("Saved");
  });
  expect(await screen.findByRole("alert")).toHaveTextContent("no longer exists");
  await userEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(await screen.findByText("Saved")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
});

it("runs the message's action", async () => {
  const onClick = vi.fn();
  act(() => notify.info("Uploaded", { action: { label: "Open", onClick } }));
  await userEvent.click(await screen.findByRole("button", { name: "Open" }));
  expect(onClick).toHaveBeenCalledTimes(1);
});

it("says nothing about aborts and an ended session", () => {
  act(() => {
    notify.apiError(new DOMException("x", "AbortError"));
    notify.apiError(new ApiError(401, "not_authenticated", "x"));
  });
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});
