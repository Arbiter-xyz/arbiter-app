import { expect, it } from 'vitest';
import { combineShares, splitSecret } from './localWallet.js';

it('recovers a synthetic UTF-8 secret from every three-of-five subset in reverse order', () => {
  const secret = 'sample only — 🌱';
  const shares = splitSecret(secret, 3, 5);
  for (let i = 2; i < shares.length; i++) {
    for (let j = 1; j < i; j++) {
      for (let k = 0; k < j; k++) {
        expect(combineShares([shares[i], shares[j], shares[k]])).toBe(secret);
      }
    }
  }
});

it('accepts the last valid share index and rejects insufficient or duplicate shares', () => {
  const shares = splitSecret('sample', 2, 255);
  expect(combineShares([shares[254], shares[0]])).toBe('sample');
  expect(() => combineShares([shares[0]])).toThrow(/need at least 2/);
  expect(() => combineShares([shares[0], shares[0]])).toThrow();
});
