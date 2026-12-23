import { Address, scValToNative, Transaction } from '@stellar/stellar-sdk';

/**
 * Purpose check for the quick-start signer (issue #601). See
 * docs/security/quick-start-wallet-threat-model.md.
 *
 * The quick-start wallet signs without a per-transaction prompt, so whatever
 * XDR the page hands it is signed. The XDR is built by the backend, so a
 * compromised backend (or a MITM on a misconfigured VITE_BACKEND_URL) could
 * otherwise get a payment or set_options signed silently. Each caller
 * therefore declares what the transaction is for, and the signer refuses any
 * transaction whose operations don't match that purpose.
 *
 * Every rule is an allowlist: an operation that is not listed for the purpose
 * is rejected, including payments, set_options, and any op that debits the
 * user's account.
 */

/** Purposes accepted by the signer. Callers must pass one of these. */
export const SIGNING_PURPOSES = Object.freeze(['session', 'sep10', 'onboard', 'stake', 'withdraw']);

/** Contract functions each contract-call purpose may invoke. */
const CONTRACT_FUNCTIONS = Object.freeze({
  stake: ['stake'],
  withdraw: ['withdraw', 'withdraw_to'],
});

function refuse(reason) {
  return new Error(`quick-start wallet refused to sign: ${reason}`);
}

/**
 * Throws unless `tx` (a parsed Transaction) contains only the operations
 * expected for `purpose`, from the point of view of the account `address`.
 *
 * @param {Transaction} tx - parsed transaction (TransactionBuilder.fromXDR)
 * @param {{ purpose: string, address: string, contractId: string }} expected
 */
export function assertTxMatchesPurpose(tx, { purpose, address, contractId }) {
  if (!SIGNING_PURPOSES.includes(purpose)) {
    throw refuse(`unknown signing purpose ${JSON.stringify(purpose)}`);
  }
  if (!(tx instanceof Transaction)) {
    throw refuse('fee-bump transactions are not accepted');
  }

  const ops = tx.operations;
  // Effective source of an operation: its own source, or the transaction's.
  const sourceOf = (op) => op.source || tx.source;

  switch (purpose) {
    case 'session': {
      // The session challenge is a single manage_data op on the user's own
      // account at sequence 0, so it can never move funds or change signers.
      if (ops.length !== 1 || ops[0].type !== 'manageData' || sourceOf(ops[0]) !== address || tx.sequence !== '0') {
        throw refuse('session challenge must be one manage_data op from your account at sequence 0');
      }
      return;
    }

    case 'sep10': {
      // SEP-10 auth challenge: manage_data ops only, sequence 0, and the
      // user's account must be one of the op sources.
      const allowedSource = (op) => [address, tx.source].includes(sourceOf(op));
      if (
        tx.sequence !== '0' ||
        ops.length === 0 ||
        !ops.every((op) => op.type === 'manageData' && allowedSource(op)) ||
        !ops.some((op) => sourceOf(op) === address)
      ) {
        throw refuse('auth challenge contains operations other than manage_data');
      }
      return;
    }

    case 'onboard': {
      // Sponsored onboarding. The sponsor (not this user) may create the
      // account and begin sponsoring it. The user's own ops are limited to
      // opening a trustline and ending sponsorship. A createAccount whose
      // source is the user would debit the user, so it is rejected.
      for (const op of ops) {
        const fromUser = sourceOf(op) === address;
        const ok =
          (op.type === 'beginSponsoringFutureReserves' && op.sponsoredId === address) ||
          (op.type === 'createAccount' && op.destination === address && !fromUser) ||
          (fromUser && (op.type === 'changeTrust' || op.type === 'endSponsoringFutureReserves'));
        if (!ok) throw refuse(`onboarding contains an unexpected ${op.type} operation`);
      }
      return;
    }

    case 'stake':
    case 'withdraw': {
      // Contract calls: one invokeContract op on the configured oracle
      // contract, calling an expected function on behalf of this user.
      if (!contractId) throw refuse('oracle contract id is not configured');
      if (ops.length !== 1 || ops[0].type !== 'invokeHostFunction') {
        throw refuse(`${purpose} must be a single contract call`);
      }
      const func = ops[0].func;
      if (func.switch().name !== 'hostFunctionTypeInvokeContract') {
        throw refuse(`${purpose} must invoke a contract function`);
      }
      const invoke = func.invokeContract();
      if (Address.fromScAddress(invoke.contractAddress()).toString() !== contractId) {
        throw refuse(`${purpose} targets a contract other than the configured oracle`);
      }
      const fn = String(invoke.functionName());
      if (!CONTRACT_FUNCTIONS[purpose].includes(fn)) {
        throw refuse(`${purpose} may not call ${fn}()`);
      }
      const [first] = invoke.args();
      if (!first || scValToNative(first) !== address) {
        throw refuse(`${fn}() must act on your own account`);
      }
      return;
    }
  }
}
