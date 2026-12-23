// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const CRISP_SRC = 'https://client.crisp.chat/l.js';

// support.js reads VITE_CRISP_WEBSITE_ID at module load, so every test stubs
// the env and re-imports the module.
async function loadSupport(websiteId) {
  vi.stubEnv('VITE_CRISP_WEBSITE_ID', websiteId);
  vi.resetModules();
  return import('./support.js');
}

const crispScripts = () => document.querySelectorAll(`script[src="${CRISP_SRC}"]`);

beforeEach(() => {
  delete window.$crisp;
  delete window.CRISP_WEBSITE_ID;
});

afterEach(() => {
  vi.unstubAllEnvs();
  crispScripts().forEach((s) => s.remove());
  delete window.$crisp;
  delete window.CRISP_WEBSITE_ID;
});

describe('initSupportChat', () => {
  it('does nothing when VITE_CRISP_WEBSITE_ID is unset', async () => {
    const { initSupportChat } = await loadSupport('');
    initSupportChat('/ask');
    expect(crispScripts()).toHaveLength(0);
    expect(window.$crisp).toBeUndefined();
  });

  it('appends one async Crisp script when configured', async () => {
    const { initSupportChat } = await loadSupport('site-123');
    initSupportChat('/ask');
    const scripts = crispScripts();
    expect(scripts).toHaveLength(1);
    expect(scripts[0].async).toBe(true);
    expect(window.CRISP_WEBSITE_ID).toBe('site-123');
    expect(window.$crisp).toEqual([
      ['set', 'session:segments', [['/ask']]],
    ]);
  });

  it('is a no-op on a second call', async () => {
    const { initSupportChat } = await loadSupport('site-123');
    initSupportChat('/ask');
    const queueAfterFirst = [...window.$crisp];
    initSupportChat('/ask');
    expect(crispScripts()).toHaveLength(1);
    expect(window.$crisp).toEqual(queueAfterFirst);
  });
});

describe('setSupportWallet', () => {
  it('pushes nothing for an empty address', async () => {
    const { initSupportChat, setSupportWallet } = await loadSupport('site-123');
    initSupportChat('/ask');
    const queueBefore = [...window.$crisp];
    setSupportWallet(undefined);
    expect(window.$crisp).toEqual(queueBefore);
  });

  it('pushes the public address as session data', async () => {
    const { initSupportChat, setSupportWallet } = await loadSupport('site-123');
    initSupportChat('/ask');
    const address = 'GABCDEFGHIJKLMNOPQRSTUVWXYZ234567ABCDEFGHIJKLMNOPQRSTUV';
    setSupportWallet(address);
    expect(window.$crisp.at(-1)).toEqual([
      'set',
      'session:data',
      [[['wallet_address', address]]],
    ]);
  });
});
