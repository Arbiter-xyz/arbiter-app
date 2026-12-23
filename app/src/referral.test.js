import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// referral.js runs captureReferralCode() and initReferralPanel() at import time.
// Stub the DOM/location globals before importing so the module doesn't throw
// in the node test environment.
vi.stubGlobal('location', { search: '' });
vi.stubGlobal('document', {
  getElementById: vi.fn(() => null),
});

const { copyReferralLink, initReferralPanel } = await import('./referral.js');

describe('copyReferralLink', () => {
  let input;
  let stats;

  beforeEach(() => {
    input = {
      value: 'https://example.com/?ref=ABC123',
      select: vi.fn(),
    };
    stats = {
      textContent: '',
    };
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('writes to the clipboard on the success path', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });

    await copyReferralLink(input, stats);

    expect(writeText).toHaveBeenCalledWith(input.value);
    expect(input.select).not.toHaveBeenCalled();
    expect(stats.textContent).toContain('copied');
  });

  it('falls back to select() when the Clipboard API rejects (#319)', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'));
    vi.stubGlobal('navigator', { clipboard: { writeText } });

    await copyReferralLink(input, stats);

    expect(writeText).toHaveBeenCalledWith(input.value);
    expect(input.select).toHaveBeenCalledTimes(1);
    expect(stats.textContent).toContain('Copy failed');
  });

  it('falls back to select() when navigator.clipboard is undefined (insecure context)', async () => {
    vi.stubGlobal('navigator', {});

    await copyReferralLink(input, stats);

    expect(input.select).toHaveBeenCalledTimes(1);
    expect(stats.textContent).toContain('Copy failed');
  });
});

describe('referral panel stale stats race (#736)', () => {
  function makeElement() {
    return {
      textContent: '',
      value: '',
      hidden: false,
      disabled: false,
      select: vi.fn(),
      addEventListener: vi.fn(),
    };
  }

  function makeDeferred() {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  function jsonResponse(body) {
    return { ok: true, status: 200, json: async () => body };
  }

  let elements;
  let linkInput;
  let statsEl;
  let copyButton;
  let refreshButton;
  let deferred;
  let fetchMock;

  beforeEach(() => {
    elements = {};
    linkInput = makeElement();
    linkInput.value = 'https://example.com/?ref=ABC123';
    statsEl = makeElement();
    copyButton = makeElement();
    refreshButton = makeElement();

    elements['referral-link-input'] = linkInput;
    elements['referral-stats'] = statsEl;
    elements['copy-referral-link'] = copyButton;
    elements['refresh-referral-stats'] = refreshButton;

    vi.stubGlobal('location', { search: '' });
    vi.stubGlobal('document', {
      getElementById: vi.fn((id) => elements[id] ?? null),
    });

    deferred = makeDeferred();
    fetchMock = vi.fn((url) => {
      if (String(url).includes('/referrals')) {
        return deferred.promise;
      }
      return Promise.resolve(jsonResponse({}));
    });
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function clickHandlerFor(el) {
    const call = el.addEventListener.mock.calls.find(([type]) => type === 'click');
    return call && call[1];
  }

  it('keeps the copy confirmation when a pending refresh resolves afterwards', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });

    initReferralPanel();

    // Start a refresh that stays pending (seq 1).
    const refreshHandler = clickHandlerFor(refreshButton);
    expect(refreshHandler).toBeTypeOf('function');
    refreshHandler();

    // Worker clicks "Get referral link" while the refresh is in flight.
    const copyHandler = clickHandlerFor(copyButton);
    expect(copyHandler).toBeTypeOf('function');
    await copyHandler();

    expect(statsEl.textContent).toBe('Link copied to clipboard.');

    // Now the stale refresh resolves with counts.
    deferred.resolve(jsonResponse({ total_referrals: 7, completed_referrals: 3 }));
    await deferred.promise;
    await Promise.resolve();
    await Promise.resolve();

    expect(statsEl.textContent).toBe('Link copied to clipboard.');
  });

  it('keeps the copy-failed fallback message when a pending refresh resolves afterwards', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'));
    vi.stubGlobal('navigator', { clipboard: { writeText } });

    initReferralPanel();

    const refreshHandler = clickHandlerFor(refreshButton);
    expect(refreshHandler).toBeTypeOf('function');
    refreshHandler();

    const copyHandler = clickHandlerFor(copyButton);
    expect(copyHandler).toBeTypeOf('function');
    await copyHandler();

    expect(statsEl.textContent).toContain('Copy failed');
    expect(linkInput.select).toHaveBeenCalledTimes(1);

    deferred.resolve(jsonResponse({ total_referrals: 7, completed_referrals: 3 }));
    await deferred.promise;
    await Promise.resolve();
    await Promise.resolve();

    expect(statsEl.textContent).toContain('Copy failed');
  });

  it('still applies a refresh that resolves before the copy click', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });

    initReferralPanel();

    const refreshHandler = clickHandlerFor(refreshButton);
    expect(refreshHandler).toBeTypeOf('function');
    refreshHandler();

    deferred.resolve(jsonResponse({ total_referrals: 7, completed_referrals: 3 }));
    await deferred.promise;
    await Promise.resolve();
    await Promise.resolve();

    expect(statsEl.textContent).toContain('7');

    const copyHandler = clickHandlerFor(copyButton);
    expect(copyHandler).toBeTypeOf('function');
    await copyHandler();

    expect(statsEl.textContent).toBe('Link copied to clipboard.');
  });
});