import { readFile } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { filesForRelease, readPublicFile, viewerFiles } from "../../tools/release.mjs";
import { clientPath, connectApplication, developmentClient, developmentStyles, insertStatusPanel } from "./development.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const media = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".png": "image/png", ".txt": "text/plain; charset=utf-8" };
const { version } = JSON.parse(await readFile(new URL("../../package.json", import.meta.url), "utf8"));
export async function localEntries() {
  const entries = new Map();
  let size = 0;
  const statusStyles = await developmentStyles();
  for (const path of [...filesForRelease(version), ...viewerFiles]) {
    const bytes = await readPublicFile(root, path);
    const body = path === "index.html" ? insertStatusPanel(bytes) :
      path === "js/script.js" ? connectApplication(bytes) :
      path === "css/style.css" ? Buffer.concat([bytes, Buffer.from("\n"), statusStyles]) : bytes;
    const mime = media[path === "LICENSE" ? ".txt" : extname(path)];
    const route = path === "index.html" ? "/" : "/" + path;
    if (!mime || entries.has(route) || (size += body.length) > 2_000_000) throw Error("Unexpected local website assets");
    entries.set(route, [mime, body]);
  }
  if (entries.has(clientPath)) throw Error("Duplicate local client");
  const client = await developmentClient();
  const actions = await readPublicFile(root, "connect/website/connect-actions.js");
  if (size + client.length + actions.length > 2_000_000 || entries.has("/js/connect-actions.js"))
    throw Error("Invalid local website");
  entries.set("/js/connect-actions.js", [media[".js"], actions]);
  entries.set(clientPath, [media[".js"], client]);
  if (!entries.get("/js/config.js")?.[1].toString("utf8").split(/\r?\n/).includes(
    'export const APP_VERSION = "' + version + '";')) throw Error("Native website version mismatch");
  return entries;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length > 3) throw Error("Unexpected packaging input");
  let assets = await localEntries();
  if (process.argv.length === 3) {
    const { verifiedAssets } = await import("../observer/operations.mjs");
    assets = verifiedAssets(assets, process.argv[2]);
  }
  const entries = Array.from(assets, ([path, [mime, body]]) => [path, mime, body.toString("base64")]);
  process.stdout.write(JSON.stringify(gzipSync(JSON.stringify(entries)).toString("base64")));
}
