import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createWorkerSession } from './session.js';

vi.mock('@creit.tech/stellar-wallets-kit', () => ({ Networks: { TESTNET: 'test' } }));

const response = (body) => ({ ok: true, json: async () => body });
const session = () => response({ token: 'fresh', expiresAt: Date.now() + 120_000 });
let state;
let getSession;

beforeEach(() => {
  vi.stubGlobal('window', { dispatchEvent: vi.fn() });
  vi.stubGlobal('fetch', vi.fn());
  state = {
    address: 'worker',
    activeWallet: { signTransaction: vi.fn().mockResolvedValue({ signedTxXdr: 'signed' }) },
    sessionToken: 'old',
    sessionExpiresAt: Date.now() + 1000,
  };
  getSession = createWorkerSession(state, vi.fn());
});
afterEach(() => vi.unstubAllGlobals());

it('shares a single refresh and reuses the new token', async () => {
  fetch.mockResolvedValueOnce(response({ xdr: 'challenge' })).mockResolvedValueOnce(session());
  expect(await Promise.all([getSession(), getSession()])).toEqual(['fresh', 'fresh']);
  expect(window.dispatchEvent).toHaveBeenCalledTimes(1);
  expect(window.dispatchEvent.mock.calls[0][0].detail).toEqual({ address: 'worker', token: 'fresh' });
  expect(await getSession()).toBe('fresh');
  expect(state.activeWallet.signTransaction).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('releases the pending request after rejection so the worker can retry', async () => {
  fetch.mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(response({ xdr: 'challenge' })).mockResolvedValueOnce(session());
  await expect(getSession()).rejects.toThrow('offline');
  expect(await getSession()).toBe('fresh');
});

it('does not publish or cache a late response from another wallet', async () => {
  let finish;
  const late = new Promise(resolve => { finish = resolve; });
  fetch.mockResolvedValueOnce(response({ xdr: 'first' })).mockReturnValueOnce(late)
    .mockResolvedValueOnce(response({ xdr: 'second' })).mockResolvedValueOnce(session());
  const first = getSession();
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  state.address = 'another';
  expect(await getSession()).toBe('fresh');
  finish(response({ token: 'stale', expiresAt: Date.now() + 120_000 }));
  await expect(first).rejects.toThrow('Wallet changed');
  expect(state.sessionToken).toBe('fresh');
  expect(window.dispatchEvent).toHaveBeenCalledTimes(1);
});

it('does not prompt the previous wallet if it changes before the challenge arrives', async () => {
  fetch.mockResolvedValueOnce(response({ xdr: 'challenge' }));
  const previous = state.activeWallet;
  const request = getSession();
  state.activeWallet = { signTransaction: vi.fn() };
  await expect(request).rejects.toThrow('Wallet changed');
  expect(previous.signTransaction).not.toHaveBeenCalled();
  expect(state.activeWallet.signTransaction).not.toHaveBeenCalled();
  expect(fetch).toHaveBeenCalledTimes(1);
});
