import { MOOP_CONFIG } from "./config.js";
import { BrowserProvider, getAddress } from "./vendor/ethereum-and-cid.js";

const { chainId, tokenAddress, decimals, minimumTokens } = MOOP_CONFIG;
const tokenUnit = 10n ** BigInt(decimals);
const minimumBalance = minimumTokens * tokenUnit;
const walletReadDeadline = 8_000;

async function readProvider(provider, options) {
  let timeout;
  try {
    return await Promise.race([
      provider.request(options),
      new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error("The wallet did not respond in time.")), walletReadDeadline);
      })
    ]);
  } finally {
    clearTimeout(timeout);
  }
}

/* START: Read-only wallet and MOOP checks */
function selectedAddress(accounts) {
  const address = Array.isArray(accounts) ? accounts[0] : null;
  if (typeof address !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(address)) return null;
  return getAddress(address.toLowerCase());
}

const mainnet = `0x${chainId.toString(16)}`;

function networkId(value) {
  return typeof value === "string" && /^0x(?:0|[1-9a-f][0-9a-f]{0,63})$/i.test(value) ? value.toLowerCase() : null;
}

async function readWalletIdentity(provider) {
  const [accounts, network] = await Promise.all([
    readProvider(provider, { method: "eth_accounts" }),
    readProvider(provider, { method: "eth_chainId" }).catch(() => null)
  ]);
  return { address: selectedAddress(accounts), network: networkId(network) };
}

async function readMoopContract(provider, data) {
  const result = await readProvider(provider, {
    method: "eth_call",
    params: [{ to: tokenAddress, data }, "latest"]
  });
  if (typeof result !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(result)) {
    throw new Error("The MOOP contract returned an invalid response.");
  }
  return BigInt(result);
}

async function readMoopBalance(provider, address) {
  const actualDecimals = await readMoopContract(provider, "0x313ce567");
  if (actualDecimals !== BigInt(decimals)) throw new Error("Unexpected MOOP token decimals.");

  const encodedAddress = address.slice(2).toLowerCase().padStart(64, "0");
  return readMoopContract(provider, `0x70a08231${encodedAddress}`);
}

export function formatMoopBalance(balance) {
  const whole = balance / tokenUnit;
  const fraction = (balance % tokenUnit).toString().padStart(decimals, "0");
  const displayedFraction = fraction.slice(0, 6).replace(/0+$/, "");
  return displayedFraction ? `${whole}.${displayedFraction}` : String(whole);
}

function balanceState(balance) {
  return { balance, status: balance >= minimumBalance ? "eligible" : "ineligible" };
}

async function lookupWalletEns(provider, address) {
  // ethers checks that the reverse record resolves forward to this address.
  const browserProvider = new BrowserProvider(provider);
  browserProvider.disableCcipRead = true;
  return browserProvider.lookupAddress(address);
}
/* END: Read-only wallet and MOOP checks */

/* START: Wallet session and signing preflight */
export function createWalletSession(initialProvider, onChange, lookupEns = lookupWalletEns) {
  let provider = initialProvider;
  // Reviews track identity changes. The epoch also guards reads interrupted by provider events.
  let revision = 0;
  let epoch = 0;
  let disconnectedLocally = false;
  let watchers = [];
  let walletBinding;
  let started = false;
  let reading = null;
  let prompting = null;
  let rerun = false;
  let network = null;
  let state = { address: null, ens: null, balance: null, network: null, status: "disconnected", connection: "disconnected", refreshing: false };

  function publish(changes) {
    state = { ...state, ...changes };
    onChange(state);
  }

  function reset(status, connection = status, address = null) {
    network = null;
    publish({ address, ens: null, balance: null, network, status, connection, refreshing: false });
  }

  function invalidate() {
    revision += 1;
    epoch += 1;
    rerun = false;
  }

  async function resolveEns(activeProvider, address, expectedRevision) {
    try {
      const name = await lookupEns(activeProvider, address);
      if (expectedRevision === revision && state.address === address && name) {
        publish({ ens: name });
      }
    } catch {
      // ENS is optional. The wallet address remains visible when lookup fails.
    }
  }

  function assertRevision(expectedRevision, address) {
    if (expectedRevision !== revision || !address || state.address !== address) {
      throw new Error("Your wallet account or network changed. Review the request again.");
    }
  }

  function observeIdentity(identity) {
    const { address } = identity;
    const nextNetwork = address ? identity.network : null;
    const changed = address !== state.address || nextNetwork !== network;
    if (changed) revision += 1;
    network = nextNetwork;
    if (!address) {
      reset("disconnected");
      return;
    }
    if (network !== mainnet) {
      publish({ address, ens: null, balance: null, network, status: network ? "wrongNetwork" : "checkFailed", connection: "connected" });
      return;
    }
    publish({ address, network, connection: "connected", ...(changed ? { ens: null, balance: null, status: "checking" } : {}) });
    if (changed) void resolveEns(provider, address, revision);
  }

  async function confirmIdentity(snapshot) {
    assertRevision(snapshot.revision, snapshot.address);
    let identity;
    try { identity = await readWalletIdentity(provider); }
    catch { throw new Error("Could not confirm the selected wallet and network. Check your wallet and try again."); }
    assertRevision(snapshot.revision, snapshot.address);
    if (identity.address !== snapshot.address || identity.network !== mainnet) {
      invalidate();
      observeIdentity(identity);
      if (reading || prompting) rerun = true;
      else if (identity.address && identity.network === mainnet) void refresh();
      throw new Error("Your wallet account or network changed. Review the request again.");
    }
  }

  function refresh() {
    if (disconnectedLocally) return;
    if (prompting) return prompting.promise;
    if (reading) {
      if (reading.epoch !== epoch) rerun = true;
      return reading.promise;
    }
    if (!provider) {
      reset("unavailable");
      return;
    }
    const activeProvider = provider;
    // Wallet popups can return focus before or after reporting an authorization outcome.
    const showAuthorizationStatus = ["connectionDeclined", "connectionPending"].includes(state.connection);
    const read = { epoch };
    reading = read;
    rerun = false;
    const current = () => read.epoch === epoch && reading === read;
    publish(state.address || showAuthorizationStatus ? { refreshing: true } :
      { status: "checking", connection: "checking", refreshing: true });
    read.promise = (async () => {
      try {
        const identity = await readWalletIdentity(activeProvider);
        if (!current()) return;
        if (!identity.address && showAuthorizationStatus) return;
        observeIdentity(identity);
        if (!identity.address || identity.network !== mainnet) return;
        let balance;
        try { balance = await readMoopBalance(activeProvider, identity.address); }
        catch {
          if (current()) publish({ balance: null, status: "checkFailed" });
          return;
        }
        if (!current()) return;
        const latest = await readWalletIdentity(activeProvider);
        if (!current()) return;
        if (latest.address !== identity.address || latest.network !== identity.network) {
          observeIdentity(latest);
          if (latest.address && latest.network === mainnet) publish({ status: "checkFailed" });
          return;
        }
        publish(balanceState(balance));
      } catch {
        if (!current()) return;
        if (showAuthorizationStatus && !state.address) return;
        invalidate();
        reset("connectionFailed");
      } finally {
        if (reading === read) {
          reading = null;
          if (read.epoch === epoch && state.refreshing) publish({ refreshing: false });
          if (rerun && !prompting && !disconnectedLocally) {
            rerun = false;
            await refresh();
          }
        }
      }
    })();
    return read.promise;
  }

  function connect() {
    if (!provider) return;
    if (prompting) return prompting.promise;
    disconnectedLocally = false;
    invalidate();
    const activeProvider = provider;
    const operation = { epoch };
    prompting = operation;
    reset("connecting");
    operation.promise = (async () => {
      let succeeded = false;
      try {
        const accounts = await readProvider(activeProvider, { method: "eth_accounts" });
        if (prompting !== operation || disconnectedLocally) return;
        if (!selectedAddress(accounts) && epoch === operation.epoch) {
          await activeProvider.request({ method: "eth_requestAccounts" });
        }
        succeeded = true;
      } catch (error) {
        if (prompting === operation && !disconnectedLocally && epoch === operation.epoch) {
          reset(error?.code === 4001 ? "connectionDeclined" :
            error?.code === -32002 ? "connectionPending" : "connectionFailed");
        }
      } finally {
        if (prompting === operation) {
          prompting = null;
          if ((succeeded && !operation.disconnected) || rerun) await refresh();
        }
      }
    })();
    return operation.promise;
  }

  async function checkForSigning(snapshot) {
    await confirmIdentity(snapshot);
    let balance;
    try {
      balance = await readMoopBalance(provider, snapshot.address);
    } catch {
      assertRevision(snapshot.revision, snapshot.address);
      publish({ balance: null, status: "checkFailed" });
      throw new Error("The MOOP balance could not be rechecked. Check your wallet and try again.");
    }
    await confirmIdentity(snapshot);
    assertRevision(snapshot.revision, snapshot.address);
    const checked = balanceState(balance);
    publish(checked);
    if (checked.status !== "eligible") {
      throw new Error("Your wallet needs at least 1 MOOP to sign a pin request.");
    }
    return { balance: String(balance), ens: state.ens };
  }

  function bindProvider() {
    if (typeof provider?.on !== "function") return;
    const boundProvider = provider;
    const binding = walletBinding = {};
    function recheck(connection, address) {
      if (disconnectedLocally) return;
      invalidate();
      if (prompting) {
        rerun = true;
        return;
      }
      reset(connection === "disconnected" ? "disconnected" : "checking", connection, address);
      if (connection !== "disconnected") void refresh();
    }
    const events = {
      accountsChanged(accounts) {
        const address = selectedAddress(accounts);
        if (address !== state.address) recheck(address ? "checking" : "disconnected");
      },
      chainChanged(chain) {
        if (!network || networkId(chain) !== network) recheck(state.address ? "connected" : "checking", state.address);
      },
      connect: () => void refresh(),
      disconnect() {
        invalidate();
        if (prompting) prompting.disconnected = true;
        reset("disconnected");
      }
    };
    watchers = Object.entries(events).map(([event, handler]) => {
      const listener = (...args) => { if (walletBinding === binding) handler(...args); };
      boundProvider.on(event, listener);
      return () => boundProvider.removeListener?.(event, listener);
    });
  }

  return {
    start() {
      if (started) return reading?.promise ?? prompting?.promise;
      started = true;
      bindProvider();
      return refresh();
    },
    setProvider(nextProvider, { activate = true } = {}) {
      if (nextProvider === provider) return;
      watchers.forEach((remove) => remove());
      watchers = [];
      walletBinding = null;
      provider = nextProvider;
      reading = prompting = null;
      if (activate) disconnectedLocally = false;
      invalidate();
      reset("disconnected");
      if (started) {
        bindProvider();
        void refresh();
      }
    },
    provider: () => provider,
    current: () => state,
    connect,
    refresh,
    disconnectLocally() {
      disconnectedLocally = true;
      invalidate();
      reset("disconnected");
    },
    snapshot: () => ({ revision, address: state.address }),
    checkForSigning,
    confirmIdentity,
    assertCurrent: (snapshot) => assertRevision(snapshot.revision, snapshot.address)
  };
}
/* END: Wallet session and signing preflight */

/* START: Injected wallet discovery */
export function discoverWalletProviders(target, onProviders) {
  const known = new Map();
  let pending = false;
  function add(provider, name, rdns, legacyHint) {
    if (typeof provider?.request !== "function") return;
    const existing = known.get(provider);
    if ((!existing && known.size >= 16) || existing?.announced || (existing && rdns === undefined)) return;
    const label = typeof name === "string" ? name.trim().replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, "").slice(0, 60) : "";
    const legacy = legacyHint ?? existing?.legacy ?? (provider.isBraveWallet ? "legacy:brave" :
      provider.isMetaMask ? "legacy:metamask" : null);
    const domain = typeof rdns === "string" && rdns.length <= 253 &&
      /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(rdns) ? rdns.toLowerCase() : null;
    known.set(provider, { provider, name: label || existing?.name || "Browser wallet",
      key: domain ? `rdns:${domain}` : legacy, legacy, announced: rdns !== undefined });
    if (pending) return;
    pending = true;
    queueMicrotask(() => {
      pending = false;
      onProviders([...known.values()]);
    });
  }
  function readLegacyProviders() {
    const nativeBrave = target.braveEthereum;
    const hasNativeBrave = typeof nativeBrave?.request === "function";
    if (hasNativeBrave) add(nativeBrave, "Brave Wallet", undefined, "legacy:brave");
    const injected = target.ethereum;
    const providers = Array.isArray(injected?.providers) && injected.providers.length ? injected.providers : [injected];
    for (const provider of providers) {
      if (hasNativeBrave && provider?.isBraveWallet) continue;
      add(provider, provider?.isBraveWallet ? "Brave Wallet" : provider?.isMetaMask ? "MetaMask" : "Browser wallet");
    }
  }
  target.addEventListener("eip6963:announceProvider", ({ detail }) => {
    add(detail?.provider, detail?.info?.name, detail?.info?.rdns ?? null);
  });
  function scan() {
    target.dispatchEvent(new Event("eip6963:requestProvider"));
    readLegacyProviders();
  }
  scan();
  target.addEventListener("ethereum#initialized", readLegacyProviders);
  target.addEventListener("load", scan, { once: true });
  return scan;
}
/* END: Injected wallet discovery */
