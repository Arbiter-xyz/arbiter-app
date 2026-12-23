import { describe, expect, it } from "vitest";
import {
  Account,
  Address,
  Asset,
  Contract,
  Keypair,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
} from "@stellar/stellar-sdk";
import { assertTxMatchesPurpose } from "./txPurpose.js";

// Issue #601: the quick-start signer must refuse backend-built XDR whose
// operations don't match the purpose the caller declared.

const PASSPHRASE = Networks.TESTNET;
const USER = Keypair.random().publicKey();
const SPONSOR = Keypair.random().publicKey();
const OTHER = Keypair.random().publicKey();
const CONTRACT = StrKey.encodeContract(Buffer.alloc(32, 1));
const OTHER_CONTRACT = StrKey.encodeContract(Buffer.alloc(32, 2));
const USDC = new Asset("USDC", SPONSOR);

/** Builds a transaction as the backend would, then round-trips it through
 * XDR the way the worker receives it. `sequence` is the transaction's
 * sequence number; the source account is one below it because the builder
 * increments before use. */
function buildTx(source, sequence, ops) {
  const account = new Account(source, String(sequence - 1));
  const builder = new TransactionBuilder(account, { fee: "100", networkPassphrase: PASSPHRASE }).setTimeout(300);
  for (const op of ops) builder.addOperation(op);
  return TransactionBuilder.fromXDR(builder.build().toXDR(), PASSPHRASE);
}

function check(tx, purpose) {
  return () => assertTxMatchesPurpose(tx, { purpose, address: USER, contractId: CONTRACT });
}

const contractCall = (fn, ...args) => new Contract(CONTRACT).call(fn, ...args);
const userAddress = () => new Address(USER).toScVal();
const amount = () => nativeToScVal(1000n, { type: "i128" });

describe("assertTxMatchesPurpose (#601)", () => {
  describe("session challenge", () => {
    const challenge = (ops, seq = 0, source = USER) => buildTx(source, seq, ops);

    it("accepts a single manage_data op from the user at sequence 0", () => {
      const tx = challenge([Operation.manageData({ name: "arbiter auth", value: "nonce", source: USER })]);
      expect(check(tx, "session")).not.toThrow();
    });

    it("rejects a challenge that contains a payment op", () => {
      const tx = challenge([
        Operation.manageData({ name: "arbiter auth", value: "nonce", source: USER }),
        Operation.payment({ destination: OTHER, asset: Asset.native(), amount: "100", source: USER }),
      ]);
      expect(check(tx, "session")).toThrow(/refused to sign/);
    });

    it("rejects a challenge that is a lone payment op", () => {
      const tx = challenge([Operation.payment({ destination: OTHER, asset: Asset.native(), amount: "100", source: USER })]);
      expect(check(tx, "session")).toThrow(/refused to sign/);
    });

    it("rejects a challenge at a non-zero sequence", () => {
      const tx = challenge([Operation.manageData({ name: "arbiter auth", value: "nonce", source: USER })], 5);
      expect(check(tx, "session")).toThrow(/sequence 0/);
    });

    it("rejects a manage_data op sourced from someone else", () => {
      const tx = challenge([Operation.manageData({ name: "arbiter auth", value: "nonce", source: OTHER })]);
      expect(check(tx, "session")).toThrow(/refused to sign/);
    });

    it("rejects a session purpose on a contract call", () => {
      const tx = buildTx(USER, 5, [contractCall("stake", userAddress(), amount())]);
      expect(check(tx, "session")).toThrow(/refused to sign/);
    });
  });

  describe("SEP-10 auth challenge", () => {
    it("accepts manage_data ops at sequence 0", () => {
      const tx = buildTx(SPONSOR, 0, [
        Operation.manageData({ name: "example.com auth", value: "nonce", source: USER }),
        Operation.manageData({ name: "web_auth_domain", value: "example.com", source: SPONSOR }),
      ]);
      expect(check(tx, "sep10")).not.toThrow();
    });

    it("rejects a payment op", () => {
      const tx = buildTx(SPONSOR, 0, [
        Operation.manageData({ name: "example.com auth", value: "nonce", source: USER }),
        Operation.payment({ destination: OTHER, asset: Asset.native(), amount: "100", source: USER }),
      ]);
      expect(check(tx, "sep10")).toThrow(/refused to sign/);
    });
  });

  describe("sponsored onboarding", () => {
    it("accepts the sponsor's account creation and the user's trustline and sponsorship end", () => {
      const tx = buildTx(SPONSOR, 10, [
        Operation.beginSponsoringFutureReserves({ sponsoredId: USER, source: SPONSOR }),
        Operation.createAccount({ destination: USER, startingBalance: "0", source: SPONSOR }),
        Operation.changeTrust({ asset: USDC, source: USER }),
        Operation.endSponsoringFutureReserves({ source: USER }),
      ]);
      expect(check(tx, "onboard")).not.toThrow();
    });

    it("rejects a payment from the user", () => {
      const tx = buildTx(SPONSOR, 10, [
        Operation.changeTrust({ asset: USDC, source: USER }),
        Operation.payment({ destination: OTHER, asset: Asset.native(), amount: "100", source: USER }),
      ]);
      expect(check(tx, "onboard")).toThrow(/unexpected payment/);
    });

    it("rejects set_options that would change the user's signers", () => {
      const tx = buildTx(SPONSOR, 10, [
        Operation.setOptions({ signer: { ed25519PublicKey: OTHER, weight: 1 }, source: USER }),
      ]);
      expect(check(tx, "onboard")).toThrow(/unexpected setOptions/);
    });

    it("rejects a createAccount that debits the user", () => {
      const tx = buildTx(SPONSOR, 10, [
        Operation.createAccount({ destination: OTHER, startingBalance: "1", source: USER }),
      ]);
      expect(check(tx, "onboard")).toThrow(/unexpected createAccount/);
    });
  });

  describe("contract calls", () => {
    it("accepts stake on the configured contract for the user", () => {
      const tx = buildTx(USER, 5, [contractCall("stake", userAddress(), amount())]);
      expect(check(tx, "stake")).not.toThrow();
    });

    it("accepts withdraw and withdraw_to for the user", () => {
      const withdraw = buildTx(USER, 5, [contractCall("withdraw", userAddress(), amount())]);
      const withdrawTo = buildTx(USER, 5, [
        contractCall("withdraw_to", userAddress(), new Address(OTHER).toScVal(), amount()),
      ]);
      expect(check(withdraw, "withdraw")).not.toThrow();
      expect(check(withdrawTo, "withdraw")).not.toThrow();
    });

    it("rejects a contract call to a different contract", () => {
      const tx = buildTx(USER, 5, [new Contract(OTHER_CONTRACT).call("stake", userAddress(), amount())]);
      expect(check(tx, "stake")).toThrow(/other than the configured oracle/);
    });

    it("rejects a function the purpose does not allow", () => {
      const tx = buildTx(USER, 5, [contractCall("set_admin", userAddress())]);
      expect(check(tx, "stake")).toThrow(/may not call set_admin/);
      expect(check(tx, "withdraw")).toThrow(/may not call set_admin/);
    });

    it("rejects a call that acts on another account", () => {
      const tx = buildTx(USER, 5, [contractCall("stake", new Address(OTHER).toScVal(), amount())]);
      expect(check(tx, "stake")).toThrow(/your own account/);
    });

    it("rejects a contract call bundled with another op", () => {
      const tx = buildTx(USER, 5, [
        contractCall("stake", userAddress(), amount()),
        Operation.payment({ destination: OTHER, asset: Asset.native(), amount: "100" }),
      ]);
      expect(check(tx, "stake")).toThrow(/single contract call/);
    });

    it("rejects a payment submitted as a stake", () => {
      const tx = buildTx(USER, 5, [Operation.payment({ destination: OTHER, asset: Asset.native(), amount: "100" })]);
      expect(check(tx, "stake")).toThrow(/single contract call/);
    });
  });

  it("refuses when no purpose is declared", () => {
    const tx = buildTx(USER, 5, [Operation.payment({ destination: OTHER, asset: Asset.native(), amount: "100" })]);
    expect(check(tx, undefined)).toThrow(/unknown signing purpose/);
  });
});
