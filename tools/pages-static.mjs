// Offline review only. No CLI, filesystem output, network default or publishing selector.
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { posix } from "node:path";
import { assertNoPrivateReleasePaths, primary, primaryFiles, readPublicFile,
  releaseContents, releaseMediaType, productionHeaders } from "./release.mjs";
import { checkSelection, withdrawalDocument } from "./pages.mjs";
import { riskCategories } from "./release-evidence.mjs";

export const hosting = "github-pages-static-review-v1";
const root = fileURLToPath(new URL("../", import.meta.url));
const origin = "https://pinhive.xyz/";
const marker = "pinhive-current.txt";
const entry = "tools/pages-start.js";
const snapshots = new WeakMap();
const digest = (bytes, format = "hex") => createHash("sha256").update(bytes).digest(format);
const integrity = bytes => "sha256-" + digest(bytes, "base64");
const text = bytes => new TextDecoder("utf8", { fatal: true }).decode(bytes).replaceAll("\r\n", "\n");
const inventory = files => [...files.keys()].sort().map(path =>
  ({ path, bytes: files.get(path).length, sha256: digest(files.get(path)) }));

function requireSafe(condition, reason) {
  if (!condition) throw Error("Static Pages review refused: " + reason);
}

export async function checkedBuild() {
  requireSafe(process.platform === "win32" && process.arch === "x64" &&
    !("ESBUILD_BINARY_PATH" in process.env) && !process.env.NODE_PATH && !process.env.NODE_OPTIONS,
    "review the offline tool environment");
  const pinned = [
    ["@esbuild/win32-x64/esbuild.exe", "c7bee37877d0aa6a046e52783fa0a2cf1a9ce5579d68bb3083bda99d4bff18ef"],
    ["esbuild/lib/main.js", "61ec0ba144ff93f4bf0e96ad6fab6f430ede0aa13e27ace8063ed63ba416b3cd"]
  ];
  for (const [file, hash] of pinned)
    requireSafe(digest(await readPublicFile(root, "node_modules/" + file)) === hash, "bundler identity");
  const api = await import("../node_modules/esbuild/lib/main.js");
  requireSafe(api.version === "0.28.2", "bundler version");
  return api.build;
}

function once(source, match, replacement) {
  requireSafe(source.split(match).length === 2, "source boundary changed");
  return source.replace(match, () => replacement);
}

// Insert only into the isolated public entry. No global hooks, provider wrapping
// or changes to native/strict sources. Review the call sites again if they move.
function walletEntry(source) {
  const publisher = "await wallet.confirmIdentity(snapshot);\n        let signature;";
  source = once(source, publisher, publisher + "\n        await requireCurrent(); wallet.assertCurrent(snapshot);");
  const pin = "preparation.checkedAt = currentUnixTime();";
  source = once(source, pin, "await requireCurrent();\n      " + pin);
  source = once(source, 'notify("MOOP Access could not be verified.",',
    'if (!lifetime.aborted && !document.documentElement.dataset.releasePaused) notify("MOOP Access could not be verified.",');
  // A visibility change also schedules a provider refresh. Retire that work
  // and the local grant. Keep the final disconnect render so the frozen
  // guest view cannot retain an address, balance or protected dashboard.
  source = once(source, "  walletStatus = status;",
    "  if (lifetime.aborted && (status !== 'disconnected' || !connectWalletButton.isConnected)) return;\n  walletStatus = status;");
  source = once(source, "  walletProviders = providers;", "  if (lifetime.aborted) return;\n  walletProviders = providers;");
  source = once(source, "let walletReturnFrame = 0;", [
    "let walletReturnFrame = 0;",
    "onPause(() => {",
    "  cancelAnimationFrame(walletReturnFrame); walletReturnFrame = 0;",
    "  wallet.disconnectLocally();",
    "});",
    "lifetime.addEventListener('abort', () => {",
    "  cancelAnimationFrame(walletReturnFrame);",
    "  wallet.disconnectLocally();",
    "  wallet.setProvider(null, { activate: false });",
    "}, { once: true });"
  ].join("\n"));
  return 'import { requireCurrent, lifetime, onPause } from "../tools/pages-start.js";\n' + source;
}

// The public shell uses the same compact popover before and after startup.
// Move only this DOM binding into the SRI entry, without importing the app.
function shellStatus(inputs) {
  const path = "js/workspaces.js";
  const source = text(inputs.get(path));
  const binding = source.match(/^function bindStatusPopover\(get\) \{[^]*?^\}/m)?.[0];
  requireSafe(binding, "status popover boundary");
  inputs.set(path, Buffer.from(once(once(source, binding, ""), "  bindStatusPopover(get);", "")));
  return once(binding, "    guide.hidden = false;", `    if (opener.dataset.releaseDetail) {
      get("status-detail").textContent = opener.dataset.releaseDetail;
      status.hidden = true;
    }
    guide.hidden = Boolean(opener.dataset.releaseDetail);`);
}

function scopedSource(path, source, profile) {
  if (path === entry || path.startsWith("js/vendor/")) return source;
  if (path === "js/script.js" && profile === primary) source = walletEntry(source);
  if (path === "js/viewer.js") {
    source = once(source, '  window.addEventListener("pagehide", () => close());',
      '  onPause(() => close());\n  lifetime.addEventListener("abort", () => close(), { once: true });\n  window.addEventListener("pagehide", () => close());');
    source = 'import { lifetime, onPause } from "../tools/pages-start.js";\n' + source;
  }
  if (path === "js/wallet.js" && profile === primary) {
    // Check after the asynchronous read-only preflight. Revalidate wallet
    // state after the marker round trip before issuing either prompt.
    const prompt = 'accounts = await readProvider(activeProvider, { method: "eth_requestAccounts" }';
    source = once(source, prompt, [
      "await requireCurrent();",
      "if (prompting !== operation || disconnectedLocally || epoch !== operation.epoch) return;",
      prompt
    ].join("\n"));
    const proof = 'if (state.status !== "ready") throw new Error("MOOP Access could not be verified.");';
    source = once(source, proof, proof + "\n    await requireCurrent();\n    assertRevision(snapshot.revision, snapshot.address);\n    " + proof);
    source = 'import { requireCurrent } from "../tools/pages-start.js";\n' + source;
  }
  if (path === "js/community.js") {
    source = once(source, "  async function reload() {", [
      "  lifetime.addEventListener('abort', () => {",
      "    revision++; automaticFoundingCheck?.abort();",
      "    clearTimeout(expirationTimer); clearTimeout(communityExpirationTimer);",
      "  }, { once: true });",
      "  async function reload() {",
      "    if (lifetime.aborted) return;"
    ].join("\n"));
    source = once(source, "  function schedule() {", [
      "  lifetime.addEventListener('abort', () => {",
      "    active = false; pending?.abort(); clearTimeout(refreshTimer); clearTimeout(expiryTimer);",
      "  }, { once: true });",
      "  function schedule() {",
      "    if (lifetime.aborted) return;"
    ].join("\n"));
    source = 'import { lifetime } from "../tools/pages-start.js";\n' + source;
  }
  if (path === "js/dashboard.js") {
    source = once(source, "  function reload() {", [
      "  lifetime.addEventListener('abort', () => clearTimeout(expirationTimer), { once: true });",
      "  function reload() {",
      "    if (lifetime.aborted) return;"
    ].join("\n"));
    source = 'import { lifetime } from "../tools/pages-start.js";\n' + source;
  }
  const scoped = source.replace(/^(\s*)(window|document)\.addEventListener\(/gm, "$1listenForPage($2, ");
  return scoped === source ? source : 'import { listen as listenForPage } from "../tools/pages-start.js";\n' + scoped;
}

async function bundle(files, profile, revision, css, current) {
  const build = await checkedBuild();
  const allowed = [...files.keys()].filter(name => name.endsWith(".js"));
  const loaded = new Set();
  const result = await build({
    entryPoints: [entry], write: false, bundle: true, metafile: true, logLevel: "silent",
    platform: "browser", format: "esm", target: "es2022", charset: "utf8",
    minify: true, legalComments: "inline", sourcemap: false,
    define: { PINHIVE_VERSION: JSON.stringify(version), PINHIVE_REVISION: JSON.stringify(revision),
      PINHIVE_WALLET_VIEWER: JSON.stringify(profile === primary),
      PINHIVE_STYLE_SRI: JSON.stringify(integrity(css)), PINHIVE_MARKER_SRI: JSON.stringify(integrity(current)) },
    plugins: [{ name: "public-only", setup(api) {
      api.onResolve({ filter: /.*/ }, args => {
        requireSafe(args.kind === "entry-point" || /^\.{1,2}\//.test(args.path), "unexpected dependency");
        const path = args.kind === "entry-point" ? entry : posix.join(posix.dirname(args.importer), args.path);
        requireSafe(allowed.includes(path), "module outside public graph from " + (args.importer || "entry"));
        return { path, namespace: "public" };
      });
      api.onLoad({ filter: /.*/, namespace: "public" }, ({ path }) => {
        loaded.add(path);
        const source = text(files.get(path));
        return { loader: "js", contents: scopedSource(path, source, profile) };
      });
    } }]
  });
  const outputs = Object.values(result.metafile.outputs);
  requireSafe(!result.warnings.length && loaded.size === allowed.length && result.outputFiles.length === 1 &&
    outputs.length === 1 && outputs[0].imports.length === 0, "incomplete or external script graph");
  const bytes = Buffer.from(result.outputFiles[0].contents);
  const code = text(bytes);
  requireSafe(!/\bimport\s*\(|sourceMappingURL|previewOpening|pinhive\.preview\.palette|pinhive-connect:|127\.0\.0\.1:49/.test(code),
    "unapproved code");
  requireSafe(["eth_requestAccounts", "eth_signTypedData_v4", "eip6963:", "PinHive MOOP Access"]
    .every(token => code.includes(token) === (profile === primary)), "unexpected wallet profile");
  return bytes;
}

import { APP_VERSION as version } from "../js/config.js";
export {version};

// Keep the only pre-check script tiny. No application dependency runs, or
// even gets requested, in a frame. Never select the next URL from page input.
function bootstrap(revision, appIntegrity) {
  return Buffer.from(`function fail() {
  document.documentElement.dataset.releaseBlocked = "true";
}
if (self === top && isSecureContext && window.origin === "https://pinhive.xyz" &&
    location.origin === window.origin && ["/", "/index.html"].includes(location.pathname) &&
    document.querySelector("template#pinhive-shell")?.dataset.revision === "${revision}" &&
    import.meta.url === "https://pinhive.xyz/${revision}/start.js" &&
    "inert" in HTMLElement.prototype && "integrity" in Request.prototype && !navigator.serviceWorker?.controller &&
    "integrity" in HTMLScriptElement.prototype && "integrity" in HTMLLinkElement.prototype) {
  const app = document.createElement("script");
  app.type = "module";
  app.src = "/${revision}/app.js";
  app.integrity = "${appIntegrity}";
  app.crossOrigin = "anonymous";
  app.onerror = fail;
  document.head.append(app);
} else fail();
`);
}

export async function preparePagesReview(profile) {
  return buildReview(profile, true);
}

// Compare an already prepared site before first activation. This function
// can only omit an offer. It accepts neither a URL nor an alternative key.
export async function pendingWithoutDownload() {
  return buildReview(primary, false);
}

async function buildReview(profile, includeDownload) {
  const target = profile === primary ? "production" : "recovery";
  checkSelection(target, profile);
  const inputs = await releaseContents(root, version, profile);
  const pkg = JSON.parse(await readPublicFile(root, "package.json"));
  const lock = JSON.parse(await readPublicFile(root, "package-lock.json"));
  requireSafe([pkg.version, lock.version, lock.packages[""].version].every(v => v === version), "website version");
  inputs.set(entry, Buffer.from(text(await readPublicFile(root, entry))));
  const {applyPortable,websiteOffer}=await import("./portable-release.mjs");
  const offer = includeDownload && profile === primary && applyPortable(inputs,await websiteOffer());
  const builder = digest(text(await readPublicFile(root, "tools/pages-static.mjs")));
  const revision = "r-" + digest(JSON.stringify([hosting, version, profile, builder, inventory(inputs)]));
  const current = Buffer.from(revision + "\n");
  const css = Buffer.concat([inputs.get("css/style.css"), Buffer.from("\n:root{background-color:var(--background)}[data-release-blocked] #status-website{color:var(--warning)}\n")]);
  requireSafe(!/@import\b|url\s*\(/i.test(text(css)), "unreviewed stylesheet assets");
  const popover = shellStatus(inputs);
  inputs.set(entry, Buffer.from(text(inputs.get(entry)) + "\n" + popover + "\n"));
  const js = await bundle(inputs, profile, revision, css, current);
  const start = bootstrap(revision, integrity(js));
  const files = new Map([
    [revision + "/start.js", start],
    [marker, current], [revision + "/app.js", js], [revision + "/style.css", css],
    [revision + "/logo.png", inputs.get("images/pin_hive_logo_128.png")],
    ["LICENSE", inputs.get("LICENSE")], ["js/vendor/LICENSES.txt", inputs.get("js/vendor/LICENSES.txt")]
  ]);
  // Keep the template dormant until the origin, module and stylesheet checks pass.
  let html = text(inputs.get("index.html"));
  html = once(html, '  <link rel="icon" type="image/png" sizes="128x128" href="images/pin_hive_logo_128.png">\n', "");
  html = once(html, '  <link rel="stylesheet" href="css/style.css">\n', "");
  html = once(html, '  <script src="js/script.js" type="module"></script>',
    '  <script type="module" src="/' + revision + '/start.js" integrity="' + integrity(start) + '" crossorigin="anonymous"></script>');
  // First paint precedes the verified stylesheet. HTML colour hints require no inline CSS or CSP exception.
  html = once(html, "<body>", '<body bgcolor="#0d1020" text="#f0f4ff">\n  <template id="pinhive-shell" data-revision="' + revision + '">');
  html = once(html, "</body>", "  </template>\n</body>").replaceAll("images/pin_hive_logo_128.png", "/" + revision + "/logo.png");
  checkDocument(html);
  const references = [...html.matchAll(/\bsrc="([^"]+)"/g)].map(match => match[1]);
  // The header and Preserve PinHive use the logo file. Downloads uses inline SVG icons.
  requireSafe(references.length === 3 && references[0] === "/" + revision + "/start.js" &&
    references.slice(1).every(path => path === "/" + revision + "/logo.png"), "unversioned resource");
  requireSafe((html.match(/<script\b/gi) ?? []).length === 1 && !/<(?:base|link)\b|preview-palettes|preview-source|\.msix\b|setup-access/i.test(html) &&
    (offer ? html.includes('id="download-connect" aria-describedby="connect-availability" aria-disabled="true"') &&
      html.includes('id="installer-file" disabled') : html.includes('id="download-connect" aria-describedby="connect-availability" disabled')) && html.includes('content="#0d1020"'), "public document");
  const total = Buffer.byteLength(html) + [...files.values()].reduce((sum, item) => sum + item.length, 0);
  html = html.replace(/data-release-bytes="\d{16}"/, 'data-release-bytes="' + String(total).padStart(16, "0") + '"');
  files.set("index.html", Buffer.from(html));
  assertNoPrivateReleasePaths([...files.keys()]);
  for (const [path, data] of files) if (!path.endsWith(".png"))
    requireSafe(!riskCategories(text(data)).length, "public input review");
  const manifest = JSON.stringify({ hosting, version, profile, target, origin, revision, builder,
    publicationApproved: false, files: inventory(files) }, null, 2) + "\n";
  const review = Object.freeze({ files, manifest, sha256: digest(manifest), revision, profile, bytes: total });
  snapshots.set(review, new Map([...files].map(([name, data]) => [name, Buffer.from(data)])));
  return review;
}

// A deliberately narrow policy language. Reject unknown or duplicated directives
// rather than trying to interpret arbitrary CSP as equivalent.
function directives(policy) {
  const result = new Map();
  for (const clause of policy.split(";")) {
    if (!clause.trim()) continue;
    const [key, ...values] = clause.trim().split(/\s+/);
    const name = key.toLowerCase();
    requireSafe(!result.has(name) && !clause.includes(",") && values.length &&
      values.length === new Set(values).size, "ambiguous CSP");
    result.set(name, values.sort().join(" "));
  }
  return result;
}

const policy = directives(productionHeaders["Content-Security-Policy"]);
function documentPolicy(value, requiredFrame = false) {
  const actual = directives(value);
  for (const [name, sources] of policy) {
    if (name === "frame-ancestors" && !requiredFrame) continue;
    requireSafe(actual.get(name) === sources, "document CSP");
  }
  requireSafe(actual.size === policy.size - Number(!requiredFrame), "extra CSP directive");
}

function checkDocument(html) {
  const head = html.split("</head>")[0];
  const meta = head.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/g);
  const ref = '<meta name="referrer" content="no-referrer">';
  requireSafe(meta?.length === 1 && head.includes(ref) && html.split(ref).length === 2 &&
    head.indexOf(meta[0]) < head.indexOf("<script ") && head.indexOf(ref) < head.indexOf("<script "),
    "late or absent metadata");
  let content=meta[0].split('content="')[1].slice(0,-2);
  if(html.includes('id="installer-file" disabled')) {
    const endpoint=/ https:\/\/api\.github\.com\/repos\/GeoffStengel\/pin_hive\/releases\/tags\/connect-v\d{1,5}(?:\.\d{1,5}){3}(?= )/;
    requireSafe(endpoint.test(content),"release endpoint");
    content=content.replace(endpoint,"");
  }
  documentPolicy(content);
}

const excluded = ["README.md", "docs/RELEASE.html", "docs/RELEASE.md", "package.json", "companion/server.mjs",
  "tools/pages-start.js", "tools/pages-static.mjs", "tools/preview-access.mjs", "connect/packaging/WINDOWS.md",
  "founding/service.mjs", "tests/release.test.mjs", "tools/release.mjs", "api/hive", "manifest.json", "headers.json",
  "js/script.js", "js/wallet.js", "js/config.js", "js/viewer.js", "js/viewer-archive.js", "js/viewer-static.js"];
const unexpected = ["location", "refresh", "link", "set-cookie", "clear-site-data", "service-worker-allowed",
  "content-disposition", "speculation-rules", "report-to", "reporting-endpoints", "nel", "accept-ch", "critical-ch",
  "content-encoding", "content-range"];

function checkMime(type, path, expected) {
  if (path === "LICENSE" && type?.toLowerCase() === "application/octet-stream" && expected &&
      digest(expected) === "2bda8cd6128f8c491a11ba8192e5820814036d5c491806362976e2421c957ac2") return;
  const parts = /^([^\s,;]+)(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?$/i.exec(type ?? "");
  const essence = parts?.[1].toLowerCase();
  const valid = path.endsWith(".js") ? ["application/javascript", "text/javascript"] :
    [releaseMediaType(path).split(";")[0]];
  requireSafe(valid.includes(essence) && (essence !== "image/png" || !type.includes(";")), "MIME");
}

function checkCache(value, optional) {
  if (optional && value === null) return;
  const tokens = (value ?? "").toLowerCase().split(",").map(t => t.trim());
  const ages = tokens.filter(t => t.startsWith("max-age="));
  requireSafe(new Set(tokens).size === tokens.length && ages.length <= 1 &&
    !(tokens.includes("private") && tokens.includes("public")) &&
    tokens.every(t => ["no-store", "no-cache", "must-revalidate", "public", "private"].includes(t) ||
      (/^max-age=\d{1,3}$/.test(t) && Number(t.slice(8)) <= 600)) &&
    (ages.length || tokens.includes("no-store") || tokens.includes("no-cache")), "cache policy");
}

function checkHeaders(response, url, path, expected) {
  const missing = !expected;
  const h = response.headers;
  requireSafe(response.url === url && !response.redirected && response.status === (missing ? 404 : 200) &&
    !unexpected.some(name => h.has(name)), "response origin, status or side effect");
  checkMime(h.get("content-type"), missing ? "index.html" : path, expected);
  checkCache(h.get("cache-control"), missing);
  if (h.has("x-content-type-options"))
    requireSafe(h.get("x-content-type-options").toLowerCase() === "nosniff", "sniffing policy");
  if (h.has("strict-transport-security")) {
    const age = /^max-age=(\d+)(?:\s*;\s*includesubdomains)?$/i.exec(h.get("strict-transport-security"));
    requireSafe(age && Number(age[1]) >= 31536000, "HSTS");
  }
  if (!missing && path !== "index.html") return;
  if (h.has("x-frame-options")) requireSafe(h.get("x-frame-options").toLowerCase() === "deny", "frame policy");
  if (h.has("referrer-policy")) requireSafe(h.get("referrer-policy").toLowerCase() === "no-referrer", "referrer");
  if (h.has("permissions-policy")) {
    const canonical = value => value.toLowerCase().split(",").map(s => s.trim().replace(/\s*=\s*/, "=")).sort().join(",");
    requireSafe(canonical(h.get("permissions-policy")) === canonical(productionHeaders["Permissions-Policy"]), "permissions");
  }
  const http = h.get("content-security-policy");
  if (missing) {
    const error = directives(http ?? "");
    requireSafe(error.get("default-src") === "'none'" &&
      [...error].every(([name, value]) => ({ "default-src": "'none'", "style-src": "'unsafe-inline'",
        "img-src": "data:", "connect-src": "'self'", "script-src": "'none'", "frame-ancestors": "'none'",
        "form-action": "'none'", "base-uri": "'none'" })[name] === value), "error CSP");
  } else if (http !== null) {
    documentPolicy(http, directives(http).has("frame-ancestors"));
  }
}
async function sample(fetcher, path, expected, trial, route = path === "index.html" ? "" : path) {
  const url = origin + route;
  const signal = AbortSignal.any([trial, AbortSignal.timeout(10000)]);
  signal.throwIfAborted();
  let rejectWait;
  const stopped = new Promise((_, reject) => { rejectWait = reject; });
  const abort = () => rejectWait(signal.reason);
  signal.addEventListener("abort", abort, { once: true });
  let response, reader;
  try {
    const pending = Promise.resolve().then(() => fetcher(url, { method: "GET", credentials: "omit",
      redirect: "error", referrerPolicy: "no-referrer", cache: "no-store", headers: { "Accept-Encoding": "identity" }, signal }));
    try { response = await Promise.race([pending, stopped]); }
    catch (error) { void pending.then(r => r.body?.cancel(), () => {}).catch(() => {}); throw error; }
    checkHeaders(response, url, path, expected);
    const limit = expected?.length ?? 32768;
    const length = response.headers.get("content-length");
    requireSafe(response.body && (length === null || (/^\d+$/.test(length) && Number(length) <= limit)), "size");
    reader = response.body.getReader();
    const parts = [];
    let bytes = 0;
    while (true) {
      const { done, value } = await Promise.race([reader.read(), stopped]);
      signal.throwIfAborted();
      if (done) break;
      bytes += value.byteLength;
      requireSafe(bytes <= limit && parts.length < 8192, "response limit");
      parts.push(Buffer.from(value));
    }
    requireSafe(bytes > 0 && (length === null || length === String(bytes)), "truncated response");
    const body = Buffer.concat(parts);
    if (expected) requireSafe(body.equals(expected), "asset integrity");
    else requireSafe(!/<(?:script|form|input|button|object|embed|iframe|base|frame|textarea|select|svg|math)\b|http-equiv\s*=\s*["']?refresh|\son\w+\s*=|javascript:/i.test(text(body)), "active error page");
  } finally {
    signal.removeEventListener("abort", abort);
    if (reader) void reader.cancel().catch(() => {});
    else if (response?.body) void response.body.cancel().catch(() => {});
  }
}

function checked(review) {
  const expected = snapshots.get(review);
  requireSafe(expected && review.files.size === expected.size && [...expected].every(
    ([name, bytes]) => Buffer.isBuffer(review.files.get(name)) && bytes.equals(review.files.get(name))), "unknown or changed snapshot");
  return expected;
}

// Direct upgrades and forward rollbacks compare two wallet-enabled releases.
// Read both immutable inventories rather than rebuilding retired assets from new source.
export async function verifyDirectReview(fetcher, rollback) {
  requireSafe(typeof rollback === "boolean", "direction");
  const { readPagesCandidate } = await import("./pages-distribution.mjs");
  const current = await readPagesCandidate();
  const {staticSite} = await import("./pages.mjs");
  const retained = {files:await staticSite(root,"rollback")};
  retained.files.delete("CNAME");
  retained.files.delete(".nojekyll");
  for (const review of [current, retained]) {
    snapshots.set(review, new Map([...review.files].map(([path, bytes]) => [path, Buffer.from(bytes)])));
  }
  return verifyPagesReview(rollback ? retained : current, fetcher, { previous: rollback ? current : retained });
}

// Only accepts a caller-supplied fetcher. No approval or deployment capability.
// A transition checks that the old executable namespace has actually been retired.
export async function verifyPagesReview(review, fetcher, { previous, withdrawal = false } = {}) {
  requireSafe(typeof fetcher === "function" && typeof withdrawal === "boolean", "explicit sample required");
  const source = checked(review);
  const retired = previous ? checked(previous).keys() : [];
  const files = withdrawal ? new Map([["index.html", Buffer.from(withdrawalDocument)]]) : source;
  if (!withdrawal) checkDocument(text(source.get("index.html")));
  const paths = new Set([...excluded, ...primaryFiles, ...source.keys(), ...retired]);
  const trial = AbortSignal.timeout(120000);
  await sample(fetcher, "index.html", files.get("index.html"), trial, "index.html");
  await sample(fetcher, marker, files.get(marker), trial, marker + "?check=00000000-0000-4000-8000-000000000001");
  for (const [path, data] of files) {
    paths.delete(path);
    await sample(fetcher, path, data, trial);
  }
  for (const path of paths) await sample(fetcher, path, null, trial);
  checked(review);
  if (previous) checked(previous);
  return { hosting, assets: files.size, errors: paths.size, publicationApproved: false };
}
