/**
 * Isolated signer for the quick-start wallet (issue #7). See
 * docs/security/quick-start-wallet-threat-model.md for the full model.
 *
 * Two storage states, both in IndexedDB (never localStorage):
 *
 *  - "pending-backup": right after creation (or migration of a legacy
 *    plaintext wallet) the raw secret is kept, AES-GCM encrypted under a
 *    non-extractable wrapping key, so the user can still reveal/copy/split
 *    it for backup. Stolen storage (disk image, sync'd profile, a storage-
 *    reading extension) is useless without the non-extractable key.
 *
 *  - "locked": once the user confirms their backup, the seed is imported as
 *    a NON-EXTRACTABLE WebCrypto Ed25519 signing key and the encrypted
 *    secret is deleted. From then on no code on this origin — including an
 *    XSS payload — can read the private key; it can at most request
 *    signatures while it is running, which is the same capability any
 *    extension wallet's content-script bridge has.
 *
 *  - "locked-fallback": on browsers without WebCrypto Ed25519 the seed
 *    cannot be imported as a non-extractable key, so the encrypted secret
 *    is retained and signing happens in-worker. This is WEAKER than
 *    "locked": the wrapping key is non-extractable, but the seed is still
 *    recoverable by code running in this worker (e.g. an XSS payload that
 *    reaches the worker). The UI must disclose this distinction rather than
 *    presenting it as equivalent to "locked".
 *
 * The raw secret, when it exists at all, only ever lives in this worker's
 * heap; the page talks to it through the narrow RPC below.
 *
 * Persistence note (issue #259): the non-extractable CryptoKey is persisted
 * by structured-cloning it into IndexedDB and reloaded by init() on the next
 * session. Per the WebCrypto spec, structured clone of a CryptoKey preserves
 * its extractable flag and usages, so the "can't be exported after backup"
 * guarantee survives a restart. This round-trip is only defined for keys
 * created with extractable=false in a secure context; if a browser ever
 * failed to restore the key, init() would surface it as a load error rather
 * than silently downgrading to an exportable key.
 */
import { Keypair, StrKey, TransactionBuilder } from '@stellar/stellar-sdk';
import { assertTxMatchesPurpose } from './txPurpose.js';

const CONTRACT_ID = import.meta.env.VITE_ORACLE_CONTRACT_ID || '';
const DB = 'arbiter-wallet';
const STORE = 'keys';
const PKCS8_ED25519_PREFIX = Uint8Array.from([
  0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20,
]);

let rec = null; // { address, state, wrapKey?, iv?, ct?, signKey? }
let keypair = null; // only while pending-backup, or on browsers without WebCrypto Ed25519

// Memoize the open() promise so repeated load/save/wipe calls reuse a single
// connection instead of leaking one per RPC (issue #512). A single long-lived
// connection also avoids blocking future onupgradeneeded version bumps.
let dbPromise = null;
function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const open = indexedDB.open(DB, 1);
      open.onupgradeneeded = () => open.result.createObjectStore(STORE);
      open.onerror = () => {
        dbPromise = null;
        reject(open.error);
      };
      open.onsuccess = () => resolve(open.result);
    });
  }
  return dbPromise;
}

async function idb(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
const load = () => idb('readonly', (s) => s.get('wallet'));
const save = (value) => idb('readwrite', (s) => s.put(value, 'wallet'));
const wipe = () => idb('readwrite', (s) => s.delete('wallet'));

async function ed25519Supported() {
  try {
    await crypto.subtle.generateKey({ name: 'Ed25519' }, false, ['sign']);
    return true;
  } catch {
    return false;
  }
}

async function encryptSecret(secret) {
  const wrapKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, wrapKey, new TextEncoder().encode(secret));
  return { wrapKey, iv, ct };
}

async function decryptSecret(r) {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: r.iv }, r.wrapKey, r.ct);
  return new TextDecoder().decode(pt);
}

async function init({ legacySecret }) {
  rec = await load();
  if (!rec) {
    const kp = legacySecret ? Keypair.fromSecret(legacySecret) : Keypair.random();
    rec = { address: kp.publicKey(), state: 'pending-backup', ...(await encryptSecret(kp.secret())) };
    await save(rec);
  }
  if (rec.state === 'pending-backup') keypair = Keypair.fromSecret(await decryptSecret(rec));
  return { address: rec.address, state: rec.state };
}

async function lock() {
  if (!rec || rec.state !== 'pending-backup') return { state: rec?.state };
  if (!(await ed25519Supported())) {
    // No WebCrypto Ed25519 (older Safari/Firefox): keep the encrypted secret
    // and in-worker signing, but still refuse further exports. This is
    // weaker than "locked" — the seed remains recoverable by code in this
    // worker — so report it distinctly for the UI to disclose.
    rec = { ...rec, state: 'locked-fallback' };
  } else {
    const seed = StrKey.decodeEd25519SecretSeed(keypair.secret());
    const pkcs8 = new Uint8Array(PKCS8_ED25519_PREFIX.length + seed.length);
    pkcs8.set(PKCS8_ED25519_PREFIX);
    pkcs8.set(seed, PKCS8_ED25519_PREFIX.length);
    const signKey = await crypto.subtle.importKey('pkcs8', pkcs8, { name: 'Ed25519' }, false, ['sign']);
    pkcs8.fill(0);
    rec = { address: rec.address, state: 'locked', signKey };
    keypair = null;
  }
  await save(rec);
  return { state: rec.state };
}

async function sign({ xdr, networkPassphrase, purpose }) {
  const tx = TransactionBuilder.fromXDR(xdr, networkPassphrase);
  // Issue #601: the XDR comes from the backend, so refuse anything whose
  // operations don't match what this caller says the transaction is for.
  assertTxMatchesPurpose(tx, { purpose, address: rec.address, contractId: CONTRACT_ID });
  if (rec.state === 'locked') {
    const sig = new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, rec.signKey, tx.hash()));
    tx.addSignature(rec.address, btoa(String.fromCharCode(...sig)));
  } else {
    if (!keypair) keypair = Keypair.fromSecret(await decryptSecret(rec));
    tx.sign(keypair);
  }
  return { signedTxXdr: tx.toXDR() };
}

const handlers = {
  init,
  lock,
  sign,
  exportSecret: () => (rec?.state === 'pending-backup' && keypair ? keypair.secret() : null),
  clear: async () => {
    rec = null;
    keypair = null;
    await wipe();
  },
};

self.onmessage = async ({ data: { id, op, args } }) => {
  try {
    self.postMessage({ id, result: await handlers[op](args || {}) });
  } catch (err) {
    self.postMessage({ id, error: err.message });
  }
};
