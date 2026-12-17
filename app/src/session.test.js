import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The wallets-kit import pulls in DOM/wallet-adapter code that is not needed
// here; only `Networks.TESTNET` is read by session.js.
vi.mock("@creit.tech/stellar-wallets-kit", () => ({
  Networks: { TESTNET: "Test SDF Network ; September 2015" },
}));

const { ensureSession } = await import("./session.js");

const ADDRESS = "GABCDEF";
const MINUTE = 60_000;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** Fetch stub answering the two-step challenge/sign handshake. */
function handshakeFetch({ challenge = json({ xdr: "CHALLENGE_XDR" }), session = json({ token: "tok-new", expiresAt: 0 }) } = {}) {
  return vi.fn(async (url) => {
    if (String(url).endsWith("/session/challenge")) return challenge;
    return session;
  });
}

function makeWallet(signedTxXdr = "SIGNED_XDR") {
  return {
    signTransaction: vi.fn(async () => ({ signedTxXdr })),
  };
}

function baseArgs(overrides = {}) {
  return {
    address: ADDRESS,
    activeWallet: makeWallet(),
    sessionToken: undefined,
    sessionExpiresAt: undefined,
    onSession: vi.fn(),
    log: vi.fn(),
    ...overrides,
  };
}

describe("ensureSession (#615)", () => {
  let fetchMock;

  beforeEach(() => {
    fetchMock = handshakeFetch();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  describe("token reuse", () => {
    it("returns the cached token with no request when more than 60s remain", async () => {
      vi.useFakeTimers({ now: 1_000_000 });
      const args = baseArgs({
        sessionToken: "tok-cached",
        sessionExpiresAt: 1_000_000 + 5 * MINUTE,
      });

      await expect(ensureSession(args)).resolves.toBe("tok-cached");
      expect(fetchMock).not.toHaveBeenCalled();
      expect(args.activeWallet.signTransaction).not.toHaveBeenCalled();
      expect(args.onSession).not.toHaveBeenCalled();
    });

    it("refreshes when fewer than 60s remain", async () => {
      vi.useFakeTimers({ now: 1_000_000 });
      const args = baseArgs({
        sessionToken: "tok-stale",
        sessionExpiresAt: 1_000_000 + 30_000,
      });

      await expect(ensureSession(args)).resolves.toBe("tok-new");
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("refreshes at exactly the 60s margin (boundary is strict)", async () => {
      vi.useFakeTimers({ now: 1_000_000 });
      const args = baseArgs({
        sessionToken: "tok-edge",
        sessionExpiresAt: 1_000_000 + MINUTE,
      });

      await expect(ensureSession(args)).resolves.toBe("tok-new");
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("refreshes when there is no cached token even if expiry is in the future", async () => {
      vi.useFakeTimers({ now: 1_000_000 });
      const args = baseArgs({ sessionExpiresAt: 1_000_000 + 10 * MINUTE });

      await expect(ensureSession(args)).resolves.toBe("tok-new");
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });

  describe("no wallet", () => {
    it("throws before any request when no wallet is connected", async () => {
      const args = baseArgs({ activeWallet: null });

      await expect(ensureSession(args)).rejects.toThrow(/No wallet connected/);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(args.log).not.toHaveBeenCalled();
      expect(args.onSession).not.toHaveBeenCalled();
    });
  });

  describe("challenge/sign flow", () => {
    it("uses the workers route by default", async () => {
      await ensureSession(baseArgs());

      const urls = fetchMock.mock.calls.map(([url]) => String(url));
      expect(urls[0]).toMatch(new RegExp(`/workers/${ADDRESS}/session/challenge$`));
      expect(urls[1]).toMatch(new RegExp(`/workers/${ADDRESS}/session$`));
    });

    it("uses the /payers/ prefix when role is 'payers'", async () => {
      await ensureSession(baseArgs({ role: "payers" }));

      const urls = fetchMock.mock.calls.map(([url]) => String(url));
      expect(urls[0]).toMatch(new RegExp(`/payers/${ADDRESS}/session/challenge$`));
      expect(urls[1]).toMatch(new RegExp(`/payers/${ADDRESS}/session$`));
      expect(urls.some((u) => u.includes("/workers/"))).toBe(false);
    });

    it("POSTs the challenge, signs the returned xdr, and posts signedXdr to /session", async () => {
      const args = baseArgs({ activeWallet: makeWallet("WALLET_SIGNED") });

      await ensureSession(args);

      expect(fetchMock.mock.calls[0][1]).toEqual({ method: "POST" });
      expect(args.activeWallet.signTransaction).toHaveBeenCalledWith("CHALLENGE_XDR", {
        address: ADDRESS,
        networkPassphrase: "Test SDF Network ; September 2015",
      });

      const [, sessionInit] = fetchMock.mock.calls[1];
      expect(sessionInit.method).toBe("POST");
      expect(sessionInit.headers).toEqual({ "Content-Type": "application/json" });
      expect(JSON.parse(sessionInit.body)).toEqual({ signedXdr: "WALLET_SIGNED" });
    });

    it("calls onSession once with the new token and expiry, and returns the token", async () => {
      fetchMock = handshakeFetch({
        session: json({ token: "tok-42", expiresAt: 9_999 }),
      });
      vi.stubGlobal("fetch", fetchMock);
      const args = baseArgs();

      await expect(ensureSession(args)).resolves.toBe("tok-42");
      expect(args.onSession).toHaveBeenCalledTimes(1);
      expect(args.onSession).toHaveBeenCalledWith({ token: "tok-42", expiresAt: 9_999 });
    });

    it("logs the proving and established messages, with caller overrides", async () => {
      const args = baseArgs({
        provingMessage: "PROVING",
        establishedMessage: "ESTABLISHED",
      });

      await ensureSession(args);

      expect(args.log.mock.calls).toEqual([["PROVING"], ["ESTABLISHED"]]);
    });
  });

  describe("error paths", () => {
    it("surfaces the backend error text when the challenge request fails", async () => {
      vi.stubGlobal(
        "fetch",
        handshakeFetch({ challenge: json({ error: "address not registered" }, 404) }),
      );
      const args = baseArgs();

      await expect(ensureSession(args)).rejects.toThrow("address not registered");
      expect(args.activeWallet.signTransaction).not.toHaveBeenCalled();
      expect(args.onSession).not.toHaveBeenCalled();
    });

    it("falls back to a generic message when the challenge error has no error field", async () => {
      vi.stubGlobal("fetch", handshakeFetch({ challenge: json({}, 500) }));

      await expect(ensureSession(baseArgs())).rejects.toThrow(
        "failed to get session challenge",
      );
    });

    it("surfaces the backend error text when establishing the session fails", async () => {
      vi.stubGlobal(
        "fetch",
        handshakeFetch({ session: json({ error: "bad signature" }, 401) }),
      );
      const args = baseArgs();

      await expect(ensureSession(args)).rejects.toThrow("bad signature");
      expect(args.onSession).not.toHaveBeenCalled();
    });

    it("falls back to a generic message when the session error has no error field", async () => {
      vi.stubGlobal("fetch", handshakeFetch({ session: json({}, 500) }));

      await expect(ensureSession(baseArgs())).rejects.toThrow(
        "failed to establish session",
      );
    });

    // Known gap: a non-JSON error body (e.g. a proxy HTML 502) makes
    // `res.json()` throw a SyntaxError instead of a readable message.
    // Expected to flip to a normal failure once the related fix lands.
    it.fails("gives a readable error when the challenge error body is not JSON", async () => {
      vi.stubGlobal(
        "fetch",
        handshakeFetch({ challenge: new Response("<html>502 Bad Gateway</html>", { status: 502 }) }),
      );

      await expect(ensureSession(baseArgs())).rejects.toThrow(
        /failed to get session challenge/,
      );
    });
  });
});
