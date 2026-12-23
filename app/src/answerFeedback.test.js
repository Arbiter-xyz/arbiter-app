// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderAnswerFeedback } from './answerFeedback.js';

const BACKEND = 'https://api.example.test';
const ADDRESS = 'GADDRESS123';
const TOKEN = 'tok en/1';

function makeCtx(overrides = {}) {
  return {
    backendUrl: BACKEND,
    address: ADDRESS,
    ensureSession: vi.fn().mockResolvedValue(TOKEN),
    log: vi.fn(),
    ...overrides,
  };
}

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

function mount(q, ctx) {
  const el = renderAnswerFeedback(q, ctx);
  document.body.appendChild(el);
  return {
    el,
    up: el.querySelector('[data-rating="up"]'),
    down: el.querySelector('[data-rating="down"]'),
    status: el.querySelector('.answer-feedback-status'),
  };
}

// Let the async submit() chain (ensureSession -> fetch -> json) settle.
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('renderAnswerFeedback', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('renders the existing rating as pressed', () => {
    const { up, down } = mount({ questionId: 'q1', feedback: 'up' }, makeCtx());
    expect(up.getAttribute('aria-pressed')).toBe('true');
    expect(down.getAttribute('aria-pressed')).toBe('false');
  });

  it('POSTs the rating to the URL-encoded question path with the session token', async () => {
    fetch.mockResolvedValue(jsonResponse(200, {}));
    const ctx = makeCtx();
    const { down } = mount({ questionId: 'q/1 2', feedback: 'up' }, ctx);

    down.click();
    await flush();

    expect(ctx.ensureSession).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0];
    // NOTE: the token currently travels in the query string (see session-token
    // issue). Update this assertion when that changes.
    expect(url).toBe(
      `${BACKEND}/payers/${ADDRESS}/questions/q%2F1%202/feedback?token=${encodeURIComponent(TOKEN)}`,
    );
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(init.body)).toEqual({ rating: 'down' });
  });

  it('keeps the new rating pressed and shows a thank-you on 200', async () => {
    fetch.mockResolvedValue(jsonResponse(200, {}));
    const ctx = makeCtx();
    const { up, down, status } = mount({ questionId: 'q1', feedback: 'up' }, ctx);

    down.click();
    await flush();

    expect(down.getAttribute('aria-pressed')).toBe('true');
    expect(up.getAttribute('aria-pressed')).toBe('false');
    expect(status.textContent).toBe('Thanks for the feedback.');
    expect(ctx.log).toHaveBeenCalledWith('Feedback "down" recorded for q1.');
  });

  it('rolls back to the previous rating and reports "not available" on 501', async () => {
    fetch.mockResolvedValue(jsonResponse(501, {}));
    const ctx = makeCtx();
    const { up, down, status } = mount({ questionId: 'q1', feedback: 'up' }, ctx);

    down.click();
    await flush();

    expect(up.getAttribute('aria-pressed')).toBe('true');
    expect(down.getAttribute('aria-pressed')).toBe('false');
    expect(status.textContent).toBe('Could not send feedback.');
    expect(ctx.log).toHaveBeenCalledWith(
      'Could not send feedback for q1: feedback endpoint is not available on this backend yet',
    );
  });

  it('rolls back to no rating on 404 when nothing was rated before', async () => {
    fetch.mockResolvedValue(jsonResponse(404, {}));
    const { up, down, status } = mount({ questionId: 'q1' }, makeCtx());

    up.click();
    await flush();

    expect(up.getAttribute('aria-pressed')).toBe('false');
    expect(down.getAttribute('aria-pressed')).toBe('false');
    expect(status.textContent).toBe('Could not send feedback.');
  });

  it('logs the backend error message on a non-OK response with an error body', async () => {
    fetch.mockResolvedValue(jsonResponse(500, { error: 'boom' }));
    const ctx = makeCtx();
    const { up, down, status } = mount({ questionId: 'q1', feedback: 'down' }, ctx);

    up.click();
    await flush();

    expect(down.getAttribute('aria-pressed')).toBe('true');
    expect(up.getAttribute('aria-pressed')).toBe('false');
    expect(status.textContent).toBe('Could not send feedback.');
    expect(ctx.log).toHaveBeenCalledWith('Could not send feedback for q1: boom');
  });

  it('disables both buttons while the request is in flight and re-enables them after', async () => {
    let resolveFetch;
    fetch.mockReturnValue(new Promise((resolve) => (resolveFetch = resolve)));
    const { up, down } = mount({ questionId: 'q1' }, makeCtx());

    up.click();
    expect(up.disabled).toBe(true);
    expect(down.disabled).toBe(true);

    resolveFetch(jsonResponse(200, {}));
    await flush();

    expect(up.disabled).toBe(false);
    expect(down.disabled).toBe(false);
  });

  it('rolls back without calling fetch when ensureSession rejects', async () => {
    const ctx = makeCtx({
      ensureSession: vi.fn().mockRejectedValue(new Error('wallet locked')),
    });
    const { up, down, status } = mount({ questionId: 'q1', feedback: 'up' }, ctx);

    down.click();
    await flush();

    expect(fetch).not.toHaveBeenCalled();
    expect(up.getAttribute('aria-pressed')).toBe('true');
    expect(down.getAttribute('aria-pressed')).toBe('false');
    expect(status.textContent).toBe('Could not send feedback.');
    expect(ctx.log).toHaveBeenCalledWith('Could not send feedback for q1: wallet locked');
    expect(down.disabled).toBe(false);
  });
});
