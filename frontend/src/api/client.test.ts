import { api, ApiError, fileUrl, isAbortError, onSessionEnded } from "./client";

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
  it("sends the CSRF header and same-origin credentials on every method", async () => {
    fetchMock.mockImplementation(async () => json(200, { ok: 1 }));
    await api.get("/tags");
    await api.post("/tags", { name: "a" });
    await api.patch("/tags/1", { name: "b" });
    await api.delete("/tags/1");
    expect(fetchMock.mock.calls.map(([url, init]) => [init?.method, url])).toEqual([
      ["GET", "/api/v1/tags"],
      ["POST", "/api/v1/tags"],
      ["PATCH", "/api/v1/tags/1"],
      ["DELETE", "/api/v1/tags/1"],
    ]);
    for (const [, init] of fetchMock.mock.calls) {
      expect(init?.headers).toMatchObject({ "X-Requested-With": "SimplePaperless" });
      expect(init?.credentials).toBe("same-origin");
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
});
