import { screen } from "@testing-library/react";
import { setViewportWidth } from "@/test/matchMedia";
import { renderWithProviders } from "@/test/render";
import ConfirmDialog from "./ConfirmDialog";
import ErrorState from "./ErrorState";
import PageHeader from "./PageHeader";
import ResponsiveDialog from "./ResponsiveDialog";

describe("ConfirmDialog", () => {
  const setup = (props = {}) => {
    const [onConfirm, onClose] = [vi.fn(), vi.fn()];
    const ui = (
      <ConfirmDialog open title="Delete tag?" body="It goes away." onConfirm={onConfirm} onClose={onClose} {...props} />
    );
    return { onConfirm, onClose, ...renderWithProviders(ui) };
  };

  it("names itself and confirms or cancels", async () => {
    const { user, onConfirm, onClose } = setup({ confirmLabel: "Do it" });
    const dialog = screen.getByRole("alertdialog", { name: "Delete tag?" });
    expect(dialog).toHaveAccessibleDescription("It goes away.");
    await user.click(screen.getByRole("button", { name: "Do it" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("starts on Cancel when destructive", () => {
    setup({ destructive: true });
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "Delete" })).toBeEnabled();
  });

  it("can leave the focus off its buttons, and name the way out", async () => {
    const { user, onConfirm, onClose } = setup({ focusButton: false, cancelLabel: "Not now" });
    await user.keyboard("{Enter} ");
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Not now" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("cannot be left or repeated while busy", async () => {
    const { user, onClose } = setup({ busy: true, confirmLabel: "Go" });
    expect(screen.getByRole("button", { name: /Go/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("ResponsiveDialog", () => {
  const setup = (width: number) => {
    setViewportWidth(width);
    const [onSubmit, onClose] = [vi.fn(), vi.fn()];
    const view = renderWithProviders(
      <ResponsiveDialog
        open
        title="Edit"
        onClose={onClose}
        onSubmit={onSubmit}
        actions={<button type="submit">Save</button>}
      >
        {({ autoFocus }) => <input aria-label="Name" autoFocus={autoFocus} />}
      </ResponsiveDialog>,
    );
    return { onSubmit, onClose, ...view };
  };

  it("focuses the first field on a desktop and submits on Enter", async () => {
    const { user, onSubmit, onClose } = setup(1280);
    expect(screen.getByLabelText("Name")).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(onSubmit).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("covers a phone without opening its keyboard", () => {
    setup(390);
    expect(screen.getByLabelText("Name")).not.toHaveFocus();
    expect(document.querySelector(".MuiDialog-paperFullScreen")).toBeInTheDocument();
  });
});

it("ErrorState says what failed and retries", async () => {
  const onRetry = vi.fn();
  const { user } = renderWithProviders(<ErrorState message="No luck" onRetry={onRetry} />);
  expect(screen.getByRole("alert")).toHaveTextContent("No luck");
  await user.click(screen.getByRole("button", { name: "Try again" }));
  expect(onRetry).toHaveBeenCalledTimes(1);
});

it("PageHeader keeps its heading for assistive technology on phones", () => {
  setViewportWidth(390);
  renderWithProviders(<PageHeader title="Documents" />);
  expect(screen.getByRole("heading", { name: "Documents" })).toHaveStyle({ position: "absolute" });
});
