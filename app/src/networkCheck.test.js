import { describe, expect, it } from 'vitest';
import { Networks } from '@stellar/stellar-sdk';
import { networkMismatchMessage, walletNetworkPassphrase } from './networkCheck.js';

describe('wallet network check (#679)', () => {
  it('flags a Mainnet wallet when Testnet is expected', () => {
    expect(networkMismatchMessage(Networks.PUBLIC, Networks.TESTNET)).toBe(
      'Your wallet is on Public Network — switch it to Testnet and reconnect.',
    );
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
