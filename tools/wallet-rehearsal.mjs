// Owner-only pre-publication rehearsal. Never an input to either release builder.
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { preparePagesReview } from "./pages-static.mjs";
import { productionHeaders, releaseMediaType } from "./release.mjs";

/* START: Bind a local-only derivative of the reviewed public snapshot */
const host = "127.0.0.1";
const port = 8038;
export const rehearsalOrigin = "http://" + host + ":" + port;
const publishedOrigin = "https://pinhive.xyz";
const parent = "f45d5436ddfc070306f97ad0529d6e21e9793d41cb155bcf29411a4a35f29024";
const rehearsalPin = "5b1eb41b7fb7f4da01841c93996f1ca1cd1e90395ba8a8d143ddc8bf1c70b176";
const marker = "pinhive-current.txt";
const hash = (bytes, format = "hex") => createHash("sha256").update(bytes).digest(format);
const sri = bytes => "sha256-" + hash(bytes, "base64");
const policy = productionHeaders["Content-Security-Policy"].replace(/connect-src [^;]+/, "connect-src 'self'");
const headers = Object.freeze({
  "Content-Security-Policy": policy, "Cache-Control": "no-store",
  "Permissions-Policy": productionHeaders["Permissions-Policy"],
  "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer",
  "Cross-Origin-Resource-Policy": "same-origin", "Cross-Origin-Opener-Policy": "same-origin"
});

function check(ok) {
  if (!ok) throw Error("Rehearsal identity or scope changed. Stop for review.");
}

function replace(text, before, after, count = 1) {
  check(text.split(before).length === count + 1);
  return text.replaceAll(before, after);
}

async function snapshot() {
  const original = await preparePagesReview("wallet-enabled");
  const record = JSON.parse(original.manifest);
  check(hash(original.manifest) === parent && original.files.size === 8 &&
    record.files.every(({ path, bytes, sha256 }) => original.files.get(path)?.length === bytes &&
      hash(original.files.get(path)) === sha256));
  const prefix = original.revision + "/";
  const revision = "local-" + hash(parent + "\n" + rehearsalOrigin);
  const read = path => original.files.get(prefix + path);
  const current = Buffer.from(revision + "\n");
  // Only rewrite the bound root, display guidance, namespace and integrity
  // chain. Keep the exact signed-data, MOOP and provider logic.
  let app = replace(read("app.js").toString(), publishedOrigin + "/", rehearsalOrigin + "/");
  app = replace(app, "reopen pinhive.xyz", "stop the local rehearsal");
  app = replace(app, original.revision, revision);
  app = replace(app, sri(original.files.get(marker)), sri(current));
  let start = replace(read("start.js").toString(), publishedOrigin, rehearsalOrigin, 2);
  start = replace(start, original.revision, revision, 3);
  start = replace(start, sri(read("app.js")), sri(app));
  let html = replace(original.files.get("index.html").toString(), original.revision, revision, 5);
  html = replace(html, sri(read("start.js")), sri(start));
  html = replace(html, "<title>PinHive</title>", "<title>LOCAL TEST · PinHive</title>");
  html = replace(html, "open pinhive.xyz directly with JavaScript enabled and reload", "stop the local rehearsal");
  html = replace(html, 'class="brand-tagline">Explore &amp; preserve IPFS content', 'class="brand-tagline">LOCAL TEST · Ownership only');
  html = replace(html, productionHeaders["Content-Security-Policy"].split("; frame-ancestors")[0],
    policy.split("; frame-ancestors")[0]);
  // UI guardrails only. The owner must independently inspect every prompt.
  for (const id of ["request-preservation", "request-panel", "new-publication", "publication-composer"])
    html = replace(html, 'id="' + id + '"', 'id="' + id + '" inert');
  check(![html, app, start].some(text => text.includes(publishedOrigin) || text.includes(original.revision)));
  const files = new Map([
    [marker, current], [revision + "/app.js", Buffer.from(app)], [revision + "/start.js", Buffer.from(start)],
    [revision + "/style.css", read("style.css")], [revision + "/logo.png", read("logo.png")],
    ["LICENSE", original.files.get("LICENSE")], ["js/vendor/LICENSES.txt", original.files.get("js/vendor/LICENSES.txt")]
  ]);
  const bytes = Buffer.byteLength(html) + [...files.values()].reduce((sum, buf) => sum + buf.length, 0);
  files.set("index.html", Buffer.from(replace(html, String(original.bytes).padStart(16, "0"), String(bytes).padStart(16, "0"))));
  const inventory = [...files.keys()].sort().map(path => ({ path, bytes: files.get(path).length, sha256: hash(files.get(path)) }));
  const manifest = JSON.stringify({ purpose: "local-wallet-rehearsal-only", parent, origin: rehearsalOrigin,
    revision, headers, bytes, publicationApproved: false, inventory }, null, 2) + "\n";
  return { files, manifest, sha256: hash(manifest) };
}
/* END: Bind a local-only derivative of the reviewed public snapshot */

/* START: Immutable loopback snapshot, no RPC relay, cookies, file server or logging */
export async function rehearsalHandler() {
  const { files, sha256 } = await snapshot();
  check(sha256 === rehearsalPin);
  return (req, res) => {
    const deny = () => res.writeHead(403, headers).end();
    const h = req.headers;
    if (req.socket.remoteAddress !== host || req.socket.localAddress !== host ||
        h.host !== host + ":" + port || req.method !== "GET" || h.authorization || h.cookie ||
        h["transfer-encoding"] || h["content-length"] || (h.origin && h.origin !== rehearsalOrigin)) return deny();
    const document = req.url === "/" || req.url === "/index.html";
    const status = /^\/pinhive-current\.txt\?check=[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(req.url);
    const name = document ? "index.html" : status ? marker : req.url.slice(1);
    if (!req.url.startsWith("/") || !files.has(name) || (name === marker && !status)) return deny();
    if (document) {
      if (h["sec-fetch-dest"] !== "document" || h["sec-fetch-mode"] !== "navigate" ||
          !["none", "same-origin"].includes(h["sec-fetch-site"])) return deny();
    } else if (h["sec-fetch-site"] !== "same-origin" || h["sec-fetch-mode"] === "navigate") return deny();
    const body = files.get(name);
    res.writeHead(200, { ...headers, "Content-Type": releaseMediaType(name), "Content-Length": body.length });
    res.end(body);
  };
}

async function main(args) {
  if (args.length === 1 && args[0] === "review") {
    const { manifest, sha256 } = await snapshot();
    console.log(manifest, sha256);
    return;
  }
  check(args.length === 2 && args[0] === "serve" && args[1] === rehearsalPin && /^[a-f0-9]{64}$/.test(rehearsalPin));
  const server = createServer({ maxHeaderSize: 8192, headersTimeout: 5000, requestTimeout: 10000,
    keepAliveTimeout: 1000 }, await rehearsalHandler());
  server.maxConnections = 16;
  const stop = () => { server.close(); server.closeAllConnections(); };
  server.once("error", () => { console.error("Rehearsal unavailable. Stop and close the test tab."); process.exitCode = 1; });
  server.listen({ host, port, exclusive: true }, () => {
    console.log("Local ownership rehearsal only", rehearsalOrigin, rehearsalPin, "20 minutes maximum. Ctrl+C stops.");
    setTimeout(stop, 20 * 60_000).unref();
    process.once("SIGINT", stop);
  });
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main(process.argv.slice(2)).catch(() => { console.error("Rehearsal refused. Review local checks."); process.exitCode = 1; });
/* END: Immutable loopback snapshot, no RPC relay, cookies, file server or logging */
