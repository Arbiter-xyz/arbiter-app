import { afterEach, describe, expect, it, vi } from "vitest";
import { ADMIN_TOKEN_KEY, createAdminClient } from "./adminApi.js";

function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const BACKEND = "http://backend.test";

function setup(opts = {}) {
  const session = memoryStorage();
  session.setItem(ADMIN_TOKEN_KEY, "secret-token");
  vi.stubGlobal("sessionStorage", session);
  vi.stubGlobal("localStorage", memoryStorage());
  const fetchMock = vi.fn(async () => jsonResponse(200, { ok: true }));
  vi.stubGlobal("fetch", fetchMock);
  const onUnauthorized = vi.fn();
  const client = createAdminClient({ backendUrl: BACKEND, onUnauthorized, ...opts });
  return { client, fetchMock, onUnauthorized, session };
}

afterEach(() => vi.unstubAllGlobals());

describe("createAdminClient (#632)", () => {
  it("sends the session token as a Bearer header and returns parsed JSON", async () => {
    const { client, fetchMock } = setup();

    await expect(client.fetchAdmin("/admin/workers")).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${BACKEND}/admin/workers`);
    expect(init.headers.Authorization).toBe("Bearer secret-token");
  });

  it("passes fetch options through and merges caller headers", async () => {
    const { client, fetchMock } = setup();

    await client.fetchAdmin("/admin/x", {
      method: "POST",
      body: "{}",
      headers: { "Content-Type": "application/json" },
    });
    const [, init] = fetchMock.mock.calls[0];
    expect(init.method).toBe("POST");
    expect(init.body).toBe("{}");
    expect(init.headers).toEqual({
      Authorization: "Bearer secret-token",
      "Content-Type": "application/json",
    });
  });

  it("on 401 clears the token, calls onUnauthorized once, and throws", async () => {
    const { client, fetchMock, onUnauthorized, session } = setup();
    fetchMock.mockResolvedValueOnce(jsonResponse(401, { error: "nope" }));

    await expect(client.fetchAdmin("/admin/workers")).rejects.toThrow("unauthorized");
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(session.getItem(ADMIN_TOKEN_KEY)).toBeNull();
  });

  it("surfaces the backend's JSON error message for other failures", async () => {
    const { client, fetchMock, onUnauthorized } = setup();
    fetchMock.mockResolvedValueOnce(jsonResponse(500, { error: "db is down" }));

    await expect(client.fetchAdmin("/admin/workers")).rejects.toThrow("db is down");
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it("falls back to the status when the error body is not JSON", async () => {
    const { client, fetchMock } = setup();
    fetchMock.mockResolvedValueOnce(new Response("<html>oops</html>", { status: 502 }));

    await expect(client.fetchAdmin("/admin/workers")).rejects.toThrow("backend returned 502");
  });

  it("get/set/clear token round-trips through the configured key", () => {
    const { client, session } = setup({ tokenKey: "custom-key" });

    expect(client.getToken()).toBeNull();
    expect(client.setToken("abc")).toBe(true);
    expect(session.getItem("custom-key")).toBe("abc");
    expect(client.getToken()).toBe("abc");
    client.clearToken();
    expect(client.getToken()).toBeNull();
  });
});
