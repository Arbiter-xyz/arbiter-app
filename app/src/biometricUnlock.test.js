import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  authorizeSecretReveal,
  enrollBiometricUnlock,
  isBiometricUnlockSupported,
} from './biometricUnlock.js';

const CREDENTIAL_KEY = 'arbiter:local-wallet-biometric-credential';

// Node test environment: stub only the window/navigator/localStorage surface
// biometricUnlock.js reads. No real WebAuthn calls are made.
let store;
let credentials;

function stubWebAuthn({ supported = true } = {}) {
  vi.stubGlobal('window', supported ? { PublicKeyCredential: function PublicKeyCredential() {} } : {});
  vi.stubGlobal('navigator', { credentials });
}

beforeEach(() => {
  store = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
  });
  credentials = {
    create: vi.fn(),
    get: vi.fn(),
  };
  stubWebAuthn();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('biometricUnlock (#618)', () => {
  it('is unsupported without WebAuthn, and the reveal gate falls back to password (true)', async () => {
    stubWebAuthn({ supported: false });

    expect(isBiometricUnlockSupported()).toBe(false);
    await expect(authorizeSecretReveal()).resolves.toBe(true);
    expect(credentials.get).not.toHaveBeenCalled();
  });

  it('enrolled user whose assertion succeeds is allowed to reveal (true)', async () => {
    store.set(CREDENTIAL_KEY, 'AAAA');
    credentials.get.mockResolvedValue({ id: 'cred' });

    await expect(authorizeSecretReveal()).resolves.toBe(true);
    expect(credentials.get).toHaveBeenCalledTimes(1);
  });

  it('enrolled user who cancels the assertion is denied (fails closed: false)', async () => {
    store.set(CREDENTIAL_KEY, 'AAAA');
    credentials.get.mockRejectedValue(new DOMException('cancelled', 'NotAllowedError'));

    await expect(authorizeSecretReveal()).resolves.toBe(false);
  });

  it('enrolls once: stores base64 rawId on success and returns false on a second call', async () => {
    const rawId = new Uint8Array([1, 2, 3, 4]).buffer;
    credentials.create.mockResolvedValue({ rawId });

    await expect(enrollBiometricUnlock()).resolves.toBe(true);
    expect(store.get(CREDENTIAL_KEY)).toBe(Buffer.from(rawId).toString('base64'));

    await expect(enrollBiometricUnlock()).resolves.toBe(false);
    expect(credentials.create).toHaveBeenCalledTimes(1);
  });

  it('returns false and stores nothing when enrollment ceremony is rejected', async () => {
    credentials.create.mockRejectedValue(new DOMException('cancelled', 'NotAllowedError'));

    await expect(enrollBiometricUnlock()).resolves.toBe(false);
    expect(store.has(CREDENTIAL_KEY)).toBe(false);
  });

  it('requests user verification as required on the assertion', async () => {
    store.set(CREDENTIAL_KEY, 'AAAA');
    credentials.get.mockResolvedValue({ id: 'cred' });

    await authorizeSecretReveal();

    expect(credentials.get).toHaveBeenCalledWith(
      expect.objectContaining({
        publicKey: expect.objectContaining({ userVerification: 'required' }),
      }),
    );
  });
});
