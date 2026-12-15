import { request } from "node:http";
import { authorizeSocket, observerResponseAllowed } from "./read.mjs";
import { check, unpack } from "./status.mjs";
import { reviewRoot } from "../pinning/car.mjs";
import { cidIdentity } from "../../js/cid.js";

// Private host only. No default credential, discovery, path or retry. In
// particular, offline=true alone does not qualify a non-retrieving scope.
// The owner must independently enforce cache-only export and pin operations.
export function desktopOperations({ authorize, authorizeCache, authorizeRetrieval, authorizePin, capacity,
    open = request }) {
  const grants = [authorizeCache, authorizeRetrieval, authorizePin].filter(fn => fn !== undefined);
  check(grants.length && grants.every(fn => typeof fn === "function" && fn !== authorize) &&
    new Set(grants).size === grants.length && typeof authorizeCache === "function", "Invalid scopes");
  const pending = new Set();
  function post(path, descriptor, authorize, signal, guard) {
    signal.throwIfAborted();
    check(!pending.size, "Pending socket");
    return new Promise((resolve, reject) => {
      let sent = false;
      const accept = descriptor.action === "pin" ? "application/json" : "application/vnd.ipld.car, application/octet-stream";
      const req = open({ host: "127.0.0.1", port: 5001, family: 4, method: "POST", path,
        agent: false, signal, maxHeaderSize: 8192, headers: { Accept: accept,
          "Content-Length": "0", "Accept-Encoding": "identity", Connection: "close" } }, res => {
        if (!sent || signal.aborted || res.socket?.remoteAddress !== "127.0.0.1" ||
            res.socket.remotePort !== 5001 || res.statusCode !== 200) {
          res.destroy();
          reject(Error("Unavailable"));
          return;
        }
        res.on("error", reject);
        resolve(res);
      });
      const done = Promise.withResolvers();
      pending.add(done.promise);
      req.once("close", () => {
        pending.delete(done.promise);
        done.resolve();
        reject(Error("Closed"));
      });
      req.on("error", reject);
      req.on("upgrade", (_, socket) => { socket.destroy(); reject(Error("Upgrade")); });
      req.on("information", () => req.destroy(Error("Unexpected response")));
      authorizeSocket(req, signal, path, accept, (port, active) => authorize(Object.freeze(descriptor), port, active),
        () => { guard(); sent = true; });
    });
  }
  const drained = async () => { await Promise.all([...pending]); };
  const exportCar = (action, authorize) => async (root, cap, signal) => {
    const cid = reviewRoot(root);
    check(Number.isSafeInteger(cap) && cap > 0 && cap <= 104857600, "Invalid budget");
    const cache = action === "cache";
    if (!cache) check(await capacity({ action, cid, bytes: cap }, signal) === true, "No retrieval capacity");
    await drained();
    return post("/api/v0/dag/export?arg=" + encodeURIComponent(cid) +
      (cache ? "&offline=true" : "") + "&timeout=25s", { action, cid, cap }, authorize, signal,
      () => signal.throwIfAborted());
  };
  const result = { localExport: exportCar("cache", authorizeCache) };
  if (authorizeRetrieval) {
    check(typeof capacity === "function", "Missing resource admission");
    result.retrieveExport = exportCar("retrieve", authorizeRetrieval);
  }
  if (authorizePin) {
    check(!!authorizeRetrieval, "Missing retrieval scope");
    result.writer = Object.freeze({ drained,
      checkCapacity: (intent, signal) => capacity({ action: "pin", intent, bytes: intent.bytes }, signal),
      async commit(intent, signal, guard) {
        const cid = reviewRoot(intent.cid);
        check(intent.operation === "pin-recursive" && intent.scope === "reviewed-car-v1", "Invalid intent");
        await drained();
        guard();
        const res = await post("/api/v0/pin/add?arg=" + encodeURIComponent(cid) +
          "&recursive=true&progress=false&offline=true&fast-provide-root=false&fast-provide-dag=false&timeout=20s", { action: "pin", intent },
          authorizePin, signal, guard);
        try {
          const chunks = [];
          let length = 0;
          check(observerResponseAllowed(res, 4096), "Invalid acknowledgment");
          for await (const part of res) {
            guard();
            check(Buffer.isBuffer(part) && (length += part.length) <= 4096, "Oversize acknowledgment");
            chunks.push(part);
          }
          guard();
          check(observerResponseAllowed(res, 4096, length), "Incomplete acknowledgment");
          const ack = unpack(Buffer.concat(chunks));
          check(Object.keys(ack).length === 1 && Array.isArray(ack.Pins) && ack.Pins.length === 1 &&
            cidIdentity(ack.Pins[0]) === cidIdentity(cid), "Unexpected acknowledgment");
        } finally { res.destroy(); }
      }
    });
  }
  return Object.freeze(result);
}
