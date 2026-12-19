import assert from "node:assert/strict";
import { dashboardAccess } from "../js/node-activity.js";
import { test } from "node:test";
import { Wallet } from "ethers";
import { CID, bases } from "multiformats/basics";
import { APP_CONFIG, MOOP_CONFIG } from "../js/config.js";
import { cidIdentity, parseCid, parseCidInput } from "../js/cid.js";
import {
  REQUEST_DOMAIN, REQUEST_TYPES, REQUEST_LIFETIME_SECONDS, createRequest,
  inspectSignedRequest, makeSignedEnvelope, parseRequestContent, parseSignedRequestJson,
  requireValidSignature, signRequest
} from "../js/requests.js";
import { createRequestStore, REQUEST_STORAGE_KEY } from "../js/request-store.js";
import { accessDomain, accessTypes, accessLifetime, websiteAccessLifetime, createWalletSession, discoverWalletProviders } from "../js/wallet.js";

const cidV0 = "QmRTV3h1jLcACW4FRfdisokkQAk4E4qDhUzGpgdrd4JAFy";
const cidV1 = "bafkreig6g5k5tu5k6vgwvwstzn6lzppjtoxzdzczb4fthrcfngetoz4klm";
const signer = Wallet.createRandom();
const anotherSigner = Wallet.createRandom();
const content = parseRequestContent(cidV0, "Example title");

test("signed request imports reject ambiguous and excessively nested JSON", async () => {
  const now = 1_800_000_000;
  const envelope = await signedRequest(now);
  const text = JSON.stringify(envelope);
  const duplicate = text.replace('"title":', '"tit\\u006ce":"Example title","title":');
  assert.notEqual(duplicate, text);
  assert.throws(() => parseSignedRequestJson(duplicate, now), /duplicate field/);
  assert.throws(() => parseSignedRequestJson("[".repeat(32) + "0" + "]".repeat(32), now), /nested too deeply/);
  assert.deepEqual(parseSignedRequestJson(text, now), envelope);
});

async function signedRequest(now, overrides) {
  const request = { ...createRequest(content, signer.address, now), ...overrides };
  return makeSignedEnvelope(request, await signer.signTypedData(REQUEST_DOMAIN, REQUEST_TYPES, request));
}

test("CIDv0 and CIDv1 are parsed structurally and alternate multibases normalize", () => {
  assert.equal(parseCid(` ${cidV0} `).cid, cidV0);
  const multibaseNames = ["base32upper", "base36", "base58btc", "base64url", "base256emoji"];
  for (const name of multibaseNames) {
    const original = CID.parse(cidV1).toString(bases[name].encoder);
    assert.deepEqual(parseCid(original), { cid: cidV1, original });
  }
});

test("malformed CID encodings, URL and path strings, and invalid titles are rejected", () => {
  const cidBytes = CID.parse(cidV1).bytes;
  const overlongVersion = bases.base32.encode(Uint8Array.from([129, 0, ...cidBytes.subarray(1)]));
  const wrongDigestLength = bases.base32.encode(Uint8Array.from([1, 85, 18, 33, ...cidBytes.subarray(4)]));
  for (const invalid of ["Qm" + "1".repeat(44), "bafy" + "a".repeat(50), `${cidV1}a`, overlongVersion,
    wrongDigestLength, `${cidV1}/file`, `https://ipfs.io/ipfs/${cidV1}`, "a".repeat(513)]) {
    assert.throws(() => parseCid(invalid), /valid CID|up to 512/);
  }
  for (const title of ["", "a".repeat(81), "line\nbreak", "visible\u202Edirection", "\ud83d"]) {
    assert.throws(() => parseRequestContent(cidV1, title), /single-line title/);
  }
  assert.equal(parseRequestContent(cidV1, "  Title 🐝  ").title, "Title 🐝");
});

test("share links extract only the CID and require the caller to handle a nested path", async () => {
  const alternative = CID.parse(cidV0).toV1().toString();
  assert.equal(cidIdentity(cidV0), cidIdentity(alternative));
  for (const input of [` \t${cidV0} \n`, `ipfs://${cidV0}/`, `https://ipfs.io/ipfs/${cidV0}?filename=x`]) {
    assert.equal(parseCidInput(input).cid, cidV0);
    assert.equal(parseCidInput(input).nestedPath, "");
  }
  assert.equal(parseCidInput(`https://${alternative}.ipfs.dweb.link/`).cid, alternative);
  assert.equal(parseCidInput(`https://${alternative}.ipfs.dweb.link/a/b#fragment`).nestedPath, "/a/b");
  assert.equal(parseCidInput(`http://127.0.0.1:8080/ipfs/${cidV0}/../name`).nestedPath, "/../name");
  for (const invalid of [`ipfs://user@${cidV0}`, `https://gateway.test/ipns/${cidV0}`,
    `https://gateway.test/ipfs/%${cidV0}`, `https://gateway.test/path#ipfs/${cidV0}`,
    `https://gateway.test\\ipfs\\${cidV0}`, "https://127.0.0.1:5001/api/v0/id"]) {
    assert.throws(() => parseCidInput(invalid), /valid CID/);
  }
  const envelope = await signedRequest();
  assert.equal(envelope.request.cid, cidV0);
  assert.equal(requireValidSignature(envelope), signer.address);
  assert.throws(() => requireValidSignature({ ...envelope, request: { ...envelope.request, cid: alternative } }), /does not match/);
});

test("EIP-712 v4 signs the reviewed payload and an independent ethers wallet can recover it", async () => {
  const request = createRequest(content, signer.address, 1_700_000_000);
  const calls = [];
  const provider = {
    async request(args) {
      calls.push(args);
      const payload = JSON.parse(args.params[1]);
      assert.equal(args.params[0], signer.address);
      assert.equal(payload.primaryType, "PinRequest");
      assert.equal(payload.domain.name, REQUEST_DOMAIN.name);
      const { EIP712Domain, ...types } = payload.types;
      assert.equal(EIP712Domain.length, 3);
      assert.deepEqual(types, REQUEST_TYPES);
      return signer.signTypedData(payload.domain, types, payload.message);
    }
  };
  const envelope = await signRequest(provider, request);
  assert.deepEqual(calls.map(({ method }) => method), ["eth_signTypedData_v4"]);
  assert.equal(requireValidSignature(envelope, request.createdAt), signer.address);
  assert.notEqual(createRequest(content, signer.address).requestId, request.requestId);
  assert.equal(request.expiresAt - request.createdAt, REQUEST_LIFETIME_SECONDS);
});

test("wallet errors distinguish an unavailable typed-data method from a declined signature", async () => {
  const request = createRequest(content, signer.address);
  for (const [code, message] of [[4200, /does not support EIP-712/], [-32601, /does not support EIP-712/], [4001, /declined/]]) {
    const calls = [];
    await assert.rejects(signRequest({ request(args) { calls.push(args.method); throw { code }; } }, request), message);
    assert.deepEqual(calls, ["eth_signTypedData_v4"]);
  }
});

test("changed payloads, domain, requester, chain, contract, and signatures fail verification", async () => {
  const envelope = await signedRequest();
  const tamper = (field, value) => ({ ...envelope, request: { ...envelope.request, [field]: value } });
  const cases = [
    [tamper("cid", cidV1), /does not match/],
    [tamper("title", "Changed title"), /does not match/],
    [tamper("requester", anotherSigner.address), /does not match/],
    [tamper("chainId", 137), /Ethereum mainnet/],
    [tamper("tokenContract", anotherSigner.address), /MOOP contract/],
    [tamper("requestId", "0x1234"), /request identifier/],
    [tamper("expiresAt", envelope.request.createdAt), /expiration time/],
    [tamper("protocolVersion", "2"), /protocol version/],
    [{ ...envelope, domain: { ...envelope.domain, chainId: 137 } }, /domain/],
    [{ ...envelope, domain: { ...envelope.domain, verifyingContract: anotherSigner.address } }, /domain/],
    [{ ...envelope, signature: "0xbad" }, /65-byte/],
    [{ ...envelope, signature: `0x${"0".repeat(128)}1b` }, /malformed/]
  ];
  for (const [invalid, error] of cases) assert.throws(() => requireValidSignature(invalid), error);
});

test("JSON import checks shape and byte size, rejects expiry, and keeps historical signatures verifiable", async () => {
  const envelope = await signedRequest();
  assert.deepEqual(parseSignedRequestJson(JSON.stringify(envelope)), envelope);
  assert.throws(() => parseSignedRequestJson("{"), /valid JSON/);
  assert.throws(() => parseSignedRequestJson("[]"), /complete signed request/);
  assert.throws(() => parseSignedRequestJson(JSON.stringify({ ...envelope, published: true })), /complete signed request/);
  assert.throws(() => parseSignedRequestJson("é".repeat(4097)), /8 KB/);
  assert.throws(() => parseSignedRequestJson(JSON.stringify(envelope), envelope.request.expiresAt), /expired/);
  assert.deepEqual(inspectSignedRequest(envelope, envelope.request.expiresAt), {
    signer: signer.address, expired: true, error: "This signed request has expired."
  });
});

function memoryStorage(values = []) {
  const stored = new Map(values);
  return { getItem: (key) => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value) };
}

test("migration preserves old data, including malformed drafts, and is safe to repeat", async () => {
  const legacy = JSON.stringify([
    { title: "Legacy", cid: cidV0, addedAt: "2026-01-01T00:00:00Z", requestedBy: signer.address },
    { title: "Old bad CID", cid: "bafyapproximate", extra: { preserved: true } }
  ]);
  const storage = memoryStorage([[APP_CONFIG.catalogStorageKey, legacy]]);
  const store = createRequestStore(() => storage, null);
  await store.initialize();
  assert.equal(store.list()[0].kind, "draft");
  assert.equal(store.list()[0].requester, signer.address);
  assert.equal(store.list()[1].cid, "bafyapproximate");
  assert.deepEqual(store.list()[1].legacyEntry.extra, { preserved: true });
  assert.equal((await store.saveDraft(content, null, "legacy-0")).requester, signer.address);
  await store.remove("legacy-0");
  await store.initialize();
  assert.equal(store.list().length, 1);
  assert.equal(storage.getItem(APP_CONFIG.catalogStorageKey), legacy);
});

test("signing upgrades a draft atomically, rejects concurrent duplicate IDs, and permits distinct requests for a CID", async () => {
  const storage = memoryStorage();
  const store = createRequestStore(() => storage, null);
  const [envelope, another] = await Promise.all([signedRequest(), signedRequest()]);
  const draft = await store.saveDraft(content, signer.address);
  const results = await Promise.allSettled([
    store.saveSigned(envelope, { draftId: draft.id }), store.saveSigned(envelope)
  ]);
  assert.deepEqual(results.map(({ status }) => status), ["fulfilled", "rejected"]);
  assert.match(results[1].reason.message, /already saved locally/);
  assert.equal(store.list()[0].preparation, undefined);
  await store.saveSigned(another);
  assert.deepEqual(store.list().map(({ kind }) => kind), ["signed", "signed"]);
});

test("unreadable storage and quota failures leave existing request data intact", async () => {
  const storage = memoryStorage([[APP_CONFIG.catalogStorageKey, "broken JSON"]]);
  const store = createRequestStore(() => storage, null);
  await assert.rejects(store.initialize(), /original data/);
  assert.equal(storage.getItem(REQUEST_STORAGE_KEY), null);
  const ambiguous = '[{"id":"old","id":"new"}]';
  storage.setItem(REQUEST_STORAGE_KEY, ambiguous);
  await assert.rejects(store.saveDraft(content, signer.address), /original data/);
  assert.equal(storage.getItem(REQUEST_STORAGE_KEY), ambiguous);
  storage.setItem(REQUEST_STORAGE_KEY, "[]");
  storage.setItem = () => { throw new Error("QuotaExceededError"); };
  await assert.rejects(store.saveDraft(content, signer.address), /could not save/);
  assert.deepEqual(store.list(), []);
});

test("wallet session fails stale preflight, checks the 1 MOOP boundary, and ignores stale ENS", async () => {
  const events = new Map();
  const word = (number) => `0x${number.toString(16).padStart(64, "0")}`;
  let account = signer.address;
  let chain = "0x1";
  let balance = 10n ** 18n;
  let state;
  let releaseFirstEns;
  const staleEns = new Promise((resolve) => { releaseFirstEns = resolve; });
  const provider = {
    on: (event, handler) => events.set(event, handler),
    async request({ method, params }) {
      if (method === "eth_accounts") return [account];
      if (method === "eth_chainId") return chain;
      if (method === "eth_signTypedData_v4") return signer.signTypedData(accessDomain, accessTypes, JSON.parse(params[1]).message);
      assert.equal(method, "eth_call");
      assert.equal(params[0].to, MOOP_CONFIG.tokenAddress);
      return word(params[0].data === "0x313ce567" ? 18n : balance);
    }
  };
  const wallet = createWalletSession(provider, (next) => { state = next; }, async (_, address) => {
    if (address === signer.address) return staleEns;
    throw new Error("ENS unavailable");
  }, { origin: "https://fixture.invalid" });
  await wallet.start();
  assert.equal(state.status, "ready");
  await assert.rejects(wallet.checkForSigning(wallet.snapshot()), /Verify MOOP/);
  await wallet.verifyAccess();
  assert.equal(state.status, "eligible");
  assert.equal((await wallet.checkForSigning(wallet.snapshot())).balance, String(balance));
  balance -= 1n;
  await assert.rejects(wallet.checkForSigning(wallet.snapshot()), /at least 1 MOOP/);
  assert.equal(state.status, "ineligible");
  const stale = wallet.snapshot();
  account = anotherSigner.address;
  events.get("accountsChanged")([account]);
  releaseFirstEns("stale.eth");
  await assert.rejects(wallet.checkForSigning(stale), /account or network changed/);
  await wallet.refresh();
  assert.equal(state.address, anotherSigner.address);
  assert.equal(state.ens, null);
  chain = "0x89";
  await wallet.refresh();
  assert.equal(state.status, "wrongNetwork");
  assert.equal(state.connection, "connected");
  events.get("disconnect")();
  assert.equal(state.status, "disconnected");
  assert.equal(state.address, null);
});

test("MOOP Access binds one explicit ownership proof to a mainnet account, origin and bounded session", async () => {
  const unit = 10n ** 18n;
  let balance = unit - 1n, precision = 18n, clock = 1_800_000_000_000, tick = 0;
  let chain = "0x1", account = null, signingWallet = signer, rpcDown = false, replay, hold;
  const methods = [], events = new Map(), proofs = [];
  const signingStarted = Promise.withResolvers();
  const origin = "https://fixture.invalid";
  const provider = {
    on: (name, fn) => events.set(name, fn),
    async request({ method, params }) {
      methods.push(method);
      if (method === "eth_accounts") return account ? [account] : [];
      if (method === "eth_chainId") return chain;
      if (method === "eth_requestAccounts") return [];
      if (method === "eth_call") {
        if (rpcDown) throw Error("fixture offline");
        assert.equal(params[0].to, "0x75965be2a4c8ba0e9003a512c1914b71e4101ef0");
        assert.equal(params[1], "latest");
        const decimals = params[0].data === "0x313ce567";
        if (!decimals) assert.equal(params[0].data, "0x70a08231" + account.slice(2).toLowerCase().padStart(64, "0"));
        return "0x" + (decimals ? precision : balance).toString(16).padStart(64, "0");
      }
      assert.equal(method, "eth_signTypedData_v4");
      const payload = JSON.parse(params[1]);
      assert.equal(payload.primaryType, "MoopAccess");
      assert.equal(payload.message.origin, origin);
      assert.equal(payload.message.account, account.toLowerCase());
      assert.equal(payload.message.token, MOOP_CONFIG.tokenAddress);
      assert.equal(Number(payload.domain.chainId), 1);
      assert.match(payload.message.nonce, /^0x[0-9a-f]{64}$/);
      assert.ok(!proofs.some(p => p.nonce === payload.message.nonce));
      const signed = await signingWallet.signTypedData(accessDomain, accessTypes, payload.message);
      proofs.push({ nonce: payload.message.nonce, signed });
      if (hold) {
        signingStarted.resolve();
        await hold.promise;
      }
      return replay ?? signed;
    }
  };
  const wallet = createWalletSession(provider, () => {}, async () => null, {
    origin, now: () => clock, monotonic: () => tick
  });
  const status = () => wallet.current().status;
  let localLease = "a".repeat(64);
  const dashboard = () => dashboardAccess(() => localLease, () => wallet.snapshot().grant);
  await wallet.start();
  assert.equal(status(), "disconnected");
  assert.equal(dashboard(), false);
  await assert.rejects(wallet.verifyAccess());
  account = signer.address;
  await wallet.refresh();
  assert.equal(status(), "ineligible");
  await assert.rejects(wallet.verifyAccess());
  assert.equal(proofs.length, 0);
  precision = 6n;
  balance = unit;
  await wallet.refresh();
  assert.equal(status(), "checkFailed");
  precision = 18n;
  await wallet.refresh();
  signingWallet = anotherSigner;
  await assert.rejects(wallet.verifyAccess());
  assert.equal(wallet.hasAccess(), false);
  signingWallet = signer;
  const pending = wallet.verifyAccess();
  assert.equal(wallet.verifyAccess(), pending);
  await pending;
  const session = wallet.snapshot();
  const count = methods.length;
  assert.equal(dashboard(), true);
  localLease = null;
  assert.equal(dashboard(), false);
  assert.equal(wallet.hasAccess(), true);
  localLease = "b".repeat(64);
  assert.equal(dashboard(), true);
  await wallet.verifyAccess();
  wallet.assertAccess(session);
  assert.equal(methods.length, count);
  assert.equal(accessLifetime, 300_000);
  assert.equal(websiteAccessLifetime, 28_800_000);
  assert.equal(session.grant.end, clock + 28_800_000);
  await assert.rejects(wallet.signHostChallenge({
    account, origin, token: MOOP_CONFIG.tokenAddress, nonce: "0x" + "01".repeat(32),
    purpose: "Verify wallet ownership for PinHive only. No transfer or device access.",
    expiresAt: clock / 1000 + 301
  }, session.grant, new AbortController().signal), /Invalid Connect ownership challenge/);
  assert.equal(methods.length, count);
  tick += 300_001;
  assert.equal(wallet.snapshot().grant, session.grant);
  tick = 28_799_999;
  await wallet.refreshOnReturn();
  assert.equal(wallet.snapshot().grant, session.grant);
  tick++;
  assert.equal(wallet.current().connection, "connected");
  assert.equal(dashboard(), false);
  assert.equal(localLease, "b".repeat(64));
  assert.throws(() => wallet.assertAccess(session));
  assert.equal(status(), "expired");
  replay = proofs.at(-1).signed;
  await assert.rejects(wallet.verifyAccess());
  replay = undefined;
  balance = unit + 1n;
  await wallet.verifyAccess();
  assert.throws(() => wallet.assertAccess(session));
  clock += 28_799_999;
  assert.equal(wallet.hasAccess(), true);
  clock++;
  assert.equal(wallet.hasAccess(), false);
  assert.equal(wallet.current().connection, "connected");
  await wallet.verifyAccess();
  clock--;
  assert.equal(wallet.hasAccess(), false);
  await wallet.verifyAccess();
  rpcDown = true;
  await assert.rejects(wallet.checkForSigning(wallet.snapshot()));
  assert.equal(status(), "checkFailed");
  rpcDown = false;
  await wallet.verifyAccess();
  assert.equal(dashboard(), true);
  balance = unit - 1n;
  await wallet.refreshOnReturn();
  assert.equal(dashboard(), false);
  assert.equal(status(), "ineligible");
  balance = unit;
  await wallet.refreshOnReturn();
  assert.equal(dashboard(), false);
  await wallet.verifyAccess();
  assert.equal(dashboard(), true);
  chain = "0x89";
  events.get("chainChanged")(chain);
  assert.equal(dashboard(), false);
  assert.equal(wallet.hasAccess(), false);
  await wallet.refresh();
  assert.equal(status(), "wrongNetwork");
  chain = "0x1";
  await wallet.refresh();
  hold = Promise.withResolvers();
  const interrupted = wallet.verifyAccess();
  await signingStarted.promise;
  events.get("disconnect")();
  try {
    await assert.rejects(Promise.race([interrupted, new Promise(resolve => setTimeout(resolve, 250))]));
  } finally { hold.resolve(); }
  assert.equal(status(), "disconnected");
  assert.equal(wallet.hasAccess(), false);
  assert.ok(methods.every(method => ["eth_call","eth_accounts","eth_requestAccounts","eth_chainId","eth_signTypedData_v4"].includes(method)));
});

test("passive checks coalesce without invalidating an unchanged reviewed wallet", async () => {
  let account = signer.address;
  let chain = "0x1";
  let rejectBalance = false;
  let state;
  let activeRead;
  const calls = [];
  const fakeProvider = {
    async request({ method, params }) {
      calls.push(method);
      if (method === "eth_accounts") {
        if (activeRead) await activeRead.promise;
        return account ? [account] : [];
      }
      if (method === "eth_chainId") {
        if (!chain) throw new Error("Network unavailable");
        return chain;
      }
      assert.equal(method, "eth_call");
      if (rejectBalance) throw new Error("Balance unavailable");
      const value = params[0].data === "0x313ce567" ? 18n : 10n ** 18n;
      return `0x${value.toString(16).padStart(64, "0")}`;
    }
  };
  const wallet = createWalletSession(fakeProvider, (next) => { state = next; }, async () => null);
  await wallet.start();
  const beforeCheck = wallet.snapshot();
  activeRead = Promise.withResolvers();
  const firstCheck = wallet.refresh();
  assert.equal(wallet.refresh(), firstCheck);
  assert.equal(state.connection, "connected");
  activeRead.resolve();
  await firstCheck;
  assert.deepEqual(wallet.snapshot(), beforeCheck);
  rejectBalance = true;
  await wallet.refresh();
  assert.equal(state.connection, "connected");
  assert.equal(state.status, "checkFailed");
  assert.equal(state.balance, null);
  chain = null;
  await wallet.refresh();
  assert.equal(state.address, signer.address);
  assert.equal(state.connection, "connected");
  assert.equal(state.status, "checkFailed");
  account = null;
  await wallet.refresh();
  assert.equal(state.connection, "disconnected");
  const count = calls.length;
  wallet.disconnectLocally();
  await wallet.refresh();
  assert.equal(calls.length, count);
  assert.ok(!calls.includes("eth_requestAccounts"));
});

test("events during a single explicit authorization reconcile the final account and chain", async () => {
  const events = new Map();
  const approval = Promise.withResolvers();
  const requested = Promise.withResolvers();
  let account = null;
  let chain = "0x1";
  let state;
  let prompts = 0;
  const provider = {
    on: (event, handler) => events.set(event, handler),
    async request({ method }) {
      if (method === "eth_accounts") return account ? [account] : [];
      if (method === "eth_chainId") return chain;
      assert.equal(method, "eth_requestAccounts");
      prompts++;
      requested.resolve();
      return approval.promise;
    }
  };
  const wallet = createWalletSession(provider, (next) => { state = next; });
  await wallet.start();
  assert.equal(state.connection, "disconnected");
  const connection = wallet.connect();
  await requested.promise;
  assert.equal(state.connection, "connecting");
  assert.equal(wallet.connect(), connection);
  events.get("accountsChanged")([signer.address]);
  account = anotherSigner.address;
  chain = "0x89";
  events.get("chainChanged")(chain);
  approval.resolve([signer.address]);
  await connection;
  assert.equal(prompts, 1);
  assert.equal(state.address, anotherSigner.address);
  assert.equal(state.connection, "connected");
  assert.equal(state.status, "wrongNetwork");
});

test("one MOOP action accepts the authorized account announcement but never signs for a replacement", async () => {
  for (const change of ["none", "account", "provider", "network", "disconnect"]) {
    let address, signatures = 0, connections = 0;
    const events = new Map();
    const provider = {
      on: (name, handler) => events.set(name, handler),
      async request({ method, params }) {
        if (method === "eth_accounts") return address ? [address] : [];
        if (method === "eth_chainId") return "0x1";
        if (method === "eth_requestAccounts") {
          connections++;
          address = signer.address;
          events.get("accountsChanged")([address]);
          if (change === "account") address = anotherSigner.address;
          if (change === "network") events.get("chainChanged")("0x89");
          if (change === "provider") wallet.setProvider({ ...provider });
          if (change === "disconnect") events.get("disconnect")();
          return [signer.address];
        }
        if (method === "eth_call") {
          const value = params[0].data === "0x313ce567" ? 18n : 10n ** 18n;
          return "0x" + value.toString(16).padStart(64, "0");
        }
        assert.equal(method, "eth_signTypedData_v4");
        signatures++;
        return signer.signTypedData(accessDomain, accessTypes, JSON.parse(params[1]).message);
      }
    };
    const wallet = createWalletSession(provider, () => {}, async () => null, { origin: "https://fixture.invalid" });
    await wallet.start();
    const pending = wallet.verifyAccess();
    assert.equal(wallet.verifyAccess(), pending);
    if (change === "none") await pending;
    else await assert.rejects(pending);
    assert.equal(wallet.hasAccess(), change === "none", change);
    assert.equal(signatures, Number(change === "none"), change);
    assert.equal(connections, 1);
    wallet.disconnectLocally();
  }
});

test("passive reads retain an authorization outcome until an account is available", async () => {
  let account = null;
  let state;
  let failure = 4001;
  let prompts = 0;
  const provider = {
    async request({ method }) {
      if (method === "eth_accounts") return account ? [account] : [];
      if (method === "eth_chainId") return "0x89";
      assert.equal(method, "eth_requestAccounts");
      prompts++;
      throw Object.assign(new Error("Authorization unavailable"), { code: failure });
    }
  };
  const wallet = createWalletSession(provider, (next) => { state = next; });
  await wallet.start();
  await wallet.connect();
  await wallet.refresh();
  assert.equal(state.connection, "connectionDeclined");
  failure = -32002;
  await wallet.connect();
  await wallet.refresh();
  assert.equal(state.connection, "connectionPending");
  account = signer.address;
  await wallet.refresh();
  assert.equal(state.connection, "connected");
  assert.equal(state.status, "wrongNetwork");
  assert.equal(prompts, 2);
});

test("discovers native Brave beside MetaMask and upgrades a late announcement without a duplicate provider", async () => {
  const target = new EventTarget();
  const request = () => { throw new Error("Discovering a provider must not make a wallet request."); };
  const brave = { request, isBraveWallet: true, isMetaMask: true };
  const metaMask = { request, isMetaMask: true };
  target.braveEthereum = brave;
  target.ethereum = metaMask;
  let wallets;
  const scan = discoverWalletProviders(target, (providers) => { wallets = providers; });
  await Promise.resolve();
  assert.deepEqual(wallets.map(({ name, key }) => [name, key]), [
    ["Brave Wallet", "legacy:brave"], ["MetaMask", "legacy:metamask"]
  ]);
  target.addEventListener("eip6963:requestProvider", () => {
    target.dispatchEvent(new CustomEvent("eip6963:announceProvider", {
      detail: { provider: metaMask, info: { name: "MetaMask", rdns: "io.metamask" } }
    }));
  });
  scan();
  await Promise.resolve();
  assert.equal(wallets.length, 2);
  assert.equal(wallets[1].key, "rdns:io.metamask");
  assert.equal(wallets[1].legacy, "legacy:metamask");
});
