import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { ApiError } from "@/api/client";
import ConfirmDialog from "@/components/ConfirmDialog";
import { messagesAbove } from "./messagesAbove";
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

it("lets other messages pass one that stays, and shows that one again", async () => {
  act(() => {
    notify.info("New version", { action: { label: "Reload", onClick: vi.fn() }, persistent: true });
    notify.success("Saved");
  });
  expect(await screen.findByText("Saved")).toBeInTheDocument();
  expect(screen.queryByText("New version")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(await screen.findByText("New version")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
});

it("takes everything away but what stays", async () => {
  act(() => {
    notify.info("New version", { persistent: true });
    notify.success("Saved");
    notify.success("Deleted");
  });
  expect(await screen.findByText("Saved")).toBeInTheDocument();
  act(() => notify.clear());
  expect(await screen.findByText("New version")).toBeInTheDocument();
  expect(screen.queryByText("Saved")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
});

it("shows a message that comes while another one is closing", async () => {
  act(() => notify.info("New version", { action: { label: "Reload", onClick: vi.fn() }, persistent: true }));
  const close = await screen.findByRole("button", { name: "Close" });
  act(() => {
    close.click();
    notify.success("Saved");
  });
  expect(await screen.findByText("Saved")).toBeInTheDocument();
  expect(screen.queryByText("New version")).not.toBeInTheDocument();
});

describe("above a bar at the lower edge", () => {
  const bottom = async () => getComputedStyle((await screen.findByRole("alert")).parentElement!).bottom;
  const at = (top: number) => vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, top));
  function Bar() {
    return <div ref={messagesAbove} />;
  }

  it("makes room while the bar is there, and only then", async () => {
    vi.stubGlobal("innerHeight", 800);
    at(712);
    act(() => notify.success("Saved"));
    const usual = await bottom();
    const { unmount } = render(<Bar />);
    expect(await bottom()).toBe("96px");
    unmount();
    expect(await bottom()).toBe(usual);
    expect(usual).not.toBe("96px");
  });

  it("leaves a message in a dialog where it is", async () => {
    vi.stubGlobal("innerHeight", 800);
    at(712);
    render(
      <NotifyProvider>
        <Probe />
        <Bar />
        <ConfirmDialog open title="Delete?" body="" onConfirm={vi.fn()} onClose={vi.fn()} />
      </NotifyProvider>,
    );
    await screen.findByRole("alertdialog");
    act(() => notify.error("Not allowed"));
    expect(await bottom()).not.toBe("96px");
  });
});

describe("with an open dialog", () => {
  function WithDialog() {
    const [open, setOpen] = useState(true);
    return (
      <NotifyProvider>
        <Probe />
        <ConfirmDialog open={open} title="Delete?" body="" onConfirm={vi.fn()} onClose={() => setOpen(false)} />
      </NotifyProvider>
    );
  }

  it("announces in the dialog, where the keyboard and screen readers are", async () => {
    render(<WithDialog />);
    const dialog = await screen.findByRole("alertdialog");
    act(() => notify.error("Not allowed"));
    // `findByRole` leaves out what is hidden from screen readers.
    const alert = await screen.findByRole("alert");
    expect(dialog).toContainElement(alert);
    const close = screen.getByRole("button", { name: "Close" });
    act(() => close.focus());
    expect(close).toHaveFocus();
  });

  it("keeps the message when the dialog closes", async () => {
    render(<WithDialog />);
    await screen.findByRole("alertdialog");
    act(() => notify.error("Not allowed"));
    await screen.findByRole("alert");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(screen.getByRole("alert")).toHaveTextContent("Not allowed");
  });
});

it("replaces a message by the next one with its key, and takes it away on request", async () => {
  const action = (onClick: () => void) => ({ key: "edit", action: { label: "Undo", onClick } });
  const [first, second] = [vi.fn(), vi.fn()];
  act(() => notify.success("Title changed", action(first)));
  await screen.findByText("Title changed");
  // The same words, but another change to undo.
  act(() => notify.success("Title changed", action(second)));
  await userEvent.click(await screen.findByRole("button", { name: "Undo" }));
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledTimes(1);

  act(() => {
    notify.success("Date changed", action(first));
    notify.info("Something else");
  });
  act(() => notify.dismiss("edit"));
  expect(await screen.findByText("Something else")).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByText("Date changed")).not.toBeInTheDocument());
});
