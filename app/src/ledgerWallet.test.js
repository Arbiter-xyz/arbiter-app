import { describe, expect, it } from 'vitest';
import { Account, Keypair, Networks, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
import { createLedgerWallet, LEDGER_USB_VENDOR_ID, lockedExportMessage } from './localWallet.js';

const device = Keypair.random();
const other = Keypair.random();

function unsignedXdr() {
  const tx = new TransactionBuilder(new Account(device.publicKey(), '1'), {
    fee: '100',
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(Operation.bumpSequence({ bumpTo: '2' }))
    .setTimeout(0)
    .build();
  return tx.toXDR();
}

function signWith(kp) {
  return async (xdr) => ({ signature: kp.sign(TransactionBuilder.fromXDR(xdr, Networks.TESTNET).hash()) });
}

const transport = { send: async () => new Uint8Array() };

describe('createLedgerWallet (#266)', () => {
  it('rejects a transport whose USB device is not a Ledger', () => {
    expect(() => createLedgerWallet({ transport: { ...transport, device: { vendorId: 0x1234 } } })).toThrow(
      /not a Ledger/,
    );
  });

  it('accepts a transport whose USB device is a Ledger', () => {
    expect(() =>
      createLedgerWallet({ transport: { ...transport, device: { vendorId: LEDGER_USB_VENDOR_ID } } }),
    ).not.toThrow();
  });

  it('turns a raw 32-byte public key into a G address', async () => {
    const wallet = createLedgerWallet({ transport, getPublicKey: async () => ({ publicKey: device.rawPublicKey() }) });
    expect(await wallet.getAddress()).toEqual({ address: device.publicKey() });
  });

  it('attaches a signature that verifies against the device key', async () => {
    const wallet = createLedgerWallet({
      transport,
      networkPassphrase: Networks.TESTNET,
      getPublicKey: async () => ({ publicKey: device.publicKey() }),
      signEnvelope: signWith(device),
    });
    const { signedTxXdr } = await wallet.signTransaction(unsignedXdr());
    expect(TransactionBuilder.fromXDR(signedTxXdr, Networks.TESTNET).signatures).toHaveLength(1);
  });

  it('refuses a signature made by a different key', async () => {
    const wallet = createLedgerWallet({
      transport,
      networkPassphrase: Networks.TESTNET,
      getPublicKey: async () => ({ publicKey: device.publicKey() }),
      signEnvelope: signWith(other),
    });
    await expect(wallet.signTransaction(unsignedXdr())).rejects.toThrow(/does not match/);
  });
});

describe('lockedExportMessage (#260)', () => {
  it('describes a real lock as non-exportable', () => {
    expect(lockedExportMessage('locked')).toMatch(/can no longer be exported/);
  });

  it('does not describe the fallback as non-exportable', () => {
    const msg = lockedExportMessage('locked-fallback');
    expect(msg).not.toMatch(/can no longer be exported/);
    expect(msg).toMatch(/WebCrypto Ed25519/);
  });

  it('reports an unexpected state', () => {
    expect(lockedExportMessage(undefined)).toMatch(/could not be locked/);
  });
});
