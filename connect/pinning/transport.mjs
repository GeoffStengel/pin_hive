import { request, Server } from "node:http";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { parseRawFeedCid } from "../../js/gateway.js";

/* START: Loopback-only synthetic wire fixture. No Kubo endpoints or caller URLs. */
const host = "127.0.0.1";
const headerLimit = 2048;

export function fixtureTransport(server, budget = 2 * 1024 * 1024) {
  const address = server instanceof Server && server.address();
  if (address?.address !== host || !(address.port >= 1024) || address.port === 5001 ||
      !Number.isSafeInteger(budget) || budget < 1 || budget > 2097152) throw Error("Invalid fixture");
  let spent = 0, sent = 0, received = 0, calls = 0, pending;

  async function exchange(route, cid, signal, limit, body = Buffer.alloc(0)) {
    signal.throwIfAborted();
    if (pending || server.address()?.port !== address.port || parseRawFeedCid(cid) !== cid ||
        !Number.isSafeInteger(limit) || limit < 1 || limit > 262144 || body.length > 262144 || calls >= 64 || spent + body.length + limit + 2 * headerLimit > budget) {
      throw Error("Transport limit");
    }
    pending = Promise.withResolvers();
    calls++;
    try {
      return await new Promise((resolve, reject) => {
        let socket, result, failure;
        const req = request({ host, port: address.port, path: "/fixture/" + route + "/" + cid,
          method: "POST", agent: false, signal: AbortSignal.any([signal, AbortSignal.timeout(3000)]),
          highWaterMark: Math.min(16384, headerLimit + limit),
          maxHeaderSize: headerLimit, headers: { Connection: "close", "Content-Length": body.length,
            "Accept-Encoding": "identity" } });
        function fail() {
          failure = Error("Fixture transport failed");
          req.destroy();
          socket?.destroy();
        }
        req.on("socket", value => {
          socket = value;
          // Count raw HTTP traffic even before headers finish or a body is accepted.
          socket.prependListener("data", () => {
            if (socket.bytesRead > headerLimit + limit ||
                spent + socket.bytesRead + socket.bytesWritten > budget) {
              socket.pause();
              fail();
            }
          });
        });
        req.on("error", error => { failure = error; });
        req.on("upgrade", fail);
        req.on("information", fail);
        req.on("response", res => {
          res.on("error", fail);
          const headers = res.headersDistinct;
          const length = Number(headers["content-length"]?.[0]);
          if (socket.remoteAddress !== host || socket.remotePort !== address.port ||
              res.statusCode !== 200 || !Number.isSafeInteger(length) || length < 1 || length > limit ||
              headers["content-length"]?.length !== 1 || headers["transfer-encoding"] ||
              headers["content-encoding"] || headers.location || socket.bytesRead > headerLimit + length) {
            return fail();
          }
          const buffer = Buffer.alloc(length);
          let offset = 0;
          res.on("data", chunk => {
            if (offset + chunk.length > length || socket.bytesRead > length + headerLimit) return fail();
            buffer.set(chunk, offset);
            offset += chunk.length;
          });
          res.on("end", () => {
            if (!res.complete || offset !== length) return fail();
            result = buffer;
          });
        });
        // Settle after cancellation has torn down the request. Charge failed calls too.
        req.on("close", () => {
          if (socket) {
            received += socket.bytesRead;
            sent += socket.bytesWritten;
            spent = received + sent;
          }
          if (failure || !result || signal.aborted || spent > budget) {
            reject(signal.reason ?? failure ?? Error("Incomplete fixture response"));
          } else resolve(result);
        });
        req.end(body);
      });
    } finally {
      pending.resolve();
      pending = undefined;
    }
  }

  function block(route, cid, signal, size) {
    const cancel = new AbortController();
    return new ReadableStream({
      async start(controller) {
        const bytes = await exchange(route, cid, AbortSignal.any([signal, cancel.signal]), size);
        controller.enqueue(bytes);
        controller.close();
      },
      cancel() { cancel.abort(); }
    });
  }

  return {
    synthetic: true,
    usage: () => ({ calls, spent, received, sent, busy: !!pending }),
    drained: () => pending?.promise,
    inspect: async (cid, signal) => JSON.parse(await exchange("inspect", cid, signal, 512)),
    retrieve: (cid, signal, size) => block("retrieve", cid, signal, size),
    offline: (cid, signal, size) => block("offline", cid, signal, size),
    async commit(intent, bytes, signal) {
      if (bytes.length !== intent.bytes ||
          (await exchange("commit", intent.cid, signal, 2, bytes)).toString() !== "ok") {
        throw Error("Unconfirmed fixture write");
      }
    }
  };
}
/* END: Loopback-only synthetic wire fixture */

/* START: Isolated Windows transport ownership check */
// Check the server end of this established TCP connection before releasing
// any export credential. A listener lookup before connect would race reuse.
// The expected process must be held by the trusted host for this whole call.
export function pristineConnection(socket, port, expectedPid, signal) {
  signal.throwIfAborted();
  const client = socket.localPort;
  const matches = () => socket.readyState === "open" && !socket.destroyed &&
    socket.remoteAddress === host && socket.localAddress === host && socket.localPort === client &&
    socket.remotePort === port && socket.bytesRead === 0 && socket.bytesWritten === 0;
  if (process.platform !== "win32" || !matches() || port === 5001 ||
      ![port, client].every(n => Number.isInteger(n) && n > 1024 && n <= 65535) ||
      !Number.isSafeInteger(expectedPid) || expectedPid <= 0) throw Error("Unverified socket");
  return Object.freeze({ client, recheck() {
    signal.throwIfAborted();
    if (!matches()) throw Error("Unverified socket");
  } });
}

export async function confirmLoopbackOwner(socket, port, expectedPid, signal) {
  const { client, recheck } = pristineConnection(socket, port, expectedPid, signal);
  const script = "$ErrorActionPreference='Stop'; " +
    "$rows=@(Get-NetTCPConnection -LocalAddress 127.0.0.1 -RemoteAddress 127.0.0.1 " +
    "-State Established -LocalPort " + port + " -RemotePort " + client + "); " +
    "if ($rows.Count -ne 1) { exit 1 }; [Console]::Write($rows[0].OwningProcess)";
  const { stdout, stderr } = await promisify(execFile)(
    join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe"),
    ["-NoProfile", "-NonInteractive", "-Command", script],
    { signal, windowsHide: true, timeout: 3000, maxBuffer: 1024 });
  signal.throwIfAborted();
  if (stderr || stdout !== String(expectedPid)) throw Error("Unverified socket");
  recheck();
}
/* END: Isolated Windows transport ownership check */
