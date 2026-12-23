// Withdraw memo validation (issue #478, extracted in #624). The payout-address
// field invites exchange deposit addresses, and most exchanges credit deposits
// by memo — a withdraw_to() without the required memo can strand the whole
// accrued balance. The single optional memo input accepts either shape Stellar
// allows on a classic transaction:
//   - all-digit input → MEMO_ID (what an exchange's numeric deposit tag
//     maps to on Stellar), validated to fit a u64;
//   - anything else  → MEMO_TEXT, validated to fit the 28-byte limit.
// Anything else is rejected before the transaction is built or signed.

const U64_MAX = 18446744073709551615n;
const TEXT_MEMO_MAX_BYTES = 28; // Stellar's memo.text byte limit

export function parseWithdrawMemo(raw) {
  if (/^\d+$/.test(raw)) {
    const id = BigInt(raw);
    if (id > U64_MAX) throw new Error('memo id must fit in a u64 (0 – 18446744073709551615)');
    return { type: 'id', value: id.toString() };
  }
  const bytes = new TextEncoder().encode(raw).length;
  if (bytes > TEXT_MEMO_MAX_BYTES) {
    throw new Error(`memo text must be ${TEXT_MEMO_MAX_BYTES} bytes or fewer (entered ${bytes})`);
  }
  return { type: 'text', value: raw };
}

/**
 * Validates the payout address and optional memo together. `beneficiary` and
 * `memoRaw` should already be trimmed. Returns `{ beneficiary, memo }`, where
 * `memo` is undefined when no memo was entered; otherwise throws.
 */
export function validateWithdrawTarget({ beneficiary, memoRaw, isValidPublicKey }) {
  if (beneficiary && !isValidPublicKey(beneficiary)) {
    throw new Error('payout address is not a valid Stellar public key');
  }

  // A memo without a payout address has no destination to attribute, so
  // reject it rather than silently dropping it.
  const memo = memoRaw ? parseWithdrawMemo(memoRaw) : undefined;
  if (memo && !beneficiary) {
    throw new Error('a withdraw memo needs a payout address — add one, or clear the memo');
  }
  return { beneficiary, memo };
}
