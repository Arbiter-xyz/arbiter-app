import { describe, expect, it } from "vitest";
import { ONBOARDING_EXPERIMENT, assignVariant, bucketFor, hashString } from "./abTest.js";

// In-memory localStorage stand-in so tests don't depend on a browser.
function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  };
}

// Deterministic pseudo-addresses (Stellar-style G... keys).
function sampleAddresses(n) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const out = [];
  for (let i = 0; i < n; i++) {
    let s = "G";
    let x = i * 2654435761 + 1;
    for (let j = 0; j < 55; j++) {
      x = (Math.imul(x, 1103515245) + 12345) >>> 0;
      s += alphabet[x % alphabet.length];
    }
    out.push(s);
  }
  return out;
}

// Mirrors the storage key layout in abTest.js (STORAGE_PREFIX is not exported).
const storageKey = (address) => `arbiter.ab.${ONBOARDING_EXPERIMENT.id}.${address}`;

describe("abTest (#250, #612)", () => {
  it("hashString is deterministic and returns a 32-bit unsigned int", () => {
    expect(hashString("hello")).toBe(hashString("hello"));
    expect(hashString("hello")).not.toBe(hashString("world"));
    const h = hashString("arbiter");
    expect(Number.isInteger(h)).toBe(true);
    expect(h).toBeGreaterThanOrEqual(0);
    expect(h).toBeLessThanOrEqual(0xffffffff);
  });

  it("bucketFor spreads addresses reasonably evenly across variants", () => {
    const names = Object.keys(ONBOARDING_EXPERIMENT.variants);
    const addresses = sampleAddresses(3000);
    const counts = Object.fromEntries(names.map((n) => [n, 0]));
    for (const address of addresses) {
      counts[bucketFor(ONBOARDING_EXPERIMENT.id, names, address)]++;
    }
    const expected = addresses.length / names.length;
    for (const name of names) {
      // Allow a generous +/-10% band; FNV-1a on 3000 samples lands well inside it.
      expect(Math.abs(counts[name] - expected)).toBeLessThanOrEqual(expected * 0.1);
    }
  });

  it("assignVariant is stable across repeated calls for the same address", () => {
    const storage = memoryStorage();
    const address = sampleAddresses(1)[0];
    const first = assignVariant(ONBOARDING_EXPERIMENT, address, storage);
    for (let i = 0; i < 5; i++) {
      expect(assignVariant(ONBOARDING_EXPERIMENT, address, storage)).toBe(first);
    }
    // Also stable with no storage available (pure hash path).
    expect(assignVariant(ONBOARDING_EXPERIMENT, address, null)).toBe(first);
  });

  it("assignVariant honors a previously stored variant", () => {
    const storage = memoryStorage();
    const address = sampleAddresses(1)[0];
    storage.setItem(storageKey(address), "detailed");
    expect(assignVariant(ONBOARDING_EXPERIMENT, address, storage)).toBe("detailed");
  });

  it("assignVariant reassigns a stored variant that is no longer in variants", () => {
    const storage = memoryStorage();
    const address = sampleAddresses(1)[0];
    storage.setItem(storageKey(address), "retired-variant");
    const variant = assignVariant(ONBOARDING_EXPERIMENT, address, storage);
    expect(Object.keys(ONBOARDING_EXPERIMENT.variants)).toContain(variant);
    expect(variant).not.toBe("retired-variant");
    expect(storage.getItem(storageKey(address))).toBe(variant);
  });
});
