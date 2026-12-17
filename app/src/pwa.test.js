import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ANSWER_QUEUE_SYNC_TAG, RETRY_ANSWER_QUEUE_MESSAGE, initPwa } from './pwa.js';

const serviceWorkerSource = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');

function fakeElement() {
  const listeners = new Map();
  const hidden = { value: false };
  return {
    disabled: false,
    dataset: {},
    classList: {
      toggle: vi.fn((name, value) => {
        if (name === 'hidden') hidden.value = value;
      }),
      add: vi.fn(),
      remove: vi.fn(),
    },
    addEventListener: (type, listener) => listeners.set(type, listener),
    dispatch: (type, event = {}) => listeners.get(type)?.(event),
    get hidden() {
      return hidden.value;
    },
  };
}

function setup({ online = false, registration = undefined } = {}) {
  const windowListeners = new Map();
  const banner = fakeElement();
  const elements = new Map([['offline-banner', banner]]);
  const serviceWorker = {
    register: vi.fn().mockResolvedValue({}),
    ready: Promise.resolve(registration),
  };
  const navigator = {
    onLine: online,
    serviceWorker,
  };
  const window = {
    addEventListener: (type, listener) => windowListeners.set(type, listener),
    dispatch: (type) => windowListeners.get(type)?.(),
  };

  vi.stubGlobal('navigator', navigator);
  vi.stubGlobal('window', window);
  vi.stubGlobal('document', { getElementById: (id) => elements.get(id) });
  initPwa();
  return { banner, navigator, serviceWorker, window };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('PWA answer queue contract (#623)', () => {
  it('keeps the page sync tag and retry message aligned with the service worker', () => {
    expect(serviceWorkerSource).toContain(`const ANSWER_SYNC_TAG = '${ANSWER_QUEUE_SYNC_TAG}'`);
    expect(serviceWorkerSource).toContain(`event.data.type === '${RETRY_ANSWER_QUEUE_MESSAGE}'`);
  });

  it('registers the answer queue tag when Background Sync is available', async () => {
    const registerSync = vi.fn().mockResolvedValue(undefined);
    setup({ online: true, registration: { sync: { register: registerSync } } });

    await vi.waitFor(() => expect(registerSync).toHaveBeenCalledWith(ANSWER_QUEUE_SYNC_TAG));
  });

  it('posts the retry message when Background Sync is unavailable', async () => {
    const postMessage = vi.fn();
    setup({ online: true, registration: { active: { postMessage } } });

    await vi.waitFor(() =>
      expect(postMessage).toHaveBeenCalledWith({ type: RETRY_ANSWER_QUEUE_MESSAGE }),
    );
  });

  it('shows the offline banner offline and hides it on reconnect', () => {
    const state = setup();

    expect(state.banner.classList.toggle).toHaveBeenLastCalledWith('hidden', false);
    state.navigator.onLine = true;
    state.window.dispatch('online');
    expect(state.banner.classList.toggle).toHaveBeenLastCalledWith('hidden', true);

    state.navigator.onLine = false;
    state.window.dispatch('offline');
    expect(state.banner.classList.toggle).toHaveBeenLastCalledWith('hidden', false);
  });
});
