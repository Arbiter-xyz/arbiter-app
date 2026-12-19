import { describe, expect, it } from 'vitest';
import { Account, Keypair, Networks, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
import { assertSignedBy, WRONG_SIGNER_MESSAGE } from './signing.js';

const me = Keypair.random();
const other = Keypair.random();

function signed(kp, passphrase) {
  const tx = new TransactionBuilder(new Account(me.publicKey(), '1'), { fee: '100', networkPassphrase: passphrase })
    .addOperation(Operation.bumpSequence({ bumpTo: '2' }))
    .setTimeout(0)
    .build();
  tx.sign(kp);
  return tx.toXDR();
}

describe('assertSignedBy (#680)', () => {
  it('accepts a signature from the connected account on the expected network', () => {
    expect(() => assertSignedBy(signed(me, Networks.TESTNET), me.publicKey(), Networks.TESTNET)).not.toThrow();
  });

  it('rejects a signature from a different account', () => {
    expect(() => assertSignedBy(signed(other, Networks.TESTNET), me.publicKey(), Networks.TESTNET)).toThrow(
      WRONG_SIGNER_MESSAGE,
    );
  });

  it('rejects a signature made for a different network', () => {
    expect(() => assertSignedBy(signed(me, Networks.PUBLIC), me.publicKey(), Networks.TESTNET)).toThrow(
      WRONG_SIGNER_MESSAGE,
    );
  });
});
