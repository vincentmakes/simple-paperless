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

describe("staging a body", () => {
  const MIB = 1024 * 1024;
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  /** The app's side: what it has of each body. `refuse` may answer in its place. */
  let stored: Map<string, number[]>;
  let refuse: (method: string, path: string) => Response | Promise<Response> | undefined;

  beforeEach(() => {
    stored = new Map();
    refuse = () => undefined;
    fetchMock.mockImplementation(async (input, init) => {
      const path = String(input);
      const method = init?.method ?? "GET";
      init?.signal?.throwIfAborted();
      const refusal = await refuse(method, path);
      if (refusal) return refusal;
      if (path === "/shell/outbox") {
        stored.set("a1_B-2", []);
        return json({ id: "a1_B-2" });
      }
      const pieces = stored.get(path.slice("/shell/outbox/".length));
      if (method === "DELETE") {
        stored.clear();
        return new Response(null, { status: 204 });
      }
      if (!pieces) return json({ detail: { code: "not_found", message: "x" } }, 404);
      pieces.push((init?.body as ArrayBuffer).byteLength);
      return json({ size: pieces.reduce((sum, size) => sum + size, 0) });
    });
  });
  const calls = () => fetchMock.mock.calls.map(([path, init]) => `${init?.method} ${String(path)}`);

  it("sends it in pieces of plain bytes and gives the id", async () => {
    const shell = await load();
    await expect(shell.stageBody(new Blob([new Uint8Array(9 * MIB)]))).resolves.toBe("a1_B-2");
    expect(stored.get("a1_B-2")).toEqual([4 * MIB, 4 * MIB, MIB]);
    expect(calls()).toEqual(["POST /shell/outbox", ...Array(3).fill("POST /shell/outbox/a1_B-2")]);
    for (const [, init] of fetchMock.mock.calls) {
      expect(init?.headers).toMatchObject({ "X-Requested-With": "SimplePaperless" });
    }
  });

  it("keeps the bytes in their order", async () => {
    const sent: number[] = [];
    const answer = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((input, init) => {
      // The first bytes of each piece.
      if (init?.body) sent.push(...new Uint8Array(init.body as ArrayBuffer).slice(0, 2));
      return answer(input, init);
    });
    const bytes = new Uint8Array(4 * MIB + 2).fill(9);
    bytes.set([1, 2]);
    bytes.set([3, 4], 4 * MIB);
    await (await load()).stageBody(new Blob([bytes]));
    expect(sent).toEqual([1, 2, 3, 4]);
  });

  it.each([
    ["lost a piece", { size: 0 }],
    ["has a piece twice", { size: 8 }],
    ["does not say what it has", {}],
    ["answers with nothing", null],
  ])("fails and drops the body when the app %s", async (_, answer) => {
    refuse = (method, path) =>
      method === "POST" && path !== "/shell/outbox" ? json(answer) : undefined;
    await expect((await load()).stageBody(new Blob(["%PDF"]))).rejects.toThrow();
    expect(calls().at(-1)).toBe("DELETE /shell/outbox/a1_B-2");
  });

  it("says what the app answered when it refuses", async () => {
    const body = { detail: { code: "file_too_large", message: "x" } };
    refuse = (_, path) => (path === "/shell/outbox" ? undefined : json(body, 413));
    const shell = await load();
    const error = await shell.stageBody(new Blob(["%PDF"])).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(shell.StagingRefusedError);
    expect(error).toMatchObject({ status: 413, body: JSON.stringify(body) });
  });

  it.each([
    ["leads elsewhere", "../../api/v1/documents"],
    ["is empty", ""],
    ["is too long", "a".repeat(65)],
    ["is a number", 7],
    ["is missing", undefined],
  ])("uses no id that %s", async (_, id) => {
    refuse = () => json({ id });
    await expect((await load()).stageBody(new Blob(["%PDF"]))).rejects.toThrow();
    expect(calls()).toEqual(["POST /shell/outbox"]);
  });

  it("stops when it is aborted, and drops the body", async () => {
    const controller = new AbortController();
    const { signal } = controller;
    refuse = (method, path) => {
      if (method === "POST" && path !== "/shell/outbox") controller.abort();
      return undefined;
    };
    await expect(
      (await load()).stageBody(new Blob([new Uint8Array(9 * MIB)]), { signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(calls()).toEqual([
      "POST /shell/outbox",
      "POST /shell/outbox/a1_B-2",
      "DELETE /shell/outbox/a1_B-2",
    ]);
    fetchMock.mockClear();
    await expect((await load()).stageBody(new Blob(["x"]), { signal })).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // Otherwise the place would be taken until the body expires, and the app has only a few.
  it("drops a body that was aborted before its id arrived", async () => {
    const controller = new AbortController();
    const { signal } = controller;
    refuse = () => {
      controller.abort();
      return undefined;
    };
    await expect((await load()).stageBody(new Blob(["x"]), { signal })).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(calls()).toEqual(["POST /shell/outbox", "DELETE /shell/outbox/a1_B-2"]);
  });

  it("reports the first failure when dropping fails too", async () => {
    refuse = (_, path) => {
      if (path === "/shell/outbox") return undefined;
      throw new TypeError("Load failed");
    };
    await expect((await load()).stageBody(new Blob(["x"]))).rejects.toThrow("Load failed");
  });
});
