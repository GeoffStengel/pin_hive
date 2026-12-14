import { approvedReadings, integratedOrigin, openStatusBridge, websiteOrigin } from "./bridge.mjs";

// The private host is a construction-time capability. Neither stdin commands
// nor a web request can install or replace one. Distributed builds omit it.
export function websiteController({ version, integrated, send, stop, operations, intercept, now, wall }) {
  let bridge;
  async function launch(snapshot) {
    await bridge?.close(false);
    bridge = null;
    let ended = false;
    bridge = await openStatusBridge({
      operations, nodeHash: operations?.nodeHash, intercept, now, wall,
      site: integrated ? integratedOrigin : websiteOrigin, version, snapshot,
      requestReading: integrated ? id => send("read-request", id) : undefined,
      report: data => {
        if (data.state === "approval") send("approval", data.id, data.code, data.seconds);
        else if (data.state !== "ended" || !ended) {
          ended ||= data.state === "ended";
          send(data.state);
        }
      }
    });
    send("ready", bridge.point, bridge.launch);
  }

  async function dispatch(command) {
    if (command === "exit") return stop();
    if (command === "revoke" || command === "revoke node-changed") {
      if (bridge) bridge.decide("revoke", command.endsWith("node-changed") ? "node-changed" : undefined);
      else if (integrated) send("ended");
      return;
    }
    const snapshot = /^(launch|refresh) ([1-9][0-9]{11,14}) ([1-9][0-9]{0,4}) ([0-9]{1,3}(?:\.[0-9]{1,3}){2})$/.exec(command ?? "");
    if (integrated && snapshot) {
      const value = { observedAt: Number(snapshot[2]), remainingMs: Number(snapshot[3]), kuboVersion: snapshot[4] };
      if (snapshot[1] === "launch") {
        try { await launch(value); } catch (error) {
          // Pass only a recovery category over IPC. Never export OS error text or node details.
          send("unavailable", error.code === "EADDRINUSE" ? "port-busy" :
            error.code === "INVALID_SNAPSHOT" && ["snapshot-clock", "snapshot-version", "snapshot-expired",
              "snapshot-rejected"].includes(error.reason) ? error.reason : "bridge-unavailable");
        }
      } else bridge?.refresh(value);
      return;
    }
    const missing = integrated && /^skip ([0-9a-f]{64})$/.exec(command ?? "");
    if (bridge && missing) return bridge.completeReading(missing[1]);
    const details = integrated && /^(allow|reading) ([0-9a-f]{64}) ([DS]) ([AN]) (-|[A-Za-z0-9_-]{1,11200})(?: ([0-9]{13,15}) ([0-9]{5}) ([0-9]{1,16}) ([0-9]{1,16}))?$/.exec(command ?? "");
    if (bridge && details) {
      const sample = details[6] ? { observedAt: Number(details[6]), intervalMs: Number(details[7]),
        incoming: Number(details[8]), outgoing: Number(details[9]) } : null;
      const readings = approvedReadings(details[5], details[3] === "D", sample, Date.now(), details[4] === "A");
      return details[1] === "allow" ? bridge.decide("allow", details[2], readings) : bridge.completeReading(details[2], readings);
    }
    const decision = /^(allow|reject) ([0-9a-f]{64})$/.exec(command ?? "");
    if (!bridge || !decision) return stop(2);
    bridge.decide(decision[1], decision[2]);
  }
  return Object.freeze({ launch, dispatch, close: notify => bridge?.close(notify) });
}

// Both profiles consume exactly the same inherited, sequenced native pipe.
// No wire field selects the controller or supplies an operation capability.
export function runWebsiteWorker({ version, openSite, createController = websiteController,
    stdin = process.stdin, stdout = process.stdout, exit = code => process.exit(code) }) {
  let site, controller, channel, sent = 0, received = 0, closing = false, integrated = false;
  const input = Buffer.alloc(11600);
  let used = 0;
  let queue = Promise.resolve();
  async function stop(code = 0) {
    if (closing) return;
    closing = true;
    input.fill(0);
    clearTimeout(deadline);
    site?.close();
    await controller?.close();
    exit(code);
  }
  const deadline = setTimeout(() => stop(1), 5000);
  function send(...fields) {
    if (!closing) stdout.write([channel, ++sent, ...fields].join("|") + "\n");
  }
  async function start() {
    controller = createController({ version, integrated, send, stop });
    site = await openSite(integrated);
    if (closing) return site.close();
    clearTimeout(deadline);
    if (integrated) send("site");
    else {
      await controller.launch();
      setTimeout(stop, 15 * 60_000).unref();
    }
  }

  stdin.on("data", chunk => {
    if (closing) return;
    for (let i = 0; i < chunk.length; i++) {
      const byte = chunk[i];
      chunk[i] = 0;
      if (byte > 126 || (byte < 32 && byte !== 10 && byte !== 13)) return stop(2);
      if (byte !== 10) {
        if (used >= (integrated ? input.length : 512)) return stop(2);
        input[used++] = byte;
        continue;
      }
      const length = input[used - 1] === 13 ? used - 1 : used;
      const frame = input.subarray(0, length);
      const last = frame.lastIndexOf(124);
      const hasSecret = last > 4 && frame.toString("ascii", last - 4, last) === " key";
      const line = frame.toString("ascii", 0, hasSecret ? last : length);
      const secret = hasSecret ? Buffer.from(frame.subarray(last + 1)) : undefined;
      input.fill(0, 0, used);
      used = 0;
      if (line.includes("\r")) return stop(2);
      if (!channel) {
        const hello = /^HELLO ([0-9a-f]{64})( STATIC)?$/.exec(line);
        if (!hello) return stop(2);
        channel = hello[1];
        integrated = Boolean(hello[2]);
        queue = start().catch(() => stop(1));
        if (closing) return;
        continue;
      }
      const [nonce, sequence, command, ...extra] = line.split("|");
      if (nonce !== channel || sequence !== String(++received) || extra.length ||
          !command || command.length > (integrated ? 11500 : 256)) return stop(2);
      if (secret && (!/^reply [a-f0-9]{32} key$/.test(command) || secret.length !== 64)) {
        secret.fill(0);
        return stop(2);
      }
      queue = queue.then(() => !closing && controller.dispatch(command, secret))
        .finally(() => secret?.fill(0)).catch(() => stop(2));
    }
  });
  stdin.once("end", () => stop());
  stdin.once("error", () => stop(2));
  stdout.once("error", () => stop(2));
  return Object.freeze({ stop });
}
