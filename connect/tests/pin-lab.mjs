import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, realpath } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";

/* START: Private inherited pipes. Status consent cannot approve a pin. */
export async function startLab(browser = false, directory = false) {
  const hash = process.env.PINHIVE_LAB_HASH;
  if (!/^[A-F0-9]{64}$/.test(hash)) throw Error("Build the isolated shell first");
  const path = fileURLToPath(new URL("../.build/pin-lab/" + hash + ".exe", import.meta.url));
  if (await realpath(path) !== path || createHash("sha256").update(await readFile(path)).digest("hex").toUpperCase() !== hash) {
    throw Error("Unexpected qualification host");
  }
  const mode = browser ? (directory ? "--offline-application-directory" : "--offline-browser") : "--offline-directory";
  const child = spawn(path, [mode], {
    stdio: ["pipe", "pipe", "ignore"], env: { SystemRoot: process.env.SystemRoot }, timeout: 90000
  });
  const cancellation = new AbortController();
  const abort = () => cancellation.abort();
  child.stdin.on("error", abort);
  const exit = new Promise(resolve => {
    child.once("error", () => { abort(); resolve(-1); });
    child.once("close", code => { abort(); resolve(code); });
  });
  const output = createInterface({ input: child.stdout });
  let next;
  output.on("line", value => {
    if (value === "cancel") { abort(); if (next?.expected !== value) next?.reject(Error("Review cancelled")); }
    if (next?.expected === value) next.resolve();
    else if (value !== "cancel") { abort(); next?.reject(Error("Unexpected lab status")); }
  });
  async function expect(expected, command, timeout = 10000) {
    const step = Promise.withResolvers();
    next = { ...step, expected };
    const timer = setTimeout(() => step.reject(Error("Lab timeout")), timeout);
    if (command) child.stdin.write(command + "\n");
    try {
      await Promise.race([step.promise, exit.then(() => { throw Error("Lab disconnected"); })]);
    } finally { clearTimeout(timer); next = undefined; }
  }
  async function close() {
    child.stdin.end();
    const timer = setTimeout(() => child.kill(), 4000);
    try { return await exit; } finally { clearTimeout(timer); }
  }
  try { await expect("ready"); } catch (error) { await close(); throw error; }
  return {
    signal: cancellation.signal, close,
    async review({ id, code, seconds }) {
      if (!browser || !/^[a-f0-9]{64}$/.test(id) || !/^[A-F0-9]{8}$/.test(code) ||
          !Number.isSafeInteger(seconds) || seconds < 1 || seconds > 120) throw Error("Invalid status review");
      await expect("approved " + id, ["approval", id, code, Math.min(seconds, 45)].join("|"), 45000);
      cancellation.signal.throwIfAborted();
      return id;
    },
    async staged(cancel) {
      await expect("staged", "staged");
      if (cancel && !cancellation.signal.aborted) await expect("cancel", "exercise-cancel");
    },
    recover: () => expect("recovering", "recover"),
    async release() {
      await expect("released", browser ? "verified" : "unresolved");
      if (await close() !== 0) throw Error("Lab failed to release");
    }
  };
}
/* END: Private inherited pipes */
