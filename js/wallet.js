import { MOOP_CONFIG } from "./config.js";
/* WALLET ONLY */
import { BrowserProvider, getAddress, TypedDataEncoder, verifyTypedData } from "./vendor/ethereum-and-cid.js";
/* END WALLET ONLY */

const { decimals } = MOOP_CONFIG;
const tokenUnit = 10n ** BigInt(decimals);
/* WALLET ONLY */
const { chainId, tokenAddress, minimumTokens } = MOOP_CONFIG;
const minimumBalance = minimumTokens * tokenUnit;
const walletReadDeadline = 8_000;

async function readProvider(provider, options, deadline = walletReadDeadline, signal) {
  let timeout, abort;
  try {
    signal?.throwIfAborted();
    return await Promise.race([
      new Promise((_, reject) => {
        abort = () => reject(new Error("Wallet selection changed."));
        signal?.addEventListener("abort", abort, { once: true });
        timeout = setTimeout(() => reject(new Error("The wallet did not respond in time.")), deadline);
      }),
      provider.request(options)
    ]);
  } finally {
    if (abort) signal?.removeEventListener("abort", abort);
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
/* END WALLET ONLY */

export function formatMoopBalance(balance) {
  const whole = balance / tokenUnit;
  const fraction = (balance % tokenUnit).toString().padStart(decimals, "0");
  const displayedFraction = fraction.slice(0, 6).replace(/0+$/, "");
  return displayedFraction ? `${whole}.${displayedFraction}` : String(whole);
}

/* WALLET ONLY */
// A balance observation alone never authenticates an address. Use a distinct
// EIP-712 purpose, fresh challenge and origin, separate from both request types.
export const accessDomain = Object.freeze({ name: "PinHive MOOP Access", version: "1", chainId });
export const accessTypes = Object.freeze({ MoopAccess: Object.freeze([
  { name: "purpose", type: "string" }, { name: "origin", type: "string" },
  { name: "account", type: "address" }, { name: "token", type: "address" },
  { name: "nonce", type: "bytes32" }, { name: "expiresAt", type: "uint256" }
].map(Object.freeze)) });
// Connect imports accessLifetime for operation-specific challenges and review.
export const accessLifetime = 5 * 60_000;
const walletPromptDeadline = 5 * 60_000;
export const websiteAccessLifetime = 8 * 60 * 60_000;

async function lookupWalletEns(provider, address) {
  // ethers checks that the reverse record resolves forward to this address.
  const browserProvider = new BrowserProvider(provider);
  browserProvider.disableCcipRead = true;
  return browserProvider.lookupAddress(address);
}
/* END: Read-only wallet and MOOP checks */

/* START: Wallet session and signing preflight */
export function createWalletSession(initialProvider, onChange, lookupEns = lookupWalletEns, {
  origin = globalThis.location?.origin, now = Date.now, monotonic = () => performance.now()
} = {}) {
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
  let grant, expiryTimer, verification, proofController;
  let state = { address: null, ens: null, balance: null, network: null, status: "disconnected", connection: "disconnected", refreshing: false };

  function publish(changes) {
    if (changes.status && changes.status !== "eligible") {
      clearTimeout(expiryTimer);
      grant = undefined;
    }
    state = Object.freeze({ ...state, ...changes });
    onChange(state);
  }

  function fresh(record) {
    const wall = now() - record.start;
    const elapsed = monotonic() - record.tick;
    return record.revision === revision && wall >= 0 && elapsed >= 0 &&
      wall < websiteAccessLifetime && elapsed < websiteAccessLifetime && now() < record.end;
  }

  function hasAccess() {
    if (!grant) return false;
    if (fresh(grant) && state.status === "eligible" && state.network === mainnet &&
        state.address === grant.address && state.balance >= minimumBalance) return true;
    publish({ balance: null, status: "expired" });
    return false;
  }

  function publishBalance(balance) {
    if (balance < minimumBalance) publish({ balance, status: "ineligible" });
    else if (!grant) publish({ balance, status: "ready" });
    else if (hasAccess()) publish({ balance, status: "eligible" });
  }

  function reset(status, connection = status, address = null) {
    network = null;
    publish({ address, ens: null, balance: null, network, status, connection, refreshing: false });
  }

  function invalidate() {
    proofController?.abort();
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
    catch {
      assertRevision(snapshot.revision, snapshot.address);
      publish({ balance: null, status: "checkFailed" });
      throw new Error("Could not confirm the selected wallet and network. Check your wallet and try again.");
    }
    assertRevision(snapshot.revision, snapshot.address);
    if (identity.address !== snapshot.address || identity.network !== mainnet) {
      invalidate();
      observeIdentity(identity);
      if (reading || prompting) rerun = true;
      else if (identity.address && identity.network === mainnet) void refresh();
      throw new Error("Your wallet account or network changed. Review the request again.");
    }
  }

  function refresh({ authorizedAddress, returning = false } = {}) {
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
    const read = { epoch, authorizedAddress };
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
        // Focus may return just after a declined signature. Keep the recovery step
        // if the same account is still eligible, without restoring access.
        if (returning && balance >= minimumBalance && ["declined", "signatureFailed"].includes(state.status)) {
          publish({ balance });
        } else publishBalance(balance);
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
    const operation = { epoch, controller: new AbortController() };
    prompting = operation;
    reset("connecting");
    operation.promise = (async () => {
      let authorized;
      try {
        let accounts = await readProvider(activeProvider, { method: "eth_accounts" });
        if (prompting !== operation || disconnectedLocally) return;
        if (!selectedAddress(accounts) && epoch === operation.epoch) {
          operation.requested = true;
          accounts = await readProvider(activeProvider, { method: "eth_requestAccounts" }, walletPromptDeadline, operation.controller.signal);
        }
        authorized = selectedAddress(accounts);
        if (!authorized) throw Error("No account selected.");
      } catch (error) {
        if (prompting === operation && !disconnectedLocally && epoch === operation.epoch) {
          reset(error?.code === 4001 ? "connectionDeclined" :
            error?.code === -32002 ? "connectionPending" : "connectionFailed");
        }
      } finally {
        if (prompting === operation) {
          prompting = null;
          if ((authorized && !operation.disconnected) || rerun) await refresh({ authorizedAddress: authorized });
        }
      }
      // Only continue with the account this connection actually authorized.
      return Boolean(authorized) && authorized === state.address && operation.epoch === epoch &&
        (!operation.announced || operation.announced === authorized) && state.status === "ready";
    })();
    return operation.promise;
  }

  async function proveOwnership() {
    if (!provider || !origin ||
        !/^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)(:|$))/.test(origin)) {
      throw new Error("Use an Ethereum wallet on a secure PinHive page to verify MOOP Access.");
    }
    const connected = state.connection === "connected";
    if (!connected && !await connect()) throw Error("Wallet connection or eligibility failed.");
    proofController = new AbortController();
    const { signal } = proofController;
    const snapshot = { revision, address: state.address };
    // Connection already read the balance and confirmed the selected account.
    // A previously connected wallet may have changed since its last observation.
    if (connected) await refresh();
    assertRevision(snapshot.revision, snapshot.address);
    if (state.status !== "ready") throw new Error("MOOP Access could not be verified.");
    const start = now();
    const expiresAt = Math.floor((start + websiteAccessLifetime) / 1000);
    const record = { ...snapshot, start, end: expiresAt * 1000, tick: monotonic() };
    const message = {
      purpose: "Verify wallet ownership for PinHive only. No transfer or device access.",
      origin, account: snapshot.address, token: tokenAddress, expiresAt,
      nonce: "0x" + Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, "0")).join("")
    };
    const payload = TypedDataEncoder.getPayload(accessDomain, accessTypes, message);
    try {
      const signature = await readProvider(provider, { method: "eth_signTypedData_v4",
        params: [snapshot.address, JSON.stringify(payload)] }, walletPromptDeadline, signal);
      assertRevision(snapshot.revision, snapshot.address);
      if (typeof signature !== "string" || !/^0x[\da-f]{130}$/i.test(signature) ||
          verifyTypedData(accessDomain, accessTypes, message, signature) !== snapshot.address) throw Error();
      // A wallet prompt may have stayed open through a balance or identity change.
      if (reading) await reading.promise;
      assertRevision(snapshot.revision, snapshot.address);
      await refresh();
      assertRevision(snapshot.revision, snapshot.address);
      if (state.status !== "ready" || !fresh(record)) {
        if (state.status === "ready") publish({ balance: null, status: "expired" });
        throw Error();
      }
      grant = Object.freeze(record);
      expiryTimer = setTimeout(() => {
        if (grant === record) publish({ balance: null, status: "expired" });
      }, Math.max(0, Math.min(record.end - now(), websiteAccessLifetime - (monotonic() - record.tick))));
      expiryTimer.unref?.();
      publish({ status: "eligible" });
    } catch (error) {
      if (snapshot.revision === revision && state.status === "ready") {
        const outcome = error?.code === 4001 ? "declined" : "signatureFailed";
        if (connected) {
          // Preserve an existing account, but never grant access on a failed signature.
          publish({ status: outcome, balance: null });
        } else {
          // A newly authorized provider may keep returning the address after dismissal.
          // Pause passive reads in this tab until another explicit Connect.
          disconnectLocally(outcome);
        }
      }
      throw new Error("Wallet ownership or MOOP Access could not be verified.");
    }
  }

  function verifyAccess() {
    if (hasAccess()) return Promise.resolve();
    if (verification) return verification;
    verification = proveOwnership().finally(() => {
      verification = proofController = undefined;
    });
    return verification;
  }

  function assertAccess(snapshot) {
    assertRevision(snapshot.revision, snapshot.address);
    if (!hasAccess() || snapshot.grant !== grant) throw new Error("Verify MOOP Access again.");
  }

  async function checkForSigning(snapshot) {
    assertAccess(snapshot);
    if (reading) await reading.promise;
    assertAccess(snapshot);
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
    assertAccess(snapshot);
    publishBalance(balance);
    if (balance < minimumBalance) {
      throw new Error("Your wallet needs at least 1 MOOP to use this feature.");
    }
    return { balance: String(balance), ens: state.ens };
  }

  async function signHostChallenge(message, ticket, signal) {
    const snapshot = { revision, address: state.address, grant: ticket };
    assertAccess(snapshot);
    const expires = message?.expiresAt * 1000;
    if (!message || Object.keys(message).length !== 6 || message.origin !== origin ||
        message.account !== snapshot.address || message.token !== tokenAddress ||
        message.purpose !== "Verify wallet ownership for PinHive only. No transfer or device access." ||
        typeof message.nonce !== "string" || !/^0x[0-9a-f]{64}$/.test(message.nonce) ||
        !Number.isSafeInteger(message.expiresAt) || expires <= now() || expires > now() + accessLifetime)
      throw Error("Invalid Connect ownership challenge.");
    const challenge = Object.freeze({ ...message });
    const payload = TypedDataEncoder.getPayload(accessDomain, accessTypes, challenge);
    await confirmIdentity(snapshot);
    assertAccess(snapshot);
    const signature = await readProvider(provider, { method: "eth_signTypedData_v4",
      params: [snapshot.address, JSON.stringify(payload)] }, Math.max(1, expires - now()), signal);
    signal.throwIfAborted();
    assertAccess(snapshot);
    if (now() >= expires || typeof signature !== "string" || !/^0x[0-9a-fA-F]{130}$/.test(signature) ||
        verifyTypedData(accessDomain, accessTypes, challenge, signature) !== snapshot.address)
      throw Error("Connect verification failed.");
    await checkForSigning(snapshot);
    signal.throwIfAborted();
    assertAccess(snapshot);
    return signature;
  }

  function disconnectLocally(status = "disconnected") {
    prompting?.controller.abort();
    disconnectedLocally = true;
    invalidate();
    reset(status, "disconnected");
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
        // Wallets often announce the first account before resolving requestAccounts.
        if (address && reading?.authorizedAddress === address && !state.address) return;
        if (prompting?.requested && address && (!prompting.announced || prompting.announced === address)) {
          prompting.announced = address;
          return;
        }
        if (address !== state.address || prompting) recheck(address ? "checking" : "disconnected");
      },
      chainChanged(chain) {
        if (!network || networkId(chain) !== network) recheck(state.address ? "connected" : "checking", state.address);
      },
      connect: () => void refresh({ returning: true }),
      disconnect() {
        invalidate();
        if (prompting) {
          prompting.disconnected = true;
          prompting.controller.abort();
        }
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
      prompting?.controller.abort();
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
    disconnectLocally: () => disconnectLocally(),
    snapshot: () => ({ revision, address: state.address, grant: hasAccess() ? grant : undefined }),
    hasAccess, verifyAccess, assertAccess,
    endAccess() {
      invalidate();
      if (state.address) publish({ balance: null, status: "expired", refreshing: false });
    },
    refreshOnReturn() {
      if (verification || reading || prompting || state.status === "expired" || disconnectedLocally) return;
      // Returning from the wallet can change the balance without an account event.
      if (grant && !hasAccess()) return;
      if (state.status !== "expired") return refresh({ returning: true });
    },
    checkForSigning, signHostChallenge,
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
    const providers = Array.isArray(injected?.providers) && injected.providers.length ? injected.providers.slice(0, 16) : [injected];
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
/* END WALLET ONLY */
