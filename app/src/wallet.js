import { StellarWalletsKit, Networks } from '@creit.tech/stellar-wallets-kit';
import { FreighterModule } from '@creit.tech/stellar-wallets-kit/modules/freighter';
import { LobstrModule } from '@creit.tech/stellar-wallets-kit/modules/lobstr';
import { xBullModule } from '@creit.tech/stellar-wallets-kit/modules/xbull';
import { HanaModule } from '@creit.tech/stellar-wallets-kit/modules/hana';
import { AlbedoModule } from '@creit.tech/stellar-wallets-kit/modules/albedo';
import { HotWalletModule } from '@creit.tech/stellar-wallets-kit/modules/hotwallet';
import { LedgerModule } from '@creit.tech/stellar-wallets-kit/modules/ledger';
import { openSecureLocalWallet } from './localWallet.js';
import { onLocaleChange } from './i18n.js';
import { networkMismatchMessage, walletNetworkPassphrase } from './networkCheck.js';

// Shared wallet-connect setup for the worker console (main.js) and the buyer
// dashboard (dashboard.js) — see issue #19. Both pages need the exact same
// StellarWalletsKit module list and the same connect/quick-start button
// wiring; keeping one copy here means a future adapter add/remove or a
// busy-guard fix can't silently drift between the two pages the way the two
// hand-copied versions already had.

// Hand-picked, not allowAllModules(): explicit about which wallets we
// support (matching the original spec's list) rather than automatically
// inheriting whatever the kit adds in a future version — including
// hardware-wallet adapters (Trezor/Ledger) that pull in a large, more
// security-sensitive dependency tree we have no use for. See the README
// for the concrete CVE this sidesteps.
//
// LedgerModule is the one deliberate exception (issue #75): it is added
// explicitly by name rather than via allowAllModules(), so the Trezor
// adapters and their protobufjs dependency tree stay excluded. Ledger's
// browser integration is WebUSB/WebHID against the device directly (the
// kit's Ledger module), not a deep link into the Ledger Live companion
// app. Before merging, re-run round 5's audit process: grep the built
// bundle for `trezor`/`protobuf` and run `npm audit --audit-level=high`,
// confirming the critical/high count stays at zero.
//
// stellar-wallets-kit v2 (issue #200) is a static singleton: init() once and
// hand back the class itself, which exposes the same setWallet/getAddress/
// signTransaction surface the rest of the app already calls on `kit`.
export function createWalletKit() {
  StellarWalletsKit.init({
    network: Networks.TESTNET,
    modules: [new FreighterModule(), new LobstrModule(), new xBullModule(), new HanaModule(), new AlbedoModule(), new HotWalletModule(), new LedgerModule()],
  });
  return StellarWalletsKit;
}

/**
 * Wires the "Connect wallet" / "Quick start" button pair against `kit`.
 *
 * Implements the busy-guard pattern both pages already relied on: a user
 * clicking both connect options in quick succession could otherwise let
 * whichever resolves last silently overwrite the other's in-flight
 * activation, so both buttons are disabled the instant either one starts,
 * and only re-enabled once activation settles (success or failure).
 *
 * `onActivated(wallet, address, { quickStart })` is awaited once a wallet is
 * selected (extension) or created (quick-start) — `quickStart` is the hook
 * the two pages need to differ on (main.js shows its backup/reveal panel
 * only for the local quick-start wallet; dashboard.js has no such panel and
 * can ignore the flag).
 *
 * `onError(message)` receives a human-readable failure message (connect
 * cancelled/failed, quick start failed, or `onActivated` itself throwing) —
 * typically the page's own `log()` function.
 */
// #679: blocking inline message next to the connect button, shared by both
// pages (no page markup needed). An empty message clears it.
export function clearConnectAlert(container) {
  container?.querySelector?.('.connect-network-alert')?.remove();
}

function showConnectAlert(connectButton, message, alertContainer) {
  const container = alertContainer || connectButton?.parentElement;
  if (!container) return;
  if (!message) {
    clearConnectAlert(container);
    return;
  }
  let alertEl = container.querySelector('.connect-network-alert');
  if (!alertEl) {
    alertEl = document.createElement('p');
    alertEl.className = 'connect-network-alert warning small';
    alertEl.setAttribute('role', 'alert');
    if (alertContainer) container.append(alertEl);
    else connectButton.insertAdjacentElement('afterend', alertEl);
  }
  alertEl.textContent = message;
}

export function wireConnectButtons({ kit, connectButton, quickStartButton, alertContainer, onActivated, onError, onNetworkMismatch }) {
  let activeMismatchNetwork = null;
  onLocaleChange(() => {
    if (!activeMismatchNetwork) return;
    const msg = networkMismatchMessage(activeMismatchNetwork);
    if (msg) showConnectAlert(connectButton, msg, alertContainer);
  });
  function setBusy(busy) {
    if (connectButton) connectButton.disabled = busy;
    if (quickStartButton) quickStartButton.disabled = busy;
  }

  connectButton.addEventListener('click', async () => {
    setBusy(true);
    try {
      // v2's authModal() selects the wallet and resolves with its address,
      // rejecting if the user closes the modal.
      const { address } = await kit.authModal();
      // #679: stop before activating a wallet that's on the wrong network.
      const actualNetwork = await walletNetworkPassphrase(kit);
      const mismatch = networkMismatchMessage(actualNetwork);
      if (mismatch) {
        activeMismatchNetwork = actualNetwork;
        showConnectAlert(connectButton, mismatch, alertContainer);
        onError?.(mismatch);
        onNetworkMismatch?.(mismatch);
        return;
      }
      activeMismatchNetwork = null;
      showConnectAlert(connectButton, '', alertContainer);
      await onActivated(kit, address, { quickStart: false });
    } catch (err) {
      onError?.(`Wallet connect failed: ${err.message}`);
    } finally {
      setBusy(false);
    }
  });

  if (quickStartButton) {
    quickStartButton.addEventListener('click', async () => {
      setBusy(true);
      try {
        const localWallet = await openSecureLocalWallet();
        const { address } = await localWallet.getAddress();
        activeMismatchNetwork = null;
        showConnectAlert(connectButton, '', alertContainer);
        await onActivated(localWallet, address, { quickStart: true });
        setBusy(false);
      } catch (err) {
        setBusy(false);
        onError?.(`Quick start failed: ${err.message}`);
      }
    });
  }
}
