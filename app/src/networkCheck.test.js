import { describe, expect, it } from 'vitest';
import { Networks } from '@stellar/stellar-sdk';
import { getLocale, setLocale } from './i18n.js';
import { networkMismatchMessage, walletNetworkPassphrase } from './networkCheck.js';

describe('wallet network check (#679, #738)', () => {
  it('flags a Mainnet wallet when Testnet is expected', () => {
    expect(networkMismatchMessage(Networks.PUBLIC, Networks.TESTNET)).toBe(
      'Your wallet is on Public Network — switch it to Testnet and reconnect.',
    );
  });

  it('translates the mismatch message to Arabic when locale is ar (#738)', () => {
    const previous = getLocale();
    try {
      setLocale('ar');
      const msg = networkMismatchMessage(Networks.PUBLIC, Networks.TESTNET);
      expect(msg).toContain('الشبكة العامة');
      expect(msg).toContain('شبكة الاختبار');
      expect(msg).not.toContain('Your wallet is on');
    } finally {
      setLocale(previous);
    }
  });

  it('lets a Testnet wallet through', () => {
    expect(networkMismatchMessage(Networks.TESTNET, Networks.TESTNET)).toBeNull();
  });

  it('does not error when the module cannot report a network', async () => {
    expect(networkMismatchMessage(null, Networks.TESTNET)).toBeNull();
    expect(await walletNetworkPassphrase({})).toBeNull();
    expect(await walletNetworkPassphrase({ getNetwork: async () => { throw new Error('unsupported'); } })).toBeNull();
  });

  it('reads the passphrase the kit reports', async () => {
    const kit = { getNetwork: async () => ({ network: 'PUBLIC', networkPassphrase: Networks.PUBLIC }) };
    expect(await walletNetworkPassphrase(kit)).toBe(Networks.PUBLIC);
  });
});
