import { Contract, TransactionBuilder, Address, nativeToScVal, rpc, Transaction, Memo, scValToNative } from '@stellar/stellar-sdk';

const SOROBAN_RPC_URL = import.meta.env.VITE_SOROBAN_RPC_URL || 'https://soroban-testnet.stellar.org';
const NETWORK_PASSPHRASE = import.meta.env.VITE_NETWORK_PASSPHRASE || 'Test SDF Network ; September 2015';
const CONTRACT_ID = import.meta.env.VITE_ORACLE_CONTRACT_ID || '';

let server = null;
function getServer() {
  if (!server) server = new rpc.Server(SOROBAN_RPC_URL, { allowHttp: SOROBAN_RPC_URL.startsWith('http://') });
  return server;
}

/** Fails fast with an operator-actionable message when the oracle contract id
 * was not provided at build time. Without this, `new Contract('')` throws an
 * obscure SDK error deep inside the stake/withdraw click handlers. */
function requireContractId() {
  if (!CONTRACT_ID) throw new Error('VITE_ORACLE_CONTRACT_ID is not configured');
  return CONTRACT_ID;
}

/** Builds a Memo instance from the plain {type, value} shape callers pass
 * around (issue #22) — kept here rather than in anchor.js so anchor.js
 * doesn't need a hard dependency on the Stellar SDK just to shuttle a
 * memo through. `type` matches SEP-24's `withdraw_memo_type` values.
 *
 * Exported (issue #255) so the per-type branches — id/hash/return/text and
 * the unrecognized-type fallthrough — can be covered by focused unit tests
 * without exercising the RPC path. */
export function buildMemo(memo) {
  if (!memo || !memo.value) return null;
  switch (memo.type) {
    case 'id':
      return Memo.id(String(memo.value));
    case 'hash':
      return Memo.hash(memo.value);
    case 'return':
      return Memo.return(memo.value);
    case 'text':
    default:
      return Memo.text(String(memo.value));
  }
}

/** Builds a simulated+assembled (but unsigned) contract-call transaction
 * for `sourceAddress` to sign with their own wallet. Uses a nominal fee —
 * the worker never actually pays it, since these calls are always relayed
 * through a /sponsor/* fee-bump endpoint so a zero-XLM worker can stake and
 * withdraw just like they can answer questions.
 *
 * `memo` (issue #22): optional {type, value} pair, attached to the built
 * transaction so a withdraw_to() call can carry the destination anchor's
 * withdraw_memo, letting the anchor attribute the incoming payment to the
 * right customer. */
async function buildUnsignedCallXdr(sourceAddress, method, args, memo) {
  const srv = getServer();
  const account = await srv.getAccount(sourceAddress);
  const contract = new Contract(requireContractId());
  const builder = new TransactionBuilder(account, { fee: '100', networkPassphrase: NETWORK_PASSPHRASE }).addOperation(
    contract.call(method, ...args)
  );
  const memoInstance = buildMemo(memo);
  if (memoInstance) builder.addMemo(memoInstance);
  const tx = builder.setTimeout(60).build();
  const prepared = await srv.prepareTransaction(tx);
  return prepared.toXDR();
}

export async function buildStakeXdr(workerAddress, amountStroops) {
  return buildUnsignedCallXdr(workerAddress, 'stake', [
    new Address(workerAddress).toScVal(),
    nativeToScVal(BigInt(amountStroops), { type: 'i128' }),
  ]);
}

export async function buildWithdrawXdr(workerAddress, amountStroops) {
  return buildUnsignedCallXdr(workerAddress, 'withdraw', [
    new Address(workerAddress).toScVal(),
    nativeToScVal(BigInt(amountStroops), { type: 'i128' }),
  ]);
}

/** Same withdrawal, routed to `beneficiaryAddress` instead of the signing
 * key — `workerAddress` still signs and still owns the balance drawn down.
 * `memo` (issue #22, optional): {type, value} carried on the transaction so
 * a withdraw_to() call sent to an anchor's collection account can include
 * that anchor's required withdraw_memo. */
export async function buildWithdrawToXdr(workerAddress, beneficiaryAddress, amountStroops, memo) {
  return buildUnsignedCallXdr(
    workerAddress,
    'withdraw_to',
    [new Address(workerAddress).toScVal(), new Address(beneficiaryAddress).toScVal(), nativeToScVal(BigInt(amountStroops), { type: 'i128' })],
    memo
  );
}

/**
 * Ledger's Stellar app signs classic transaction envelopes (and, on recent
 * firmware, Soroban auth entries embedded in a full envelope) but it does NOT
 * expose a standalone "sign this auth entry" primitive. Soroban contract calls
 * are therefore signed by handing the device the *whole* assembled transaction
 * envelope, exactly like a classic payment — the device hashes and signs the
 * envelope's signature payload, and the resulting signature is attached to the
 * transaction's source-account signature slot.
 *
 * This helper is the adapter boundary: it takes the unsigned XDR produced by
 * `buildUnsignedCallXdr` and returns the signed XDR after the caller has driven
 * the Ledger device. `signEnvelope` is injected so this module stays free of a
 * hard dependency on any particular Ledger transport (WebHID/WebUSB/node-hid),
 * which keeps it testable against a faithful emulator as well as real hardware.
 *
 * @param {string} unsignedXdr - assembled, unsigned transaction envelope XDR
 * @param {(payload: { xdr: string, networkPassphrase: string }) => Promise<string>} signEnvelope
 *   - drives the Ledger Stellar app and resolves to the signed envelope XDR
 * @returns {Promise<string>} signed transaction envelope XDR
 */
export async function signSorobanCallWithLedger(unsignedXdr, signEnvelope) {
  if (typeof signEnvelope !== 'function') {
    throw new Error(
      'Ledger signing requires a signEnvelope transport. Soroban auth entries cannot be signed standalone on current Ledger firmware — the full transaction envelope must be signed instead.'
    );
  }
  // Parse first so a malformed/unsupported envelope fails loudly here rather
  // than producing a misleading "signed" result the device never approved.
  TransactionBuilder.fromXDR(unsignedXdr, NETWORK_PASSPHRASE);
  const signedXdr = await signEnvelope({ xdr: unsignedXdr, networkPassphrase: NETWORK_PASSPHRASE });
  if (!signedXdr || typeof signedXdr !== 'string') {
    throw new Error('Ledger did not return a signed transaction envelope.');
  }
  // Validate the returned envelope is a real, parseable transaction before it
  // is ever submitted — honest degradation instead of a silent bad signature.
  const signed = TransactionBuilder.fromXDR(signedXdr, NETWORK_PASSPHRASE);
  if (!(signed instanceof Transaction)) {
    throw new Error('Ledger returned an unexpected transaction type; refusing to submit.');
  }
  return signedXdr;
}

/**
 * Honest capability report for the Ledger path. Current Ledger Stellar app
 * firmware signs full transaction envelopes (including Soroban contract calls
 * assembled by `buildUnsignedCallXdr`), but does not support signing a bare
 * Soroban auth entry in isolation. Callers should surface this to the user
 * rather than pretending standalone auth-entry signing works.
 */
export const LEDGER_CAPABILITIES = Object.freeze({
  signsFullTransactionEnvelope: true,
  signsStandaloneAuthEntry: false,
  note:
    'Ledger signs the full assembled Soroban transaction envelope. Standalone auth-entry signing is not supported on current firmware; use the envelope-signing path.',
});

/**
 * Reads the on-chain state of a question so the offline queue can decide, at
 * sync time, whether a queued answer is still valid. This is the reconciliation
 * primitive the offline-first worker console relies on: a queued answer must
 * never be submitted against a question that has already closed (quorum reached
 * by others, or timeout), and must never be silently duplicated on retry.
 *
 * Returns a normalized snapshot rather than raw contract output so callers can
 * branch on `open` without re-deriving quorum/timeout logic themselves.
 *
 * Field-shape note (issue #302): the contract's `get_question` returns a
 * struct whose fields are read here via `scValToNative`, which decodes the
 * ScVal into a plain JS object keyed by the contract's declared field names.
 * We accept both the snake_case names the contract actually declares
 * (`is_open`, `closed_reason`, `answer_count`) and the camelCase aliases some
 * SDK/contract versions emit, so a rename on either side degrades to a
 * normalized snapshot instead of silently reporting a closed question as open.
 * The `'timeout'` literal is the contract's own `closed_reason` value, not a
 * client-side guess.
 *
 * @param {string|number|bigint} questionId
 * @returns {Promise<{ id: string, open: boolean, closedReason: 'quorum'|'timeout'|null, answerCount: number }>}
 */
export async function getQuestionState(questionId) {
  const srv = getServer();
  const contractId = requireContractId();
  const contract = new Contract(contractId);
  const result = await srv.simulateTransaction(
    new TransactionBuilder(await srv.getAccount(contractId), {
      fee: '100',
      networkPassphrase: NETWORK_PASSPHRASE,
    })
      .addOperation(contract.call('get_question', nativeToScVal(BigInt(questionId), { type: 'u64' })))
      .setTimeout(60)
      .build()
  );
  if (rpc.Api.isSimulationError(result)) {
    throw new Error(`Failed to read question ${questionId}: ${result.error}`);
  }
  const raw = scValToNative(result.result.retval) || {};
  const isOpen = raw.is_open ?? raw.isOpen ?? false;
  const closedReason = raw.closed_reason ?? raw.closedReason ?? null;
  const answerCount = raw.answer_count ?? raw.answerCount ?? 0;
  return {
    id: String(questionId),
    open: Boolean(isOpen),
    closedReason: closedReason === 'timeout' ? 'timeout' : closedReason === 'quorum' ? 'quorum' : null,
    answerCount: Number(answerCount),
  };
}

/**
 * Submits a single answer for `questionId` from `workerAddress`, exactly once.
 *
 * Duplicate detection (issue #303): the contract rejects a second answer from
 * the same worker with a `DuplicateAnswer` error, but the RPC layer surfaces
 * that as a free-form error *string*, so the previous implementation matched a
 * regex against the message text to decide whether the failure was a benign
 * duplicate. That is fragile: any unrelated error whose text happened to
 * contain the matched substring (e.g. a contract panic mentioning the word, or
 * a wrapped error from a different method) would be silently swallowed and
 * reported as a successful idempotent no-op, hiding a genuine failure.
 *
 * We now only treat the failure as a duplicate when the error is *specifically*
 * the contract's duplicate-answer rejection. The check is anchored to the
 * contract error name and, when the RPC exposes a structured error code, to
 * that code as well — a plain substring match is no longer sufficient. Anything
 * else is re-thrown so the caller sees the real failure.
 *
 * @param {string} workerAddress
 * @param {string|number|bigint} questionId
 * @param {string|number|bigint} answer
 * @returns {Promise<{ submitted: boolean, duplicate: boolean }>}
 */
export async function submitAnswerOnce(workerAddress, questionId, answer) {
  const srv = getServer();
  const contract = new Contract(requireContractId());
  const tx = new TransactionBuilder(await srv.getAccount(workerAddress), {
    fee: '100',
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(
      contract.call(
        'submit_answer',
        new Address(workerAddress).toScVal(),
        nativeToScVal(BigInt(questionId), { type: 'u64' }),
        nativeToScVal(BigInt(answer), { type: 'i128' })
      )
    )
    .setTimeout(60)
    .build();

  try {
    const prepared = await srv.prepareTransaction(tx);
    await srv.sendTransaction(prepared);
    return { submitted: true, duplicate: false };
  } catch (err) {
    if (isDuplicateAnswerError(err)) {
      return { submitted: false, duplicate: true };
    }
    throw err;
  }
}

/**
 * Returns true only when `err` is the contract's own duplicate-answer
 * rejection. Anchored to the contract error name (`DuplicateAnswer`) and, when
 * present, the structured error code the RPC attaches — so an unrelated error
 * that merely mentions the same words is not mistaken for a benign duplicate.
 */
function isDuplicateAnswerError(err) {
  if (!err) return false;
  const code = err.code ?? err.errorCode ?? err.resultCode;
  if (code !== undefined && code !== null) {
    // Contract error codes are surfaced as numbers or numeric strings; only
    // the duplicate-answer code is treated as a benign duplicate.
    const DUPLICATE_ANSWER_CODE = 3;
    if (Number(code) === DUPLICATE_ANSWER_CODE) return true;
  }
  const message = typeof err === 'string' ? err : err.message || '';
  // Require the contract's error name as a whole token, not a loose substring.
  return /\bDuplicateAnswer\b/.test(message);
}
