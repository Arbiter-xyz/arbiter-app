import { afterEach, describe, expect, it, vi } from "vitest";
import { clearDraft, loadDraft, pruneDrafts, saveDraft } from "./answerDraft.js";

function memoryStorage() {
  const m = new Map();
  return {
    get length() {
      return m.size;
    },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    _m: m,
  };
}

function throwingStorage() {
  const boom = () => {
    throw new DOMException("The operation is insecure.", "SecurityError");
  };
  return { length: 0, key: boom, getItem: boom, setItem: boom, removeItem: boom };
}

const DAY = 24 * 60 * 60 * 1000;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("answer drafts (#487, #627)", () => {
  it("round-trips text and clears on empty text or clearDraft", () => {
    const ls = memoryStorage();
    vi.stubGlobal("localStorage", ls);

    saveDraft("q1", "my answer");
    expect(loadDraft("q1")).toBe("my answer");
    expect(JSON.parse(ls._m.get("arbiter.draft.q1")).text).toBe("my answer");

    saveDraft("q1", "");
    expect(loadDraft("q1")).toBeNull();

    saveDraft("q2", "x");
    clearDraft("q2");
    expect(loadDraft("q2")).toBeNull();
  });

  it("reads legacy plain-string drafts", () => {
    const ls = memoryStorage();
    vi.stubGlobal("localStorage", ls);
    ls.setItem("arbiter.draft.old", "legacy text");

    expect(loadDraft("old")).toBe("legacy text");
    expect(loadDraft("missing")).toBeNull();
  });

  it("prunes drafts older than maxAgeMs and keeps fresh ones", () => {
    const ls = memoryStorage();
    vi.stubGlobal("localStorage", ls);
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-17T12:00:00Z"));

    saveDraft("stale", "old");
    vi.setSystemTime(Date.now() + DAY + 1000);
    saveDraft("fresh", "new");

    pruneDrafts();

    expect(loadDraft("stale")).toBeNull();
    expect(loadDraft("fresh")).toBe("new");
  });

  it("prunes legacy drafts (no timestamp) and unreadable entries", () => {
    const ls = memoryStorage();
    vi.stubGlobal("localStorage", ls);
    ls.setItem("arbiter.draft.legacy", "plain");
    ls.setItem("arbiter.draft.corrupt", "{not json");
    ls.setItem("unrelated.key", "keep me");
    saveDraft("ok", "keep");

    pruneDrafts();

    expect(ls._m.has("arbiter.draft.legacy")).toBe(false);
    expect(ls._m.has("arbiter.draft.corrupt")).toBe(false);
    expect(loadDraft("ok")).toBe("keep");
    expect(ls.getItem("unrelated.key")).toBe("keep me");
  });

  it("keeps only the newest maxCount drafts", () => {
    const ls = memoryStorage();
    vi.stubGlobal("localStorage", ls);
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-17T12:00:00Z"));

    for (let i = 0; i < 5; i++) {
      vi.setSystemTime(Date.now() + 1000);
      saveDraft(`q${i}`, `a${i}`);
    }

    pruneDrafts({ maxCount: 3 });

    expect(loadDraft("q0")).toBeNull();
    expect(loadDraft("q1")).toBeNull();
    expect(loadDraft("q2")).toBe("a2");
    expect(loadDraft("q3")).toBe("a3");
    expect(loadDraft("q4")).toBe("a4");
  });

  it("never throws when storage is blocked", () => {
    vi.stubGlobal("localStorage", throwingStorage());

    expect(loadDraft("q")).toBeNull();
    expect(() => saveDraft("q", "text")).not.toThrow();
    expect(() => clearDraft("q")).not.toThrow();
    expect(() => pruneDrafts()).not.toThrow();
  });
});
