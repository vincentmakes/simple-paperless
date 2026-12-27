import { render } from "@testing-library/react";
import { useAppEvent } from "@/hooks/useAppEvent";
import { appEvents } from "./appEvents";

it("delivers to subscribers until they unsubscribe", () => {
  const handler = vi.fn();
  const off = appEvents.on("documentsChanged", handler);
  appEvents.emit("documentsChanged", { ids: [4] });
  appEvents.emit("referenceDataChanged", { kind: "tags" });
  off();
  appEvents.emit("documentsChanged");
  expect(handler.mock.calls).toEqual([[{ ids: [4] }]]);
});

it("calls the latest handler, and none after unmount", () => {
  const [first, second] = [vi.fn(), vi.fn()];
  function Probe({ handler }: { handler: () => void }) {
    useAppEvent("documentsChanged", handler);
    return null;
  }
  const { rerender, unmount } = render(<Probe handler={first} />);
  rerender(<Probe handler={second} />);
  appEvents.emit("documentsChanged");
  unmount();
  appEvents.emit("documentsChanged");
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledTimes(1);
});
