import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCategoryDemand } from './categoryDemand.js';

// Node test environment: stub just the document surface the module touches.
let listeners;
beforeEach(() => {
  listeners = new Map();
  globalThis.document = {
    hidden: false,
    addEventListener: vi.fn((type, fn) => listeners.set(type, fn)),
    removeEventListener: vi.fn((type) => listeners.delete(type)),
    querySelectorAll: vi.fn(() => []),
  };
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  delete globalThis.document;
});

const t = (key, vars) => `${key}:${vars?.n ?? ''}`;

function picker() {
  const bar = { style: {}, title: '', removeAttribute: vi.fn(), parentElement: null };
  const tag = { hidden: true, dataset: {}, textContent: '', title: '' };
  const label = { querySelector: (sel) => (sel === '.category-demand-bar' ? bar : null) };
  bar.parentElement = { querySelector: (sel) => (sel === '.demand-level' ? tag : null) };
  const input = { value: 'math' };
  return {
    bar,
    tag,
    querySelector: () => label,
    querySelectorAll: (sel) => (sel === 'input[type=checkbox]' ? [input] : [bar]),
  };
}

describe('createCategoryDemand (#625)', () => {
  it('start() polls on the interval and registers the visibility listener', () => {
    const fetchImpl = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ demand: {} }) }));
    const demand = createCategoryDemand({ picker: picker(), backendUrl: 'http://x', t, fetchImpl, refreshMs: 1000 });
    demand.start();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(listeners.has('visibilitychange')).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    demand.stop();
  });

  it('stop() clears the interval and removes the listener', () => {
    const fetchImpl = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ demand: {} }) }));
    const demand = createCategoryDemand({ picker: picker(), backendUrl: 'http://x', t, fetchImpl, refreshMs: 1000 });
    demand.start();
    demand.stop();
    expect(listeners.has('visibilitychange')).toBe(false);
    const calls = fetchImpl.mock.calls.length;
    vi.advanceTimersByTime(5000);
    expect(fetchImpl.mock.calls.length).toBe(calls);
  });

  it('render() uses the single plural-aware title key', () => {
    const p = picker();
    const demand = createCategoryDemand({ picker: p, backendUrl: 'http://x', t, fetchImpl: vi.fn() });
    demand.render({ math: 3 });
    expect(p.bar.title).toBe('demand.workers:3');
    expect(p.tag.dataset.level).toBe('low');
  });

  it('a 404 latches: start() after it does not fetch again', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: false, status: 404 }));
    const demand = createCategoryDemand({ picker: picker(), backendUrl: 'http://x', t, fetchImpl, refreshMs: 1000 });
    demand.start();
    await vi.advanceTimersByTimeAsync(0);
    demand.start();
    await vi.advanceTimersByTimeAsync(5000);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
