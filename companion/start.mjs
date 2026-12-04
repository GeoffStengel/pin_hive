import { createInterface } from "node:readline";
import { resolve } from "node:path";
import { Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import { COMPANION_HOST, COMPANION_PORT } from "../js/companion-config.js";
import { startCompanion, validPairingPhrase } from "./server.mjs";
import { requireLoopbackOrigin } from "./kubo.mjs";

/* START: Interactive terminal pairing and startup */
function askPairingPhrase() {
  const muted = new Writable({ write(_chunk, _encoding, callback) { callback(); } });
  const terminal = createInterface({ input: process.stdin, output: muted, terminal: true, historySize: 0 });
  process.stdout.write("Enter a private pairing phrase (24–128 characters, input hidden) and press Enter: ");
  return new Promise((resolve, reject) => {
    terminal.once("close", () => reject(new Error("Companion startup cancelled.")));
    terminal.once("SIGINT", () => terminal.close());
    terminal.question("", (answer) => {
      resolve(answer);
      terminal.close();
    });
  }).finally(() => process.stdout.write("\n"));
}

export async function runLocalEnvironment({ dev, readPhrase = askPairingPhrase, companionPort = COMPANION_PORT }) {
  const kuboOrigin = requireLoopbackOrigin(process.env.PINHIVE_KUBO_RPC ?? "http://127.0.0.1:5001", "The Kubo RPC endpoint");
  const phrase = await readPhrase();
  if (!validPairingPhrase(phrase)) throw new Error("Choose a private pairing phrase of 24 to 128 characters.");
  let devSite;
  try {
    if (dev) devSite = await import("../tools/dev.mjs");
    const siteOrigin = requireLoopbackOrigin(process.env.PINHIVE_SITE_ORIGIN ?? devSite?.origin ?? "http://127.0.0.1:8000", "The PinHive site");
    if (devSite && siteOrigin !== devSite.origin) {
      throw new Error("PINHIVE_SITE_ORIGIN must match the development site's address when using --dev.");
    }
    const bandwidthFile = fileURLToPath(new URL("../.pinhive/bandwidth-v1.json", import.meta.url));
    const companion = await startCompanion({ siteOrigin, kuboOrigin, phrase, port: companionPort, bandwidthFile });
    return { companion, siteOrigin };
  } catch (error) {
    devSite?.server.close();
    throw error;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (!process.stdin.isTTY) {
      throw new Error("Start the companion in an interactive terminal. In Windows Git Bash, run winpty node.exe companion/start.mjs.");
    }
    const dev = process.argv.includes("--dev");
    const { siteOrigin } = await runLocalEnvironment({ dev });
    console.log(`PinHive companion listening on http://${COMPANION_HOST}:${COMPANION_PORT} for ${siteOrigin}. Press Ctrl+C to stop.`);
    if (dev) console.log(`Open PinHive at ${siteOrigin}/`);
  } catch (error) {
    console.error(error.code === "EADDRINUSE" ? `Port ${error.port} is already in use on loopback.` : error.message);
    process.exitCode = 1;
  }
}
/* END: Interactive terminal pairing and startup */
