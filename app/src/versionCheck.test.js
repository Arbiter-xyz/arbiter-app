import { afterEach, describe, expect, it, vi } from "vitest";
import { checkBackendVersion, isCompatible } from "./versionCheck.js";

describe("isCompatible (#628)", () => {
  it("treats patch and minor bumps within the same major as compatible", () => {
    expect(isCompatible("1.0.0", "1.4.2")).toBe(true);
    expect(isCompatible("1.0.0", "1.0.1")).toBe(true);
  });

  it("treats a major bump as a mismatch", () => {
    expect(isCompatible("1.0.0", "2.0.0")).toBe(false);
  });

  it("requires the same minor for 0.x versions", () => {
    expect(isCompatible("0.2.0", "0.2.9")).toBe(true);
    expect(isCompatible("0.2.0", "0.3.0")).toBe(false);
  });

  it("falls back to string equality for non-semver input", () => {
    expect(isCompatible("1.0", "1.0")).toBe(true);
    expect(isCompatible("1.0", "1.1")).toBe(false);
    expect(isCompatible("1.0.0", "v1.0.0")).toBe(false);
  });
});

describe("checkBackendVersion (#628)", () => {
  afterEach(() => vi.unstubAllGlobals());

  function stubHealth(body, { ok = true, status = 200 } = {}) {
    const fetchMock = vi.fn(async () => ({
      ok,
      status,
      json: async () => body,
    }));
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  it("fetches /health from the given backend URL", async () => {
    const fetchMock = stubHealth({ apiVersion: "1.0.0" });
    const onMismatch = vi.fn();
    await checkBackendVersion({
      backendUrl: "https://api.example",
      expected: "1.0.0",
      onMismatch,
    });
    expect(fetchMock).toHaveBeenCalledWith("https://api.example/health");
    expect(onMismatch).not.toHaveBeenCalled();
  });

  it("calls onMismatch on a major version difference", async () => {
    stubHealth({ apiVersion: "2.0.0" });
    const onMismatch = vi.fn();
    await checkBackendVersion({
      backendUrl: "http://b",
      expected: "1.0.0",
      onMismatch,
    });
    expect(onMismatch).toHaveBeenCalledWith({ expected: "1.0.0", reported: "2.0.0" });
  });

  it("does not call onMismatch on a minor bump", async () => {
    stubHealth({ apiVersion: "1.4.2" });
    const onMismatch = vi.fn();
    await checkBackendVersion({
      backendUrl: "http://b",
      expected: "1.0.0",
      onMismatch,
    });
    expect(onMismatch).not.toHaveBeenCalled();
  });

  it("uses `version` when `apiVersion` is absent", async () => {
    stubHealth({ version: "3.0.0" });
    const onMismatch = vi.fn();
    await checkBackendVersion({
      backendUrl: "http://b",
      expected: "1.0.0",
      onMismatch,
    });
    expect(onMismatch).toHaveBeenCalledWith({ expected: "1.0.0", reported: "3.0.0" });
  });

  it("does not call onMismatch when the version field is missing", async () => {
    stubHealth({ status: "ok" });
    const onMismatch = vi.fn();
    await checkBackendVersion({
      backendUrl: "http://b",
      expected: "1.0.0",
      onMismatch,
    });
    expect(onMismatch).not.toHaveBeenCalled();
  });

  it("never throws when the backend is unreachable or returns an error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("network down"); }));
    const onMismatch = vi.fn();
    await expect(
      checkBackendVersion({ backendUrl: "http://b", expected: "1.0.0", onMismatch }),
    ).resolves.toBeUndefined();

    stubHealth({ apiVersion: "9.0.0" }, { ok: false, status: 503 });
    await checkBackendVersion({ backendUrl: "http://b", expected: "1.0.0", onMismatch });
    expect(onMismatch).not.toHaveBeenCalled();
  });
});
