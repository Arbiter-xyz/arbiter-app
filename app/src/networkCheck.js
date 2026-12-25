// #679: catch a wallet that's set to the wrong Stellar network at connect
// time, instead of failing later at the session challenge or first stake.
import { Networks } from '@stellar/stellar-sdk';
import { t } from './i18n.js';

/** The network every signature in this app is made for (#434 makes it configurable). */
export const EXPECTED_NETWORK_PASSPHRASE =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_NETWORK_PASSPHRASE) || Networks.TESTNET;

const NAME_KEYS = {
  [Networks.PUBLIC]: 'network.public',
  [Networks.TESTNET]: 'network.testnet',
  [Networks.FUTURENET]: 'network.futurenet',
};

export const networkName = (passphrase) => t(NAME_KEYS[passphrase] || 'network.other');

/**
 * Message to show when `actual` differs from `expected`, or null when they
 * match or the wallet couldn't report a network (no false errors).
 */
export function networkMismatchMessage(actual, expected = EXPECTED_NETWORK_PASSPHRASE) {
  if (!actual || actual === expected) return null;
  return t('connect.wrongNetwork', { actual: networkName(actual), expected: networkName(expected) });
}

/**
 * Ask the kit which network the selected wallet is on. Modules that can't
 * say (or throw) resolve to null so the connect continues as before.
 */
export async function walletNetworkPassphrase(kit) {
  if (typeof kit?.getNetwork !== 'function') return null;
  try {
    const result = await kit.getNetwork();
    return result?.networkPassphrase || null;
  } catch {
    return null;
  }
}
