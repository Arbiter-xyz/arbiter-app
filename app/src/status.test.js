import { describe, it, expect, vi } from 'vitest';
import { createStatusChecker } from './status.js';

function createMockDoc() {
  const elements = {
    'status-indicator': {
      className: 'status-indicator',
      attrs: {},
      setAttribute(name, value) {
        this.attrs[name] = value;
      },
      getAttribute(name) {
        return this.attrs[name];
      },
    },
    'status-label': { textContent: '' },
    'status-detail': { textContent: '' },
    'status-stats': { hidden: true },
    'stat-resolved': { textContent: '—' },
    'stat-refunded': { textContent: '—' },
    'stat-workers': { textContent: '—' },
    'btn-refresh': { disabled: false },
  };
  return {
    elements,
    getElementById(id) {
      return elements[id] || null;
    },
  };
}

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('status checker', () => {
  it('coalesces five rapid calls into one in-flight request and disables Refresh while checking', async () => {
    const doc = createMockDoc();
    const d = deferred();
    const fetchFn = vi.fn(() => d.promise);

    const { checkStatus } = createStatusChecker({ doc, fetchFn, now: () => 100 });

    const calls = [
      checkStatus(),
      checkStatus(),
      checkStatus(),
      checkStatus(),
      checkStatus(),
    ];

    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(doc.elements['btn-refresh'].disabled).toBe(true);
    expect(doc.elements['status-indicator'].getAttribute('aria-busy')).toBe('true');

    d.resolve({
      ok: true,
      json: async () => ({ totalResolved: 12, totalRefunded: 3, onlineWorkers: 5 }),
    });
    await Promise.all(calls);

    expect(doc.elements['btn-refresh'].disabled).toBe(false);
    expect(doc.elements['status-indicator'].getAttribute('aria-busy')).toBe('false');
    expect(doc.elements['status-label'].textContent).toBe('Operational');
    expect(doc.elements['stat-resolved'].textContent).toBe('12');
  });

  it('drops stale responses so an older slow check never overwrites a newer state', async () => {
    const doc = createMockDoc();
    const slowFirst = deferred();
    const fastSecond = deferred();
    const fetchFn = vi
      .fn()
      .mockReturnValueOnce(slowFirst.promise)
      .mockReturnValueOnce(fastSecond.promise);

    const { checkStatus, invalidate } = createStatusChecker({ doc, fetchFn, now: () => 100 });

    const firstPromise = checkStatus();
    // Simulate a superseded sequence before the first slow request resolves.
    invalidate();
    const secondPromise = checkStatus();

    fastSecond.resolve({
      ok: true,
      json: async () => ({ totalResolved: 42, totalRefunded: 1, onlineWorkers: 9 }),
    });
    await secondPromise;
    expect(doc.elements['status-label'].textContent).toBe('Operational');
    expect(doc.elements['stat-resolved'].textContent).toBe('42');

    // Now the older slow request fails — must not overwrite the newer Operational state.
    slowFirst.reject(new Error('network timeout'));
    await firstPromise;

    expect(doc.elements['status-label'].textContent).toBe('Operational');
    expect(doc.elements['status-stats'].hidden).toBe(false);
    expect(doc.elements['stat-resolved'].textContent).toBe('42');
    expect(doc.elements['btn-refresh'].disabled).toBe(false);
  });
});
