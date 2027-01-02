import { api, ApiError, fileUrl, isAbortError, onSessionEnded, onSignOnRequired } from "./client";

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const refusal = (status: number, code: string, extra = {}) =>
  json(status, { detail: { code, message: "Said the server", ...extra } });
const caught = (promise: Promise<unknown>) =>
  promise.then(
    () => { throw new Error("expected a rejection"); },
    (err: unknown) => err as ApiError,
  );

describe("requests", () => {
  it("sends the CSRF header and same-origin credentials on every method, past the browser's cache", async () => {
    fetchMock.mockImplementation(async () => json(200, { ok: 1 }));
    await api.get("/tags");
    await api.post("/tags", { name: "a" });
    await api.patch("/tags/1", { name: "b" });
    await api.put("/saved-views/1/display", {});
    await api.delete("/tags/1");
    expect(fetchMock.mock.calls.map(([url, init]) => [init?.method, url])).toEqual([
      ["GET", "/api/v1/tags"],
      ["POST", "/api/v1/tags"],
      ["PATCH", "/api/v1/tags/1"],
      ["PUT", "/api/v1/saved-views/1/display"],
      ["DELETE", "/api/v1/tags/1"],
    ]);
    for (const [, init] of fetchMock.mock.calls) {
      expect(init?.headers).toMatchObject({ "X-Requested-With": "SimplePaperless" });
      expect(init?.credentials).toBe("same-origin");
      expect(init?.cache).toBe("no-store");
      expect(init?.redirect).toBe("manual");
    }
    expect(fetchMock.mock.calls[1][1]?.body).toBe('{"name":"a"}');
    expect(fetchMock.mock.calls[1][1]?.headers).toMatchObject({ "Content-Type": "application/json" });
    expect(fetchMock.mock.calls[0][1]?.headers).not.toHaveProperty("Content-Type");
  });

  it("resolves an empty answer to undefined", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await expect(api.delete("/documents/1")).resolves.toBeUndefined();
  });

  it("passes the signal on and rethrows the abort as it is", async () => {
    fetchMock.mockImplementation((_url, init) => {
      init?.signal?.throwIfAborted();
      return Promise.resolve(json(200, {}));
    });
    const controller = new AbortController();
    controller.abort();
    expect(isAbortError(await caught(api.get("/tags", { signal: controller.signal })))).toBe(true);
  });

  it("builds file addresses", () => {
    expect(fileUrl("/documents/4/thumb")).toBe("/api/v1/documents/4/thumb");
  });
});

describe("errors", () => {
  it("carries status, code, message and fields", async () => {
    fetchMock.mockResolvedValue(refusal(400, "validation_error", { fields: { name: ["Taken"] } }));
    const err = await caught(api.post("/tags", {}));
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({
      status: 400,
      code: "validation_error",
      message: "Said the server",
      fields: { name: ["Taken"] },
    });
  });

  it("carries the values for the sentence", async () => {
    const params = { required: "3.5", version: "3.4.2" };
    fetchMock.mockResolvedValue(refusal(502, "paperless_too_old", { params }));
    expect(await caught(api.get("/bootstrap"))).toMatchObject({ params });
  });

  it.each([
    [502, "<html>Bad gateway</html>", "http_error"],
    [500, '{"detail":"plain"}', "http_error"],
    [413, "too large", "file_too_large"],
    [200, "<html>portal</html>", "http_error"],
  ])("survives a %i whose body is %s", async (status, body, code) => {
    fetchMock.mockResolvedValue(new Response(body, { status }));
    expect(await caught(api.get("/tags"))).toMatchObject({ status, code });
  });

  it("names an unreachable server", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    expect(await caught(api.get("/tags"))).toMatchObject({ status: 0, code: "network_error" });
  });
});

describe("session end", () => {
  it.each([
    ["/documents", "not_authenticated", 1],
    ["/bootstrap", "not_authenticated", 0],
    ["/auth/login", "invalid_credentials", 0],
    ["/documents", "permission_denied", 0],
  ])("%s answering %s notifies %i times", async (path, code, times) => {
    const listener = vi.fn();
    const off = onSessionEnded(listener);
    fetchMock.mockImplementation(async () => refusal(401, code));
    await caught(api.get(path));
    expect(listener).toHaveBeenCalledTimes(times);
    off();
    await caught(api.get(path));
    expect(listener).toHaveBeenCalledTimes(times);
  });
});

describe("a sign-on in front", () => {
  const html = (status: number) =>
    new Response("<html>Log in</html>", { status, headers: { "Content-Type": "text/html; charset=utf-8" } });
  // Only a browser can make a real one; see e2e/sign-on.spec.ts.
  const redirect = () =>
    Object.defineProperties(Response.error(), { type: { value: "opaqueredirect" } }) as Response;
  const listener = vi.fn();
  const ended = vi.fn();
  let off: (() => void)[] = [];
  /** The gateway has answered: whatever comes next is news again. */
  const gatewayAnswers = async (answer = json(200, {})) => {
    fetchMock.mockResolvedValueOnce(answer);
    await api.get("/tags").catch(() => {});
  };
  beforeEach(async () => {
    await gatewayAnswers();
    vi.clearAllMocks();
    off = [onSignOnRequired(listener), onSessionEnded(ended)];
  });
  afterEach(() => off.forEach((stop) => stop()));

  it.each([
    ["a redirect", redirect, 0],
    ["a page in place of the answer", () => html(200), 200],
  ])("is recognised by %s", async (_, answer, status) => {
    fetchMock.mockImplementation(async () => answer());
    expect(await caught(api.get("/documents"))).toMatchObject({ status, code: "sign_on_required" });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(ended).not.toHaveBeenCalled();
    await gatewayAnswers();
    off[0]();
    await caught(api.get("/documents"));
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("is reported once, however often something asks", async () => {
    fetchMock.mockImplementation(async () => redirect());
    for (const path of ["/tasks/1", "/bootstrap", "/auth/login", "/tasks/1"]) {
      expect(await caught(api.get(path))).toMatchObject({ code: "sign_on_required" });
    }
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["an answer of the gateway", () => json(200, {}), 2],
    ["an empty one", () => new Response(null, { status: 204 }), 2],
    ["a refusal of the gateway", () => refusal(403, "permission_denied"), 2],
    ["the error page of a proxy", () => html(502), 1],
    ["a 401 that is not the gateway's", () => html(401), 1],
  ])("after %s in between, counts the reports", async (_, between, times) => {
    fetchMock.mockImplementation(async () => redirect());
    await caught(api.get("/documents"));
    await gatewayAnswers(between());
    await caught(api.get("/documents"));
    expect(listener).toHaveBeenCalledTimes(times);
  });

  it.each([
    ["the end of the session", () => refusal(401, "not_authenticated"), "not_authenticated", 1],
    ["the error page of a proxy", () => html(502), "http_error", 0],
    // A proxy may replace the gateway's error bodies, with no sign-on anywhere.
    ["a 401 with a page", () => html(401), "http_error", 0],
    ["a 401 with other JSON", () => json(401, { detail: "Unauthorized" }), "http_error", 0],
    ["an empty 401", () => new Response(null, { status: 401 }), "http_error", 0],
  ])("is not taken for %s", async (_, answer, code, times) => {
    fetchMock.mockImplementation(async () => answer());
    expect(await caught(api.get("/documents"))).toMatchObject({ code });
    expect(listener).not.toHaveBeenCalled();
    expect(ended).toHaveBeenCalledTimes(times);
    // And the real thing is still news afterwards.
    fetchMock.mockImplementation(async () => redirect());
    await caught(api.get("/documents"));
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("upload", () => {
  class FakeXhr {
    static last: FakeXhr;
    upload: { onprogress?: (e: Partial<ProgressEvent>) => void } = {};
    headers: Record<string, string> = {};
    status = 0;
    responseText = "";
    onload?: () => void;
    onerror?: () => void;
    onabort?: () => void;
    onloadend?: () => void;
    open = vi.fn();
    send = vi.fn();
    constructor() {
      FakeXhr.last = this;
    }
    setRequestHeader(name: string, value: string) {
      this.headers[name] = value;
    }
    abort() {
      this.onabort?.();
      this.onloadend?.();
    }
    answer(status: number, body: unknown) {
      this.status = status;
      this.responseText = JSON.stringify(body);
      this.onload?.();
      this.onloadend?.();
    }
  }
  beforeEach(() => vi.stubGlobal("XMLHttpRequest", FakeXhr));

  it("posts the form, reports progress and resolves the answer", async () => {
    const onProgress = vi.fn();
    const form = new FormData();
    const done = api.upload("/documents/upload", form, { onProgress });
    const xhr = FakeXhr.last;
    expect(xhr.open).toHaveBeenCalledWith("POST", "/api/v1/documents/upload");
    expect(xhr.headers["X-Requested-With"]).toBe("SimplePaperless");
    expect(xhr.send).toHaveBeenCalledWith(form);
    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 5, total: 20 });
    xhr.upload.onprogress?.({ lengthComputable: false, loaded: 6, total: 0 });
    expect(onProgress.mock.calls).toEqual([[0.25]]);
    xhr.answer(202, { task_id: "t" });
    await expect(done).resolves.toEqual({ task_id: "t" });
  });

  it("rejects like any other call, session end included", async () => {
    const listener = vi.fn();
    const off = onSessionEnded(listener);
    const done = caught(api.upload("/documents/upload", new FormData()));
    FakeXhr.last.answer(401, { detail: { code: "not_authenticated", message: "x" } });
    expect(await done).toMatchObject({ status: 401, code: "not_authenticated" });
    expect(listener).toHaveBeenCalledTimes(1);
    off();
    const failed = caught(api.upload("/documents/upload", new FormData()));
    FakeXhr.last.onerror?.();
    expect(await failed).toMatchObject({ code: "network_error" });
  });

  it("can be cancelled, also before it starts", async () => {
    const controller = new AbortController();
    const done = caught(api.upload("/x", new FormData(), { signal: controller.signal }));
    controller.abort();
    expect(isAbortError(await done)).toBe(true);
    expect(
      isAbortError(await caught(api.upload("/x", new FormData(), { signal: controller.signal }))),
    ).toBe(true);
  });

  describe("inside the native app", () => {
    const calls = () => fetchMock.mock.calls.map(([path, init]) => `${init?.method} ${String(path)}`);
    const DROPPED = "DELETE /shell/outbox/id-1";
    let staged = 0;
    const form = () => {
      const data = new FormData();
      data.append("title", "Letter");
      data.append("file", new File(["%PDF"], "letter.pdf", { type: "application/pdf" }));
      return data;
    };
    beforeEach(() => {
      window.webkit = { messageHandlers: { simplePaperless: { postMessage: vi.fn() } } };
      FakeXhr.last = undefined as unknown as FakeXhr;
      staged = 0;
      fetchMock.mockImplementation(async (path, init) => {
        init?.signal?.throwIfAborted();
        if (init?.method === "DELETE") return new Response(null, { status: 204 });
        if (path === "/shell/outbox") return json(200, { id: "id-1" });
        staged += (init?.body as ArrayBuffer).byteLength;
        return json(200, { size: staged });
      });
    });
    afterEach(() => {
      delete window.webkit;
    });

    it("hands the form to the app first, and names it in a request without a body", async () => {
      const onProgress = vi.fn();
      const done = api.upload("/documents/upload", form(), { onProgress });
      await vi.waitFor(() => expect(FakeXhr.last).toBeDefined());
      expect(calls()).toEqual(["POST /shell/outbox", "POST /shell/outbox/id-1"]);
      expect(staged).toBeGreaterThan(4);
      const xhr = FakeXhr.last;
      expect(xhr.open).toHaveBeenCalledWith("POST", "/api/v1/documents/upload");
      expect(xhr.headers).toEqual({
        "X-Requested-With": "SimplePaperless",
        Accept: "application/json",
        "Content-Type": expect.stringMatching(/^multipart\/form-data; boundary=\S+$/),
        "X-Shell-Body": "id-1",
      });
      expect(xhr.send).toHaveBeenCalledExactlyOnceWith(null);
      expect(xhr.upload.onprogress).toBeUndefined();
      xhr.answer(202, { task_id: "t" });
      await expect(done).resolves.toEqual({ task_id: "t" });
      expect(calls()).not.toContain(DROPPED);
    });

    it.each([
      ["refuses", () => refusal(413, "file_too_large"), 413, "file_too_large"],
      ["breaks", () => Promise.reject(new TypeError("Load failed")), 0, "network_error"],
      ["lost bytes", () => json(200, { size: 1 }), 0, "network_error"],
    ])("fails with a readable error when the app %s", async (_, answer, status, code) => {
      const takesAll = fetchMock.getMockImplementation()!;
      fetchMock.mockImplementation(async (path, init) =>
        init?.body ? answer() : takesAll(path, init),
      );
      const err = await caught(api.upload("/documents/upload", form()));
      expect(err).toBeInstanceOf(ApiError);
      expect(err).toMatchObject({ status, code });
      expect(FakeXhr.last).toBeUndefined();
      expect(calls().at(-1)).toBe(DROPPED);
    });

    it("ends the session like any other call", async () => {
      const listener = vi.fn();
      const off = onSessionEnded(listener);
      const done = caught(api.upload("/documents/upload", form()));
      await vi.waitFor(() => expect(FakeXhr.last).toBeDefined());
      FakeXhr.last.answer(401, { detail: { code: "not_authenticated", message: "x" } });
      expect(await done).toMatchObject({ status: 401, code: "not_authenticated" });
      expect(listener).toHaveBeenCalledTimes(1);
      off();
    });

    it("can be cancelled while the app takes the form", async () => {
      const controller = new AbortController();
      const takesAll = fetchMock.getMockImplementation()!;
      fetchMock.mockImplementation(async (path, init) => {
        if (init?.body) controller.abort();
        return takesAll(path, init);
      });
      const err = await caught(
        api.upload("/documents/upload", form(), { signal: controller.signal }),
      );
      expect(isAbortError(err)).toBe(true);
      expect(FakeXhr.last).toBeUndefined();
      expect(calls().at(-1)).toBe(DROPPED);
    });

    it("can be cancelled while the request is under way", async () => {
      const controller = new AbortController();
      const done = caught(api.upload("/documents/upload", form(), { signal: controller.signal }));
      await vi.waitFor(() => expect(FakeXhr.last).toBeDefined());
      controller.abort();
      expect(isAbortError(await done)).toBe(true);
      // The app may not have begun with it.
      expect(calls().at(-1)).toBe(DROPPED);
    });
  });
});
