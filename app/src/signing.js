import { Keypair, TransactionBuilder } from '@stellar/stellar-sdk';

export const WRONG_SIGNER_MESSAGE =
  'Your wallet signed with a different account or network — reconnect';

export class WrongSignerError extends Error {
  constructor() {
    super(WRONG_SIGNER_MESSAGE);
    this.name = 'WrongSignerError';
  }
}

/**
 * #680: check that `signedXdr` carries a signature from `address` over the
 * transaction hash for `networkPassphrase`, before it's sent anywhere. A
 * wallet switched to another account or network inside the extension after
 * connecting produces an envelope that fails this check. Throws
 * WrongSignerError; returns the parsed transaction otherwise.
 */
export function assertSignedBy(signedXdr, address, networkPassphrase) {
  let tx;
  try {
    tx = TransactionBuilder.fromXDR(signedXdr, networkPassphrase);
  } catch {
    throw new WrongSignerError();
  }
  const keypair = Keypair.fromPublicKey(address);
  const hash = tx.hash();
  const ok = tx.signatures.some((sig) => {
    try {
      return keypair.verify(hash, sig.signature());
    } catch {
      return false;
    }
  });
  if (!ok) throw new WrongSignerError();
  return tx;
}
