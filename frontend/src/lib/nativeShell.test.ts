type Shell = typeof import("./nativeShell");

const postMessage = vi.fn();
const fetchMock = vi.fn<typeof fetch>();

/** What is remembered lasts as long as the module, so each test gets a new one. */
async function load({ inApp = true } = {}): Promise<Shell> {
  if (inApp) window.webkit = { messageHandlers: { simplePaperless: { postMessage } } };
  vi.resetModules();
  return import("./nativeShell");
}

beforeEach(() => {
  postMessage.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  delete window.webkit;
  vi.unstubAllGlobals();
});

it("is the native app only where its message handler is", async () => {
  const { isNativeShell } = await load({ inApp: false });
  expect(isNativeShell()).toBe(false);
  window.webkit = { messageHandlers: {} };
  expect(isNativeShell()).toBe(false);
  window.webkit = { messageHandlers: { simplePaperless: { postMessage } } };
  expect(isNativeShell()).toBe(true);
});

describe("capabilities", () => {
  /** Lets an answer that is there arrive. */
  const settle = () => new Promise<void>((resolve) => setTimeout(resolve));

  it("are asked for once and remembered", async () => {
    postMessage.mockResolvedValue({ scan: true });
    const shell = await load();
    const [first, second, late] = [vi.fn(), vi.fn(), vi.fn()];
    const unsubscribe = shell.subscribeToNativeCapabilities(first);
    shell.subscribeToNativeCapabilities(second);
    expect(shell.getNativeCapabilities()).toEqual({ scan: false });
    unsubscribe();
    await settle();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    shell.subscribeToNativeCapabilities(late);
    expect(shell.getNativeCapabilities()).toEqual({ scan: true });
    expect(postMessage).toHaveBeenCalledExactlyOnceWith({ type: "capabilities" });
  });

  it.each([
    ["says no", async () => ({ scan: false })],
    ["answers with nothing", async () => undefined],
    ["answers with a text", async () => "scan"],
    ["answers with something that is not true", async () => ({ scan: "yes" })],
    ["refuses", async () => Promise.reject(new Error("unknown message"))],
    ["does not answer", () => new Promise(() => {})],
    [
      "fails at once",
      () => {
        throw new TypeError("no reply");
      },
    ],
  ])("are none when the app %s", async (_, answer) => {
    postMessage.mockImplementation(answer);
    const shell = await load();
    shell.subscribeToNativeCapabilities(() => {});
    await settle();
    expect(postMessage).toHaveBeenCalledTimes(1);
    expect(shell.getNativeCapabilities()).toEqual({ scan: false });
  });

  it("are none in a browser", async () => {
    const shell = await load({ inApp: false });
    shell.subscribeToNativeCapabilities(() => {});
    await settle();
    expect(shell.getNativeCapabilities()).toEqual({ scan: false });
  });
});

describe("scanning", () => {
  const scan = { id: "a1_B-2", name: "Scan 1.pdf", type: "application/pdf", size: 4 };

  it("fetches the file from the app, under the name it gave", async () => {
    postMessage.mockResolvedValue({ file: scan });
    // The `Response` is Node's, and its blob is none to the `File` of jsdom.
    const response = new Response();
    vi.spyOn(response, "blob").mockResolvedValue(new Blob(["%PDF"]));
    fetchMock.mockResolvedValue(response);
    const file = await (await load()).scanDocument();
    expect(postMessage).toHaveBeenCalledExactlyOnceWith({ type: "scan" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("/shell/inbox/a1_B-2");
    expect(file).toBeInstanceOf(File);
    expect([file?.name, file?.type, file?.size]).toEqual(["Scan 1.pdf", "application/pdf", 4]);
  });

  it("gives nothing when the user cancelled", async () => {
    postMessage.mockResolvedValue({ file: null });
    await expect((await load()).scanDocument()).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["nothing", undefined],
    ["no file", {}],
    ["a file that is a text", { file: "scan.pdf" }],
    ["an id that leads elsewhere", { file: { ...scan, id: "../../api/v1/documents" } }],
    ["an empty id", { file: { ...scan, id: "" } }],
    ["an id that is too long", { file: { ...scan, id: "a".repeat(65) } }],
    ["an id that is a number", { file: { ...scan, id: 7 } }],
    ["no name", { file: { ...scan, name: undefined } }],
    ["an empty name", { file: { ...scan, name: "" } }],
    ["no type", { file: { ...scan, type: null } }],
  ])("refuses an answer with %s", async (_, answer) => {
    postMessage.mockResolvedValue(answer);
    await expect((await load()).scanDocument()).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fails when the app does", async () => {
    postMessage.mockRejectedValue(new Error("no camera"));
    await expect((await load()).scanDocument()).rejects.toThrow("no camera");
  });

  it("fails when the file is not there", async () => {
    postMessage.mockResolvedValue({ file: scan });
    fetchMock.mockResolvedValue(new Response("", { status: 404 }));
    await expect((await load()).scanDocument()).rejects.toThrow("404");
  });

  it("fails in a browser", async () => {
    await expect((await load({ inApp: false })).scanDocument()).rejects.toThrow();
  });

  it("does not fetch a file nobody waits for any more", async () => {
    postMessage.mockResolvedValue({ file: scan });
    const controller = new AbortController();
    const result = (await load()).scanDocument({ signal: controller.signal });
    controller.abort();
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
