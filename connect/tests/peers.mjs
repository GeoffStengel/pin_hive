import { execFile, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { request } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { lstat, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import { qualifiedKubo, binaryHash, disposableEnvironment, diskCheckpoint, sampleScratch, blockFile, pathShape } from "../pinning/disposable.mjs";
import { createJournal } from "../pinning/journal.mjs";
import { nestedCid, nestedGraph, mixedReviewGraph } from "../pinning/graph.mjs";
import { createArchiveCheck, exportLength, reviewKuboResponse, reviewPreservationInput } from "../pinning/archive.mjs";
import { Readable } from "node:stream";
import { confirmLoopbackOwner } from "../pinning/transport.mjs";
import { holdOwner } from "./connected-owner.mjs";
import { openResourceReview } from "../observer/history.mjs";
import { counters, inventory, snapshot, unpack } from "../observer/status.mjs";
import { observerPaths } from "../observer/read.mjs";
import { inspectViewerBytes } from "../../js/viewer-archive.js";

/* START: Two disposable repositories. Explicit modes only. */
const execute = promisify(execFile);
function check(ok, label) {
  if (!ok) throw Error("Peer qualification stopped at " + label);
}
async function missing(path) {
  try { await lstat(path); return false; }
  catch (error) { if (error.code !== "ENOENT") throw error; return true; }
}

async function prepare(exe, parent, label, signal) {
  const holder = await mkdtemp(join(parent, label + "-"));
  const root = await createJournal(holder);
  const env = disposableEnvironment(root);
  const repo = env.IPFS_PATH;
  const api = join(repo, "api"), config = join(repo, "config");
  let calls = 0, peak = 0, rescans = 0;
  let measuring;
  function measure() {
    // Readiness can coincide with a scheduled sample. Share the active
    // check instead of racing a second directory walk on the same tree.
    return measuring ??= sampleScratch(root).then(({ bytes, rescanned }) => {
      if (rescanned) rescans++;
      peak = Math.max(peak, bytes);
    }).catch(error => {
      console.log("Monitor failure", label, /^E[A-Z]+$/.test(error.code) ? error.code : "guard",
        pathShape(root, error.path), Boolean(error.rescanFailed));
      throw error;
    }).finally(() => { measuring = undefined; });
  }
  async function sample() {
    check(await realpath(root) === root && await missing(api), "offline isolation");
    peak = Math.max(peak, await diskCheckpoint(root));
  }
  async function offline(args, input) {
    await sample();
    signal.throwIfAborted();
    check(++calls <= 24, "offline command budget");
    const job = execute(exe, ["--offline", "--repo-dir=" + repo, ...args],
      { cwd: root, env, signal, timeout: 5000, windowsHide: true, encoding: "buffer", maxBuffer: 32768 });
    job.child.stdin.on("error", () => job.child.kill());
    job.child.stdin.end(input);
    try {
      const { stdout, stderr } = await job;
      if (args[0] === "dag" && stderr.length) console.log("Offline DAG diagnostic bytes", stderr.length);
      return stdout;
    }
    finally { await sample(); }
  }
  const text = async args => (await offline(args)).toString().trim();
  check(await missing(repo), "unexpected repository");
  const version = await text(["version", "--number"]);
  check(version === "0.43.1", "binary version");
  await offline(["init", "--empty-repo=true", "--profile=autoconf-off"]);
  check(await realpath(repo) === repo && await realpath(config) === config &&
    (await readFile(join(repo, "version"), "utf8")).trim() === "18", "repository format");
  const settings = JSON.parse(await readFile(config));
  check(settings.AutoConf.Enabled === false, "automatic configuration");
  settings.Addresses = { API: "", Gateway: "", Swarm: [] };
  settings.Bootstrap = [];
  settings.Peering = { Peers: [] };
  settings.Routing = { Type: "none" };
  settings.Discovery = { MDNS: { Enabled: false } };
  await writeFile(config, JSON.stringify(settings));
  const id = await text(["id", "--format=<id>"]);
  check(id && id === settings.Identity.PeerID, "node binding");
  const pins = () => text(["pin", "ls", "-q", "--type=recursive"]);
  const inventory = async () => (await readdir(join(repo, "blocks"), { recursive: true }))
    .filter(name => name.endsWith(".data")).sort();
  const initial = await pins(), files = await inventory();
  check(initial.startsWith("Qm") && !initial.includes("\n") && files.length === 1, "initial inventory");
  return { id, version, offline, text, inventory, root, env, repo, api, config, settings, measure, files,
    usage: () => ({ calls, peak, rescans }),
    async verifyPins() {
      check(await pins() === initial && await text(["pin", "ls", "-q", "--type=direct"]) === "", "no new pin");
    },
    async verifyEmpty() {
    check(await pins() === initial && JSON.stringify(await inventory()) === JSON.stringify(files), "unchanged state");
    return { calls, peak };
  } };
}

async function preflight(source, receiver) {
  check(source.id !== receiver.id, "separate identities");
  for (const command of [["daemon"], ["config", "show"], ["dag", "export"], ["stats", "bw"], ["swarm", "connect"]]) {
    const help = await source.text([...command, "--help"]);
    console.log(command.join(" "), [...new Set(help.match(/--[a-z][a-z-]*/g))].slice(0, 35).join(" "));
  }
  for (const peer of [source, receiver]) {
    let absent = false;
    try { await peer.offline(["dag", "export", nestedCid]); }
    catch (error) {
      absent = error.code === 1 && !error.killed && /not found|offline|unavailable/i.test(error.stderr?.toString());
    }
    check(absent, "cold offline miss");
    console.log("Offline miss, unchanged block and pin baseline", await peer.verifyEmpty());
  }
}

const local = "/ip4/127.0.0.1/tcp/0";
const endpoint = /^\/ip4\/127\.0\.0\.1\/tcp\/([1-9]\d{3,4})$/;
const common = ["id", "shutdown", "stats/bw", "swarm/peers"];
async function configure(peer, swarmKey, receiver, bound = false) {
  const token = randomBytes(32).toString("hex");
  const paths = receiver ? [...common, "swarm/connect"] : common;
  if (receiver && !bound) paths.push("dag/export");
  const settings = {
    ...peer.settings,
    Addresses: { API: local, Gateway: "", Swarm: [local] },
    API: { Authorizations: { trial: { AuthSecret: "bearer:" + token, AllowedPaths: paths.map(path => "/api/v0/" + path) } } },
    AutoTLS: { Enabled: false },
    AutoNAT: { ServiceMode: "disabled" },
    Provide: { Enabled: false },
    Swarm: {
      DisableNatPortMap: true, EnableHolePunching: false,
      RelayClient: { Enabled: false }, RelayService: { Enabled: false },
      Transports: { Network: { TCP: true, Websocket: false, QUIC: false, WebTransport: false, WebRTCDirect: false } }
    }
  };
  if (receiver && bound) {
    const exportKey = randomBytes(32).toString("hex");
    settings.API.Authorizations.export = { AuthSecret: "bearer:" + exportKey, AllowedPaths: ["/api/v0/dag/export"] };
    peer.exportAuth = "Bearer " + exportKey;
  }
  if (peer.preserve) {
    const importKey = randomBytes(32).toString("hex");
    settings.API.Authorizations.import = { AuthSecret: "bearer:" + importKey, AllowedPaths: ["/api/v0/dag/import"] };
    peer.importAuth = "Bearer " + importKey;
  }
  if (peer.observerTest) {
    // Synthetic server fixture only. Never accept a real credential.
    const readKey = randomBytes(32).toString("hex");
    settings.API.Authorizations.observer = { AuthSecret: "bearer:" + readKey,
      AllowedPaths: [...new Set(Object.values(observerPaths).map(path => path.split("?")[0]))] };
    peer.observerAuth = "Bearer " + readKey;
  }
  const key = join(peer.repo, "swarm.key");
  const serialized = JSON.stringify(settings);
  await writeFile(key, swarmKey, { flag: "wx", mode: 0o600 });
  await writeFile(peer.config, serialized);
  peer.auth = "Bearer " + token;
  peer.checkConfig = async () => {
    check(await realpath(peer.repo) === peer.repo && await realpath(peer.config) === peer.config &&
      await realpath(key) === key && await readFile(peer.config, "utf8") === serialized &&
      await readFile(key, "utf8") === swarmKey, "private configuration");
  };
}

// Fixed routes only. Never follow redirects, read proxy settings or accept
// a user-selected URL, repository, peer, credential or CID.
async function rpc(peer, route, signal, { authorized = true, cap = 8192, review, controlOnly = false, observer = false, upload } = {}) {
  signal.throwIfAborted();
  // The monitored path uses 18 reads including one anonymous refusal.
  // Reserve the last authenticated socket proof exclusively for shutdown.
  check(peer.child.exitCode === null && !peer.child.killed &&
    ++peer.requests <= (peer.monitored && route === "shutdown" ? 19 : 18), "API scope");
  const port = peer.port;
  if (upload) check(peer.preserve && peer.owner && peer.importAuth && authorized && route === importPath &&
    upload.body.length < 8192 && !peer.uploaded, "one disposable import");
  if (observer) check(peer.observerTest && peer.owner && peer.observerAuth && authorized, "observer trial");
  const result = await new Promise((resolve, reject) => {
    const lifetime = AbortSignal.any([signal, AbortSignal.timeout(4500)]);
    const exporting = !controlOnly && peer.exportAuth && route.startsWith("dag/export?");
    const bound = authorized && (peer.owner || exporting);
    let sent = false;
    let reviewing = false;
    const req = request({ host: "127.0.0.1", port, method: "POST", path: "/api/v0/" + route,
      agent: false, maxHeaderSize: 4096, signal: lifetime,
      headers: { Connection: "close", "Content-Length": upload?.body.length ?? 0, "Accept-Encoding": "identity",
        ...(upload ? { "Content-Type": "multipart/form-data; boundary=" + upload.boundary } : {}) } }, res => {
      const chunks = [];
      let length = 0;
      const fail = () => { res.destroy(); reject(Error("Unexpected response")); };
      if (!review) {
        res.on("error", fail);
        res.on("aborted", fail);
      }
      if (!sent || res.socket.remoteAddress !== "127.0.0.1" || res.socket.remotePort !== port ||
          res.headers.location || res.headers["content-encoding"]) return fail();
      if (review?.stream) res.pause();
      res.on("data", chunk => {
        length += chunk.length;
        peer.received += chunk.length;
        if (length > cap || peer.received > 65536) return fail();
        if (!review) chunks.push(chunk);
        else {
          try { review.reference.push(chunk); } catch { fail(); }
        }
      });
      if (review) {
        reviewing = true;
        if (review.stream) {
          res.on("error", () => {});
          resolve(res);
          return;
        }
        reviewKuboResponse(nestedCid, res, review.limits, lifetime).then(report => resolve({
          report, status: res.statusCode, complete: res.complete,
          streamError: Object.hasOwn(res.headers, "x-stream-error") || Object.hasOwn(res.trailers, "x-stream-error"),
          trailer: Object.hasOwn(res.trailers, "x-stream-error")
        }), reject);
        return;
      }
      res.once("end", () => {
        if (!res.complete) return fail();
        resolve({ status: res.statusCode, bytes: Buffer.concat(chunks), type: res.headers["content-type"],
          streamError: Boolean(res.trailers["x-stream-error"] || res.headers["x-stream-error"]) });
      });
    });
    req.on("error", error => { if (!reviewing) reject(error); });
    if (!bound) {
      if (authorized) req.setHeader("Authorization", peer.auth);
      sent = true;
      req.end();
      return;
    }
    // The API descriptor is a locator only. Do not queue a request or set
    // the restricted header until the connected server socket is verified.
    req.on("upgrade", (_, socket) => { socket.destroy(); reject(Error("Unexpected upgrade")); });
    req.on("information", () => req.destroy(Error("Unexpected interim response")));
    req.once("socket", socket => socket.once("connect", async () => {
      try {
        const child = peer.child;
        const started = performance.now();
        const verify = peer.owner?.confirm ?? confirmLoopbackOwner;
        await verify(socket, port, child.pid, lifetime);
        lifetime.throwIfAborted();
        check(child === peer.child && child.exitCode === null && !child.killed &&
          req.socket === socket && !req.destroyed && !req.headersSent && socket.bytesRead === 0,
          "bound connection");
        const duration = performance.now() - started;
        if (peer.owner) peer.proofs.push(duration);
        else console.log("Verified server process before export, ms", Math.round(duration));
        req.setHeader("Authorization", upload ? peer.importAuth : observer ? peer.observerAuth : exporting ? peer.exportAuth : peer.auth);
        sent = true;
        if (upload) peer.uploaded = true;
        req.end(upload?.body);
      } catch {
        req.destroy(Error("Unverified export endpoint"));
      }
    }));
  });
  return result;
}

async function launch(exe, peer, signal, offline) {
  await peer.checkConfig();
  await peer.measure();
  check(await missing(peer.api), "new API descriptor");
  signal.throwIfAborted();
  const child = spawn(exe, ["--repo-dir=" + peer.repo, ...(offline ? ["--offline"] : []),
    "daemon", "--routing=none", "--migrate=false", "--enable-gc=false"], {
    env: { ...peer.env, LIBP2P_FORCE_PNET: "1", IPFS_CHECK_FOR_UPDATES: "false" },
    cwd: peer.root, windowsHide: true, stdio: ["ignore", "pipe", "pipe"], timeout: peer.activity ? 80000 : 30000
  });
  peer.child = child;
  peer.closed = new Promise(resolve => {
    child.once("error", () => resolve(-1));
    child.once("close", resolve);
  });
  const stop = () => child.kill();
  signal.addEventListener("abort", stop, { once: true });
  child.once("close", () => signal.removeEventListener("abort", stop));
  let log = "", overflow = false;
  const record = chunk => {
    if (overflow) return;
    if (log.length + chunk.length > 32768) { overflow = true; stop(); return; }
    log += chunk.toString();
  };
  child.stderr.on("data", record);
  child.stdout.on("data", record);
  for (let i = 0; i < 100 && child.exitCode === null && !log.includes("Daemon is ready"); i++) {
    await delay(50, undefined, { signal });
  }
  if (overflow || !log.includes("Daemon is ready")) {
    console.log("Startup categories", ["invalid", "routing", "authorizations", "private network", "swarm.key",
      "autoconf", "gateway", "autotls", "unknown", "migration", "unauthorized"].filter(k => log.toLowerCase().includes(k)));
    check(false, "daemon readiness");
  }
  check(!/gateway.*listening|(?:listening|announcing).*\/(?:ip6|dns)|(?:listening|announcing).*\/ip4\/(?!127\.0\.0\.1\/)/i.test(log),
    "listener scope");
  check(await realpath(peer.api) === peer.api && (await lstat(peer.api)).size < 80, "API descriptor");
  peer.port = Number(endpoint.exec((await readFile(peer.api, "utf8")).trim())?.[1]);
  check(peer.port > 1024 && peer.port <= 65535 && peer.port !== 5001, "loopback endpoint");
  if (peer.monitored) {
    const started = performance.now();
    peer.owner = await holdOwner(child.pid, peer.port, exe, binaryHash, signal, peer.activity);
    peer.proofs = [];
    console.log("Held image and test host setup ms", Math.round(performance.now() - started));
  }
  peer.requests ??= 0;
  peer.received ??= 0;
  const anonymous = await rpc(peer, "id", signal, { authorized: false });
  console.log("Anonymous RPC status", anonymous.status);
  check([401, 403].includes(anonymous.status), "anonymous access denied");
  const forbidden = await rpc(peer, "pin/ls", signal);
  console.log("Restricted route status", forbidden.status);
  check([401, 403].includes(forbidden.status), "route restriction");
  const response = await rpc(peer, "id", signal);
  console.log("Scoped ID status", response.status);
  const identity = response.status === 200 && JSON.parse(response.bytes);
  check(identity.ID === peer.id, "authenticated identity");
  if (!offline) {
    const suffix = "/p2p/" + peer.id;
    const addresses = identity.Addresses;
    check(addresses?.length === 1 && addresses[0].endsWith(suffix) &&
      endpoint.test(addresses[0].slice(0, -suffix.length)), "single loopback swarm endpoint");
    peer.address = addresses[0];
  }
  await peer.measure();
}

async function shutdown(peer, signal) {
  const result = await rpc(peer, "shutdown", signal);
  check([200, 204].includes(result.status) && await peer.closed === 0 && await missing(peer.api), "clean shutdown");
}

async function json(peer, path, signal) {
  const result = await rpc(peer, path, signal);
  check(result.status === 200 && !result.streamError, "control response");
  return unpack(result.bytes);
}

async function topology(peer, expected, signal) {
  const peers = (await json(peer, "swarm/peers", signal)).Peers ?? [];
  check(Array.isArray(peers) && peers.length === (expected ? 1 : 0) &&
    peers.every(item => item.Peer === expected.id && endpoint.test(item.Addr)), "only the intended peer");
}

async function bandwidth(peer, source, signal) {
  const stats = await json(peer, "stats/bw?peer=" + source.id, signal);
  check([stats.TotalIn, stats.TotalOut].every(n => Number.isSafeInteger(n) && n >= 0), "bandwidth counters");
  return { inbound: stats.TotalIn, outbound: stats.TotalOut };
}

async function audit(peer, offered) {
  await peer.verifyPins();
  const inventory = await peer.inventory();
  let blocks = 0, encoded = 0;
  for (const part of offered) {
    const path = blockFile(join(peer.repo, "blocks"), part);
    if (await missing(path)) continue;
    const info = await lstat(path);
    check(info.isFile() && info.nlink === 1 && info.size === part.bytes.length &&
      await realpath(path) === path && (await readFile(path)).equals(part.bytes), "cache content");
    blocks++;
    encoded += info.size;
  }
  check(inventory.includes(peer.files[0]) && inventory.length === blocks + 1, "cache inventory");
  return { blocks, encoded };
}

// Exercise the host's generic review with a fixed, independently known
// graph. Peer counters cannot populate the daemon-wide accounting ledger.
async function monitoredProfile(peer, preferences, signal) {
  const options = { parent: peer.root, expectedNode: createHash("sha256").update(peer.id).digest(),
    signal, preferences,
    settings: { enabled: true, budgetEnabled: true, budgetBytes: "100000", billingDay: 1, alerts: true } };
  const profile = await openResourceReview({ ...options, create: true });
  const source = {
    epoch() {
      check(peer.child.exitCode === null && !peer.child.killed, "held daemon");
      return peer.owner.epoch;
    },
    async identity(active) {
      await peer.checkConfig();
      const { ID } = await json(peer, "id", active);
      return { ID, version: peer.version };
    },
    traffic: active => json(peer, "stats/bw?poll=false", active)
  };
  const sample = () => profile.sampleTraffic(source, signal);
  return {
    sample,
    async transfer(reference, cancellation) {
      let stream, initial, delivered;
      const report = await profile.requestReview(nestedCid, {
        ...source,
        async openExport(root, cap, active) {
          check(root === nestedCid && cap === 6621, "approved graph");
          initial = peer.received;
          stream = await rpc(peer, "dag/export?arg=" + root + "&progress=false&timeout=3s", active,
            { cap, review: { stream: true, reference } });
          stream.once("end", () => { delivered = peer.received - initial; });
          return stream;
        }
      }, cancellation);
      return { report, delivered, status: stream.statusCode, trailer: Object.hasOwn(stream.trailers, "x-stream-error"),
        streamError: !stream.complete || Object.hasOwn(stream.headers, "x-stream-error") ||
          Object.hasOwn(stream.trailers, "x-stream-error") };
    },
    async finish() {
      await sample();
      const live = profile.diagnostics("5m");
      const reopened = (await openResourceReview(options)).diagnostics("5m");
      check(live.covered > 0 && live.coverage === "partial" && live.combined !== null &&
        reopened.combined === live.combined && reopened.sampledAt === live.sampledAt &&
        reopened.state === "stale", "reopened partial history");
      console.log("Daemon totals delta / partial interval ms / reopened", live.combined, live.covered, reopened.state);
    }
  };
}

// Explicit loopback-only trial of the actual Windows RPC options. No host
// repository, UI approval, personal identity or arbitrary input is accepted.
const importPath = "dag/import?pin-roots=true&offline=true&fast-provide-root=false&fast-provide-dag=false&timeout=20s";
async function preserve(receiver, graph, limits, signal) {
  const path = "dag/export?arg=" + nestedCid;
  const local = path + "&local-only=true&offline=true&timeout=25s";
  const miss = await rpc(receiver, local, signal);
  check((miss.status !== 200 || miss.streamError || miss.bytes.length < limits.archiveBytes) &&
    (await receiver.inventory()).length === 1, "native cache miss without fetching");
  const verify = async result => {
    check(result.status === 200 && !result.streamError && result.bytes.length === limits.archiveBytes, "complete CAR");
    check(["application/octet-stream","application/vnd.ipld.car"].includes(result.type), "native CAR content type");
    const parser = createArchiveCheck(nestedCid, {blocks:8, encodedBytes:6258, archiveBytes:6621}, signal, graph.blocks);
    parser.push(result.bytes);
    check(parser.finish().equals(graph.bytes), "known graph bytes");
    const review = await reviewPreservationInput(nestedCid, Readable.from([result.bytes]), limits, signal);
    check(!review.exceedsVerificationBudget && review.summary.files === 3 &&
      review.summary.blocks === 8 && review.summary.encodedBytes === 6258, "preservation input");
    return result.bytes;
  };
  const car = await verify(await rpc(receiver, path + "&timeout=25s", signal));
  // Exercise the shipped inert viewer against the daemon response. Save to
  // a fixed scratch path, never to a path derived from a directory entry.
  for (const [index,file] of graph.files.entries()) {
    const view = await inspectViewerBytes("ipfs://" + nestedCid + file.suffix,Buffer.from(car),signal);
    try {
      const saved = join(receiver.root,"verified-" + index + ".txt");
      await writeFile(saved,view.path.at(-1).read(),{flag:"wx"});
      check((await readFile(saved)).equals(file.bytes),"viewer saved bytes");
    } finally { view.dispose(); }
  }
  console.log("Inert viewer reconstructed and saved three files from two directory levels");
  check((await verify(await rpc(receiver, local, signal))).equals(car), "pre-import local readback");
  const pins = async () => (await rpc(receiver, observerPaths.roots.slice(8), signal, { observer:true }));
  const listed = async () => {
    const result = await pins();
    check(result.status === 200 && !result.streamError, "recursive inventory");
    return Object.hasOwn(unpack(result.bytes).Keys, nestedCid);
  };
  check(!await listed(), "retrieval did not pin");
  const boundary = "ph" + randomBytes(16).toString("hex");
  check(!car.includes("--" + boundary), "multipart boundary");
  const body = Buffer.concat([Buffer.from("--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"verified.car\"\r\nContent-Type: application/octet-stream\r\n\r\n"),
    car, Buffer.from("\r\n--" + boundary + "--\r\n")]);
  const reply = await rpc(receiver, importPath, signal, { upload: { body, boundary } });
  const expected = JSON.stringify({Root:{Cid:{"/":nestedCid},PinErrorMsg:""}});
  check(reply.status === 200 && !reply.streamError && /^application\/json(?:; *charset=utf-8)?$/i.test(reply.type) &&
    [expected,expected+"\n"].includes(reply.bytes.toString()), "native import acknowledgement");
  check(await listed() && (await verify(await rpc(receiver, local, signal))).equals(car), "independent recursive readback");
  const stats = await rpc(receiver, "repo/stat?offline=true&timeout=2s", signal, { observer:true });
  const state = unpack(stats.bytes);
  check(stats.status === 200 && !stats.streamError && state.RepoPath === receiver.repo &&
    createHash("sha256").update(await readFile(join(receiver.repo,"datastore_spec"))).digest("hex") ===
      "cb1f1e3c29472474de76bb5210dcd3f2500e91c8d88e3a709d519a754ee2eb6e" &&
    state.Version === "fs-repo@18" && state.RepoSize >= graph.bytes.length && state.StorageMax > 0, "repository reading");
  console.log("Authenticated retrieval, import, inventory and re-export passed", car.length, "CAR bytes", state.RepoSize, "repo bytes");
}

async function transfer(exe, source, receiver, mode, controller) {
  const { signal } = controller;
  const graph = await nestedGraph();
  const complete = mode === "--complete" || mode === "--bound" || receiver.monitored;
  const offered = complete ? graph.blocks : graph.blocks.slice(1);
  const cap = exportLength(nestedCid, graph.blocks);
  check(graph.bytes.length === 6258 && cap === 6621, "fixed payload");
  for (const part of offered) {
    const id = await source.offline(["block", "put", "--cid-codec=" + part.codec, "--mhtype=sha2-256", "--pin=false"], part.bytes);
    check(id.toString().trim() === part.cid.toString(), "unpacked source CID");
  }
  check((await audit(source, offered)).blocks === offered.length, "source baseline");
  check((await audit(receiver, offered)).blocks === 0, "receiver baseline");
  let running = true;
  const monitoring = (async () => {
    while (running && !signal.aborted) {
      const outcomes = await Promise.allSettled([source.measure(), receiver.measure()]);
      for (const outcome of outcomes) if (outcome.status === "rejected") throw outcome.reason;
      await delay(250);
    }
  })().catch(error => { controller.abort(error); });
  try {
    await launch(exe, source, signal, false);
    await launch(exe, receiver, signal, false);
    await topology(source, null, signal);
    await topology(receiver, null, signal);
    const connect = await rpc(receiver, "swarm/connect?arg=" + encodeURIComponent(source.address), signal);
    check(connect.status === 200 && !connect.streamError, "direct connect");
    await topology(receiver, source, signal);
    await topology(source, receiver, signal);
    const limits = { archiveBytes: cap, encodedBytes: 6258, blocks: 8, verificationBytes: cap * 3, milliseconds: 3000 };
    if (receiver.preserve) {
      await preserve(receiver, graph, limits, signal);
      await topology(receiver, source, signal);
      await shutdown(receiver, signal);
      await shutdown(source, signal);
      check(receiver.proofs.length === receiver.requests - 1, "all credentialed requests bound");
      await receiver.offline(["repo","gc"]);
      check((await receiver.text(["pin","ls","--type=recursive","-q",nestedCid])) === nestedCid, "recursive after GC");
      const parser = createArchiveCheck(nestedCid, {blocks:8, encodedBytes:6258, archiveBytes:6621}, signal, graph.blocks);
      parser.push(await receiver.offline(["dag","export","--local-only",nestedCid]));
      check(parser.finish().equals(graph.bytes), "independent offline CAR after GC");
      for (const file of graph.files) {
        check((await receiver.offline(["cat",nestedCid + file.suffix])).equals(file.bytes), "offline file comparison");
      }
      console.log("Reopened offline after GC, all 3 files matched. Bound RPCs",receiver.proofs.length);
      return;
    }
    const profile = receiver.monitored ? await monitoredProfile(receiver, limits, signal) : null;
    const before = profile ? await profile.sample() : await bandwidth(receiver, source, signal);
    const start = performance.now();
    const path = "dag/export?arg=" + nestedCid + "&progress=false";
    if (mode === "--bound" || profile) {
      const denied = await rpc(receiver, path + "&local-only=true", signal, { cap, controlOnly: true });
      check(denied.status === 403, "control scope excludes export");
      console.log("Control credential refused export", denied.status);
    }
    const local = await rpc(receiver, path + "&local-only=true", signal, { cap });
    check((local.status !== 200 || local.streamError) && (await receiver.inventory()).length === 1,
      "local miss without retrieval");
    const session = new AbortController();
    const combined = AbortSignal.any([signal, session.signal]);
    const verifyIdentity = async () => {
      await receiver.checkConfig();
      check((await json(receiver, "id", signal)).ID === receiver.id, "receiver identity");
    };
    if (!profile) await verifyIdentity();
    const reference = createArchiveCheck(nestedCid, { blocks: 8, encodedBytes: 6258, archiveBytes: cap },
      signal, graph.blocks);
    const initial = receiver.received;
    let settled = false;
    let blocksAtCancel, cancelledAt;
    const transferStarted = performance.now();
    const task = (profile ? profile.transfer(reference, combined) :
      rpc(receiver, path + "&timeout=3s", combined, { cap, review: { limits, reference } }))
      .then(result => ({ result }), error => ({ error })).finally(() => { settled = true; });
    if (mode === "--cancel") {
      for (let i = 0; i < 100 && !signal.aborted; i++) {
        const count = (await receiver.inventory()).length - 1;
        if (count > 0 && !settled) {
          blocksAtCancel = count;
          cancelledAt = performance.now();
          session.abort();
          break;
        }
        await delay(15);
      }
    }
    const { result, error } = await task;
    signal.throwIfAborted();
    const elapsed = Math.round(performance.now() - start);
    const delivered = profile ? result?.delivered : receiver.received - initial;
    const report = result?.report;
    console.log("Scoped export ms / status / trailer / decision / delivered / admitted / verified",
      Math.round(performance.now() - transferStarted), result?.status, result?.trailer, report?.status,
      delivered, report?.usage?.admitted, report?.verifiedBytes);
    if (report) check(report.writeAuthorized === false && report.usage?.received === delivered &&
      report.verifiedBytes === (complete ? 6258 : 0), "reader accounting");
    if (complete) {
      check(result?.status === 200 && !result.streamError && delivered === cap &&
        report.status === "verified-content" && report.summary.blocks === 8 && report.usage.admitted === cap,
        "complete CAR");
      check(reference.finish().equals(graph.bytes), "verified CAR");
    } else if (mode === "--cancel") {
      console.log("Abort terminal event / blocks at cancel / wait ms", error?.name, blocksAtCancel,
        cancelledAt === undefined ? null : Math.round(performance.now() - cancelledAt));
      check(session.signal.aborted && blocksAtCancel > 0 &&
        (report?.status === "cancelled" || error?.name === "AbortError"), "client cancellation");
    } else {
      check(result && (result.status !== 200 || result.streamError || delivered < cap) &&
        report.status === "rejected", "incomplete CAR");
      let refused = false;
      try { reference.finish(); } catch { refused = true; }
      check(refused, "partial archive refusal");
    }
    if (profile) {
      await delay(1500, undefined, { signal });
      await profile.finish();
    } else {
      await verifyIdentity();
      const after = await bandwidth(receiver, source, signal);
      await delay(300, undefined, { signal });
      const early = await bandwidth(receiver, source, signal);
      await delay(1200, undefined, { signal });
      const final = await bandwidth(receiver, source, signal);
      console.log("Receiver peer counters before / settled / +300ms / +1500ms", before, after, early, final);
    }
    console.log("Export ms / response body bytes / verified encoded", elapsed, delivered, complete ? graph.bytes.length : 0);
    await topology(receiver, source, signal);
    await topology(source, receiver, signal);
  } finally {
    running = false;
    await monitoring;
    if (signal.aborted) console.log("Pair stopped", signal.reason?.name, source.usage(), receiver.usage());
  }
  signal.throwIfAborted();
  await shutdown(receiver, signal);
  if (receiver.owner) {
    receiver.owner.stop();
    const times = receiver.proofs.sort((a, b) => a - b);
    check(times.length === receiver.requests - 1, "all authenticated receiver requests bound");
    console.log("Socket proofs / median ms / maximum ms", times.length,
      times[Math.floor(times.length / 2)].toFixed(2), times.at(-1).toFixed(2));
  }
  await shutdown(source, signal);
  const stored = await audit(receiver, offered);
  console.log("Post-shutdown unpinned cache", stored);
  check(stored.blocks > 0 && (complete ? stored.blocks === 8 : stored.blocks < 8), "cache extent");
  check((await audit(source, offered)).blocks === offered.length, "unchanged source");
  const warm = await receiver.offline(["dag", "export", "--local-only", nestedCid])
    .catch(error => { if (complete || error.killed || error.code !== 1) throw error; return null; });
  if (complete) {
    const parser = createArchiveCheck(nestedCid, { blocks: 8, encodedBytes: 6258, archiveBytes: cap }, signal, graph.blocks);
    parser.push(warm);
    check(parser.finish().equals(graph.bytes), "warm export");
  } else if (warm) {
    // A successful process exit can still return a prefix. Require independent
    // rejection of that output, even after an explicit local-only request.
    const parser = createArchiveCheck(nestedCid, { blocks: 8, encodedBytes: 6258, archiveBytes: cap }, signal);
    let refused = false;
    try { parser.push(warm); parser.finish(); } catch { refused = true; }
    signal.throwIfAborted();
    check(refused, "incomplete offline output accepted");
    console.log("Offline export exit 0, rejected bytes", warm.length);
  } else console.log("Offline export nonzero exit");
  console.log("Source / receiver scratch", source.usage(), receiver.usage(), "RPC calls", source.requests, receiver.requests);
}

async function mixedReadback(peer, signal) {
  const { root, parts } = await mixedReviewGraph(randomBytes(128));
  const blocks = [...parts, root];
  for (const part of blocks) {
    const id = await peer.offline(["block", "put", "--cid-codec=" + part.codec, "--mhtype=sha2-256", "--pin=false"], part.bytes);
    check(id.toString().trim() === part.cid.toString(), "generated block");
  }
  for (const cid of [root.cid.toV0(), root.cid]) {
    const id = cid.toString();
    const length = exportLength(id, [...parts, { ...root, cid }]);
    const bytes = await peer.offline(["dag", "export", "--local-only", id]);
    check(bytes.length === length, "mixed export length");
    const report = await reviewPreservationInput(id, Readable.from([bytes]), { archiveBytes: length,
      encodedBytes: root.size, blocks: 3, verificationBytes: 3 * length, milliseconds: 2000 }, signal);
    check(report.summary.cid === id && report.summary.files === 2 && report.summary.blocks === 3 &&
      report.summary.encodedBytes === root.size && report.summary.logicalBytes === 128 &&
      !report.exceedsVerificationBudget && report.writeAuthorized === false, "mixed graph");
    console.log("Root version / CAR / encoded / logical", cid.version, length, root.size, report.summary.logicalBytes);
  }
  const cache = await audit(peer, blocks);
  check(cache.blocks === 3 && cache.encoded === root.size, "offline cache");
  console.log("Unpinned generated site, both root encodings", peer.usage());
}

async function checkObserver(exe, peer, signal, offline) {
  peer.observerTest = peer.monitored = true;
  await configure(peer, "/key/swarm/psk/1.0.0/\n/base16/\n" + randomBytes(32).toString("hex") + "\n", false);
  await launch(exe, peer, signal, offline);
  if (!offline) await topology(peer, null, signal);
  const anonymous = await rpc(peer, "version", signal, { authorized: false });
  check([401,403].includes(anonymous.status), "anonymous version");
  const denied = await rpc(peer, "swarm/peers", signal, { observer: true });
  check([401,403].includes(denied.status), "observer route restriction");
  let failures = 0;
  let first, roots;
  for (const [key, path] of Object.entries(observerPaths)) {
    check(path.startsWith("/api/v0/"), "observer path");
    const result = await rpc(peer, path.slice(8), signal, { observer: true });
    if (result.status !== 200 || result.streamError) {
      const noReporter = /offline|not online|not running|daemon is not|bandwidth reporter/i.test(result.bytes.toString());
      // A fully offline daemon has no bandwidth reporter. Keep missing values
      // unavailable, and require a real report in both private network modes.
      if (offline && key === "traffic" && result.status === 400 && !result.streamError && noReporter) {
        console.log("Offline Kubo returned 400 for bandwidth. No sample reported.");
        continue;
      }
      console.log("Observer denial", key, result.status, noReporter ? "offline" : "other", result.streamError);
      failures++;
      continue;
    }
    const body = unpack(result.bytes);
    if (key === "version") check(body.Version === "0.43.1", "observer version binding");
    if (key === "identity") check(body.ID === peer.id, "observer identity binding");
    if (key === "traffic") first = counters(body);
    if (key === "roots") roots = inventory(body);
    if (key === "repository") check(Number.isSafeInteger(body.RepoSize) && body.RepoSize > 0 &&
      Number.isSafeInteger(body.StorageMax) && body.StorageMax >= body.RepoSize, "repository counters");
  }
  if (peer.activity) {
    check(first && roots === 1 && !failures, "observer baseline");
    await delay(Math.max(0, 60020 - (performance.now() - first.at)), undefined, { signal });
    const read = async key => {
      const result = await rpc(peer, observerPaths[key].slice(8), signal, {observer:true});
      check(result.status === 200 && !result.streamError, "activity read");
      return unpack(result.bytes);
    };
    const last = counters(await read("traffic"));
    check((await read("identity")).ID === peer.id, "activity final identity");
    console.log("Measured private loopback", snapshot("0.43.1",first,last,roots));
  }
  console.log("Observer paths / anonymous version / excluded read", Object.keys(observerPaths).length,
    anonymous.status, denied.status);
  await peer.checkConfig();
  if (!offline) await topology(peer, null, signal);
  await shutdown(peer, signal);
  check(peer.proofs.length === peer.requests - 2, "observer socket count");
  await peer.verifyEmpty();
  console.log("Observer / RPCs / proofs", peer.usage(), peer.requests, peer.proofs.length);
  check(failures === 0, "observer routes");
}

async function pair(mode) {
  const exe = await qualifiedKubo();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), mode === "--activity" ? 90000 : 45000);
  const { signal } = controller;
  const temp = await realpath(tmpdir());
  const parent = await mkdtemp(join(temp, "pinhive-peers-"));
  const peers = [];
  try {
    const source = await prepare(exe, parent, "source", signal);
    source.activity = mode === "--activity";
    if (mode === "--offline-observer" || mode === "--private-observer" || source.activity) {
      peers.push(source);
      return await checkObserver(exe, source, signal, mode === "--offline-observer");
    }
    if (mode === "--offline-mixed") return await mixedReadback(source, signal);
    const receiver = await prepare(exe, parent, "receiver", signal);
    peers.push(source, receiver);
    check(source.id !== receiver.id, "distinct identities");
    if (mode === "--offline-preflight") return await preflight(source, receiver);
    const key = "/key/swarm/psk/1.0.0/\n/base16/\n" + randomBytes(32).toString("hex") + "\n";
    await configure(source, key, false);
    receiver.preserve = receiver.observerTest = mode === "--preserve";
    receiver.monitored = mode === "--monitored" || receiver.preserve;
    await configure(receiver, key, true, mode === "--bound" || receiver.monitored);
    await launch(exe, source, signal, true);
    console.log("Offline RPC checks passed");
    await shutdown(source, signal);
    await transfer(exe, source, receiver, mode, controller);
  } finally {
    clearTimeout(timer);
    for (const peer of peers) peer.owner?.stop();
    for (const peer of peers) if (peer.child && peer.child.exitCode === null) peer.child.kill();
    await Promise.all(peers.map(peer => peer.closed));
    check(dirname(parent) === temp && await realpath(parent) === parent, "cleanup scope");
    await rm(parent, { recursive: true, maxRetries: 2 });
    check(await missing(parent), "cleanup");
    console.log("Pair cleanup passed.");
  }
}
if (process.argv.length === 3 && ["--activity", "--private-observer", "--offline-observer", "--offline-preflight", "--offline-mixed", "--complete", "--partial", "--cancel", "--bound", "--monitored", "--preserve"].includes(process.argv[2])) {
  try { await pair(process.argv[2]); }
  catch (error) {
    console.error(error.message.startsWith("Peer qualification stopped at ") ? error.message :
      "Peer qualification failed", error.name, error.killed === true, error.stack?.match(/peers\.mjs:\d+/)?.[0]);
    process.exitCode = 1;
  }
}
/* END: Two disposable repositories */
