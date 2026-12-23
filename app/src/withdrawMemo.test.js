import { describe, it, expect } from 'vitest';
import { parseWithdrawMemo, validateWithdrawTarget } from './withdrawMemo.js';

const U64_MAX = '18446744073709551615';
const isValidPublicKey = (s) => s === 'GOOD';

describe('parseWithdrawMemo', () => {
  it('treats all-digit input as a MEMO_ID', () => {
    expect(parseWithdrawMemo('0')).toEqual({ type: 'id', value: '0' });
  });

  it('accepts the u64 maximum as an id', () => {
    expect(parseWithdrawMemo(U64_MAX)).toEqual({ type: 'id', value: U64_MAX });
  });

  it('rejects an id one above the u64 maximum', () => {
    expect(() => parseWithdrawMemo('18446744073709551616')).toThrow(
      'memo id must fit in a u64 (0 – 18446744073709551615)',
    );
  });

  it('keeps leading-zero digits as a MEMO_ID', () => {
    expect(parseWithdrawMemo('007')).toEqual({ type: 'id', value: '7' });
  });

  it('accepts 28 ASCII bytes as MEMO_TEXT', () => {
    const raw = 'a'.repeat(28);
    expect(parseWithdrawMemo(raw)).toEqual({ type: 'text', value: raw });
  });

  it('rejects 29 ASCII bytes', () => {
    expect(() => parseWithdrawMemo('a'.repeat(29))).toThrow(
      'memo text must be 28 bytes or fewer (entered 29)',
    );
  });

  it('measures text memos in UTF-8 bytes, not characters', () => {
    // '€' is 3 bytes in UTF-8: 10 chars → 30 bytes, over the limit.
    expect(() => parseWithdrawMemo('€'.repeat(10))).toThrow(
      'memo text must be 28 bytes or fewer (entered 30)',
    );
  });
});

describe('validateWithdrawTarget', () => {
  it('passes through a valid beneficiary with no memo', () => {
    expect(
      validateWithdrawTarget({ beneficiary: 'GOOD', memoRaw: '', isValidPublicKey }),
    ).toEqual({ beneficiary: 'GOOD', memo: undefined });
  });

  it('parses a memo alongside a valid beneficiary', () => {
    expect(
      validateWithdrawTarget({ beneficiary: 'GOOD', memoRaw: '42', isValidPublicKey }),
    ).toEqual({ beneficiary: 'GOOD', memo: { type: 'id', value: '42' } });
  });

  it('throws when the beneficiary is not a valid public key', () => {
    expect(() =>
      validateWithdrawTarget({ beneficiary: 'BAD', memoRaw: '', isValidPublicKey }),
    ).toThrow('payout address is not a valid Stellar public key');
  });

  it('throws when a memo is given without a beneficiary', () => {
    expect(() =>
      validateWithdrawTarget({ beneficiary: '', memoRaw: '42', isValidPublicKey }),
    ).toThrow('a withdraw memo needs a payout address — add one, or clear the memo');
  });
});
