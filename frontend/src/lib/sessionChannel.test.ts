import { openSessionChannel } from "./sessionChannel";

const NAME = "simplepaperless.session";

it("tells the other tabs, and not the one that says it", () => {
  const [here, there] = [vi.fn(), vi.fn()];
  const channel = openSessionChannel(here);
  openSessionChannel(there);
  channel.announce({ type: "signedIn", userId: 3 });
  channel.announce({ type: "signedOut", reason: "expired" });
  channel.announce({ type: "signedOut", reason: "signedOut" });
  expect(there.mock.calls).toEqual([
    [{ type: "signedIn", userId: 3 }],
    [{ type: "signedOut", reason: "expired" }],
    [{ type: "signedOut", reason: "signedOut" }],
  ]);
  expect(here).not.toHaveBeenCalled();
});

it.each([
  null,
  "signedOut",
  {},
  { type: "reload" },
  { type: "signedIn" },
  { type: "signedIn", userId: "3" },
  { type: "signedIn", userId: 1.5 },
])("ignores %j, which is not a message", (data) => {
  const onMessage = vi.fn();
  openSessionChannel(onMessage);
  new BroadcastChannel(NAME).postMessage(data);
  expect(onMessage).not.toHaveBeenCalled();
});

it.each([{}, { reason: "bored" }, { reason: 1 }])("takes a sign-out with %j for a plain one", (rest) => {
  const onMessage = vi.fn();
  openSessionChannel(onMessage);
  new BroadcastChannel(NAME).postMessage({ type: "signedOut", ...rest });
  expect(onMessage).toHaveBeenCalledExactlyOnceWith({ type: "signedOut", reason: "signedOut" });
});

it("passes on what it knows and nothing that came along", () => {
  const onMessage = vi.fn();
  openSessionChannel(onMessage);
  new BroadcastChannel(NAME).postMessage({ type: "signedIn", userId: 3, next: "/x" });
  expect(onMessage).toHaveBeenCalledExactlyOnceWith({ type: "signedIn", userId: 3 });
});

it("neither hears nor says anything once it is closed", () => {
  const [here, there] = [vi.fn(), vi.fn()];
  const channel = openSessionChannel(here);
  const other = openSessionChannel(there);
  channel.close();
  channel.announce({ type: "signedOut", reason: "signedOut" });
  other.announce({ type: "signedOut", reason: "signedOut" });
  expect(there).not.toHaveBeenCalled();
  expect(here).not.toHaveBeenCalled();
});

it("does nothing in a browser without channels", () => {
  vi.stubGlobal("BroadcastChannel", undefined);
  try {
    const channel = openSessionChannel(vi.fn());
    channel.announce({ type: "signedOut", reason: "signedOut" });
    channel.close();
  } finally {
    vi.unstubAllGlobals();
  }
});
