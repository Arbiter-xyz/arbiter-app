import { beforeEach, describe, expect, it, vi } from 'vitest';
import { openSecureLocalWallet } from './localWallet.js';
import { wireConnectButtons } from './wallet.js';

vi.mock('./localWallet.js', () => ({
  openSecureLocalWallet: vi.fn(),
}));

vi.mock('@creit.tech/stellar-wallets-kit', () => ({
  StellarWalletsKit: { init: vi.fn() },
  Networks: { TESTNET: 'testnet' },
}));
vi.mock('@creit.tech/stellar-wallets-kit/modules/freighter', () => ({ FreighterModule: class {} }));
vi.mock('@creit.tech/stellar-wallets-kit/modules/lobstr', () => ({ LobstrModule: class {} }));
vi.mock('@creit.tech/stellar-wallets-kit/modules/xbull', () => ({ xBullModule: class {} }));
vi.mock('@creit.tech/stellar-wallets-kit/modules/hana', () => ({ HanaModule: class {} }));
vi.mock('@creit.tech/stellar-wallets-kit/modules/albedo', () => ({ AlbedoModule: class {} }));
vi.mock('@creit.tech/stellar-wallets-kit/modules/hotwallet', () => ({ HotWalletModule: class {} }));
vi.mock('@creit.tech/stellar-wallets-kit/modules/ledger', () => ({ LedgerModule: class {} }));

function fakeButton() {
  const listeners = new Map();
  return {
    disabled: false,
    addEventListener(type, listener) {
      listeners.set(type, listener);
    },
    click() {
      return listeners.get('click')();
    },
  };
}

function setup({ quickStart = true, kit = {} } = {}) {
  const connectButton = fakeButton();
  const quickStartButton = quickStart ? fakeButton() : undefined;
  const onActivated = vi.fn();
  const onError = vi.fn();
  wireConnectButtons({ kit, connectButton, quickStartButton, onActivated, onError });
  return { connectButton, quickStartButton, onActivated, onError };
}

describe('wireConnectButtons (#616)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('disables both buttons while authModal is pending', async () => {
    let resolveModal;
    const kit = {
      authModal: vi.fn(() => new Promise((resolve) => { resolveModal = resolve; })),
    };
    const state = setup({ kit });
    const activation = state.connectButton.click();

    expect(state.connectButton.disabled).toBe(true);
    expect(state.quickStartButton.disabled).toBe(true);
    resolveModal({ address: 'G-ADDRESS' });
    await activation;
  });

  it('re-enables both buttons after successful activation', async () => {
    const state = setup({ kit: { authModal: vi.fn().mockResolvedValue({ address: 'G-ADDRESS' }) } });

    await state.connectButton.click();

    expect(state.connectButton.disabled).toBe(false);
    expect(state.quickStartButton.disabled).toBe(false);
  });

  it('re-enables both buttons after authModal rejects', async () => {
    const state = setup({ kit: { authModal: vi.fn().mockRejectedValue(new Error('closed')) } });

    await state.connectButton.click();

    expect(state.connectButton.disabled).toBe(false);
    expect(state.quickStartButton.disabled).toBe(false);
  });

  it('reports a closed auth modal through onError', async () => {
    const state = setup({ kit: { authModal: vi.fn().mockRejectedValue(new Error('closed')) } });

    await state.connectButton.click();

    expect(state.onError).toHaveBeenCalledWith('Wallet connect failed: closed');
  });

  it('activates extension wallets with quickStart false', async () => {
    const kit = { authModal: vi.fn().mockResolvedValue({ address: 'G-EXTENSION' }) };
    const state = setup({ kit });

    await state.connectButton.click();

    expect(state.onActivated).toHaveBeenCalledWith(kit, 'G-EXTENSION', { quickStart: false });
  });

  it('activates a quick-start wallet with quickStart true', async () => {
    const wallet = { getAddress: vi.fn().mockResolvedValue({ address: 'G-LOCAL' }) };
    vi.mocked(openSecureLocalWallet).mockResolvedValue(wallet);
    const state = setup();

    await state.quickStartButton.click();

    expect(state.onActivated).toHaveBeenCalledWith(wallet, 'G-LOCAL', { quickStart: true });
  });

  it('re-enables buttons and reports errors thrown by onActivated', async () => {
    const onActivated = vi.fn().mockRejectedValue(new Error('activation failed'));
    const connectButton = fakeButton();
    const quickStartButton = fakeButton();
    const onError = vi.fn();
    wireConnectButtons({
      kit: { authModal: vi.fn().mockResolvedValue({ address: 'G-ADDRESS' }) },
      connectButton,
      quickStartButton,
      onActivated,
      onError,
    });

    await connectButton.click();

    expect(connectButton.disabled).toBe(false);
    expect(quickStartButton.disabled).toBe(false);
    expect(onError).toHaveBeenCalledWith('Wallet connect failed: activation failed');
  });

  it('works when no quick-start button is provided', async () => {
    const state = setup({
      quickStart: false,
      kit: { authModal: vi.fn().mockResolvedValue({ address: 'G-ADDRESS' }) },
    });

    await expect(state.connectButton.click()).resolves.toBeUndefined();
    expect(state.connectButton.disabled).toBe(false);
  });
});
