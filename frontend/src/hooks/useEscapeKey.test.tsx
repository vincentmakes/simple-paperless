import { fireEvent, screen } from "@testing-library/react";
import ConfirmDialog from "@/components/ConfirmDialog";
import { renderWithProviders } from "@/test/render";
import { useEscapeKey } from "./useEscapeKey";

const onEscape = vi.fn();
beforeEach(() => onEscape.mockClear());

function Surface({ active = true, dialog = false, busy = false }) {
  useEscapeKey(active, onEscape);
  return (
    <>
      <button>plain</button>
      <input aria-label="field" />
      <div role="menu">
        <button>entry</button>
      </div>
      <ConfirmDialog open={dialog} busy={busy} title="Delete?" body="" onConfirm={() => {}} onClose={() => {}} />
    </>
  );
}
const escape = (element: Element) => fireEvent.keyDown(element, { key: "Escape" });

it("closes once, and tells others that the key is used up", () => {
  renderWithProviders(<Surface />);
  // `fireEvent` answers false when the default was prevented.
  expect(escape(screen.getByText("plain"))).toBe(false);
  expect(onEscape).toHaveBeenCalledTimes(1);
});

it.each(["field", "entry"])("leaves an Escape in a %s alone", (where) => {
  renderWithProviders(<Surface />);
  escape(where === "field" ? screen.getByLabelText(where) : screen.getByText(where));
  expect(onEscape).not.toHaveBeenCalled();
});

it.each([false, true])("leaves an Escape in a dialog alone (busy: %s)", async (busy) => {
  renderWithProviders(<Surface dialog busy={busy} />);
  escape(await screen.findByRole("alertdialog", { name: "Delete?" }));
  expect(onEscape).not.toHaveBeenCalled();
});

it("does nothing while it is not active", () => {
  renderWithProviders(<Surface active={false} />);
  escape(screen.getByText("plain"));
  expect(onEscape).not.toHaveBeenCalled();
});
