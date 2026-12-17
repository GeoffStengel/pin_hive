import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, realpath } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { pristineConnection } from "../pinning/transport.mjs";

// In-memory test host for the native class. Only port numbers cross its
// request pipe. One pending proof, one response, never reuse after failure.
const shellHash = "f2833e07a5a7d59153ffc63db83bd6b62f6c63ffd8b5b5099a2feadf6b605336";
export async function holdOwner(pid, port, image, hash, session, activity = false) {
  const shell = process.env.PINHIVE_TEST_PWSH;
  session.throwIfAborted();
  if (!shell || await realpath(shell) !== shell ||
      createHash("sha256").update(await readFile(shell)).digest("hex") !== shellHash)
    throw Error("Unverified test runtime");
  const child = spawn(shell, ["-NoProfile", "-NonInteractive", "-File",
    fileURLToPath(new URL("./connected-owner.ps1", import.meta.url)), String(pid), String(port), image, hash],
    { windowsHide: true, timeout: activity ? 85000 : 45000, stdio: ["pipe", "pipe", "pipe"] });
  let pending, failed = false, sequence = 0, line = "";
  const stop = () => {
    if (failed) return;
    failed = true;
    session.removeEventListener("abort", stop);
    child.kill();
    pending?.reject(Error("Unverified owner"));
  };
  for (const stream of [child, child.stdin, child.stdout, child.stderr]) stream.on("error", stop);
  child.once("exit", stop);
  child.stderr.on("data", stop);
  session.addEventListener("abort", stop, { once: true });
  child.stdout.on("data", bytes => {
    if (!pending || bytes.length + line.length > 32) return stop();
    line += bytes.toString("utf8");
    if (line.endsWith("\n")) {
      pending.resolve(line.replace(/\r?\n$/, ""));
      line = "";
    }
  });
  async function receive(signal, client) {
    if (failed || pending || session.aborted || signal.aborted) {
      stop();
      throw Error("Unverified owner");
    }
    // Test-only class loading happens before any socket or credential.
    const lifetime = AbortSignal.any([signal, AbortSignal.timeout(client ? 3000 : 8000)]);
    lifetime.addEventListener("abort", stop, { once: true });
    pending = Promise.withResolvers();
    try {
      if (client) child.stdin.write(String(client) + "\n");
      const value = await pending.promise;
      lifetime.throwIfAborted();
      if (failed) throw Error("Unverified owner");
      return value;
    } finally {
      pending = undefined;
      lifetime.removeEventListener("abort", stop);
    }
  }
  const stamp = await receive(session);
  if (!/^[1-9]\d{12}$/.test(stamp) || Number(stamp) > Date.now()) {
    stop();
    throw Error("Unverified epoch");
  }
  return Object.freeze({ epoch: Number(stamp) / 1000, stop,
    async confirm(socket, serverPort, expectedPid, signal) {
      try {
        if (serverPort !== port || pid !== expectedPid || sequence >= 18) throw Error();
        const check = pristineConnection(socket, port, pid, signal);
        if (await receive(signal, check.client) !== "verified-" + (++sequence)) throw Error();
        check.recheck();
      } catch { stop(); throw Error("Unverified socket"); }
    }
  });
}
