import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const project = fileURLToPath(new URL("../", import.meta.url));
const siteDirectory = "site";
const publicLogo = "images/pin_hive_logo_128.png";
// One website. Guests and verified users share the primary inventory.
export const primary = "wallet-enabled";
export const fallback = "restricted-wallet-free";
export function profileName(profile) {
  if (profile !== primary && profile !== fallback) throw Error("Select wallet-enabled or restricted-wallet-free explicitly.");
  return profile;
}
export function artifactName(version, profile) {
  return "pinhive-" + profileName(profile) + "-v" + releaseVersion(version);
}
export const viewerFiles = Object.freeze(["js/viewer.js", "js/viewer-archive.js", "js/viewer-static.js"]);
export const publicFiles = Object.freeze([
  "LICENSE",
  "css/style.css",
  publicLogo,
  "index.html",
  "js/bandwidth-budget.js",
  "js/bandwidth-dashboard.js",
  "js/bandwidth-format.js",
  "js/cid.js",
  "js/community-store.js",
  "js/community.js",
  "js/companion-config.js",
  "js/config.js",
  "js/content-cards.js",
  "js/content-viewer.js",
  "js/dashboard.js",
  "js/diagnostics.js",
  "js/feed-publication.js",
  "js/feeds.js",
  "js/followed-feed.js",
  "js/founding-checkpoint.js",
  "js/gateway.js",
  "js/health.js",
  "js/hive.js",
  "js/json-input.js",
  "js/local-pinning.js",
  "js/logger.js",
  "js/node-activity.js",
  "js/notifications.js",
  "js/pin-history.js",
  "js/pin-library.js",
  "js/preview-text.js",
  "js/publication-history.js",
  "js/request-store.js",
  "js/requests.js",
  "js/resource-protection.js",
  "js/script.js",
  "js/storage-plan.js",
  "js/storage-size.js",
  "js/ui.js",
  "js/vendor/LICENSES.txt",
  "js/vendor/ethereum-and-cid.js",
  "js/volunteer.js",
  "js/wallet.js",
  "js/workspaces.js"
]);

export const primaryFiles = Object.freeze([...publicFiles, ...viewerFiles]);
// Retained artifacts still use their original, explicit asset list for verification and rollback.
const beforeLicense = Object.freeze(publicFiles.filter(path => path !== "LICENSE"));
const previousPublicFiles = Object.freeze(beforeLicense.filter((path) => path !== "js/resource-protection.js"));
const legacyPublicFiles = Object.freeze(previousPublicFiles.map((path) =>
  path === publicLogo ? "images/pin_hive_logo_transparent_BKGD.png" : path));
export const filesForRelease = (version) => ["0.9.26", "0.9.27"].includes(version) ? legacyPublicFiles :
  ["0.9.28", "0.9.29", "0.9.30"].includes(version) ? previousPublicFiles :
  version === "0.9.31" ? beforeLicense : publicFiles;
const preserveOriginalLineEndings = new Set(["0.9.26", "0.9.27", "0.9.28"]);
const privateDirectories = new Set([".aws", ".ipfs", ".pinhive", ".ssh", "ipfs desktop", "pinhive-backups"]);
const privateRootDirectories = new Set(["backup", "backups", "credentials", "diagnostic-exports", "keys", "recovery", "secrets"]);
const privateFile = /^(?:\.envrc|pinhive_env\.sh(?:\.gpg)?|temp_env\.sh|(?:credentials|secrets|operator-config|private-config)\.json|id_(?:rsa|dsa|ecdsa(?:_sk)?|ed25519(?:_sk)?)|(?:diagnostics(?:\..+)?|pinhive-diagnostics.*)\.json|diagnostics\.log)$/;
const privateExtension = /\.(?:(?:key|pem)(?:\.(?:gpg|age))?|p12|pfx|ppk|bak|backup)$/;
const privateArchive = /^pinhive-(?:backup|recovery)-.+\.(?:zip|tar\.gz)$/;
const environmentTemplate = /^\.env\.(?:example|sample|template)(?:\.(?:gpg|age))?$/;

export function assertNoPrivateReleasePaths(paths, prefix = "") {
  const count = paths.filter((relative) => {
    const segments = (prefix + relative).toLowerCase().split("/");
    const file = segments.pop();
    if (privateDirectories.has(file) || segments.some((name) => privateDirectories.has(name)) ||
        privateRootDirectories.has(segments[0] ?? file)) return true;
    if (file === ".env" || file.startsWith(".env.")) return !environmentTemplate.test(file);
    return privateFile.test(file) || privateExtension.test(file) || privateArchive.test(file);
  }).length;
  // A filename can contain sensitive text. Report the count without echoing paths or bytes.
  if (count) throw new Error(`Release safety check found ${count} suspicious private artifact path(s).`);
}

function checkTrackedPaths() {
  let paths;
  try {
    paths = execFileSync("git", ["--no-optional-locks", "ls-files", "--cached", "-z"], {
      cwd: project, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"]
    });
  } catch {
    throw new Error("Release safety check could not read the tracked file inventory.");
  }
  assertNoPrivateReleasePaths(paths.split("\0").filter(Boolean));
}

const htmlPolicy = [
  "default-src 'none'", "base-uri 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self'",
  "connect-src 'self' https://ipfs.io https://gateway.pinata.cloud https://*.ipfs.dweb.link", "form-action 'none'"
].join("; ");
export const productionHeaders = Object.freeze({
  "Content-Security-Policy": `${htmlPolicy}; frame-ancestors 'none'`,
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), local-network-access=()",
  "Strict-Transport-Security": "max-age=31536000"
});
const mediaTypes = Object.freeze({
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".txt": "text/plain; charset=utf-8"
});
export const releaseMediaType = file => mediaTypes[file === "LICENSE" || file === "/LICENSE" ? ".txt" : extname(file)];
const metadataFile = "headers.json";
const manifestFile = "manifest.json";
const policyTag = /^  <meta http-equiv="Content-Security-Policy" content="[^"\r\n]+">(?=\r?$)/gm;
const stagePolicyTag = `  <meta http-equiv="Content-Security-Policy" content="${htmlPolicy}">`;
const releaseBytesAttribute = /data-release-bytes="(\d{16})"/;
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

async function requireDirectory(path) {
  if (!(await lstat(path)).isDirectory()) throw new Error("A release directory must be a real directory.");
}

async function readRegularFile(path) {
  const file = await lstat(path);
  if (!file.isFile() || file.nlink !== 1) throw new Error("Release inputs and outputs must be regular, unlinked files.");
  return readFile(path);
}

export async function readPublicFile(root, relative) {
  const segments = relative.split("/");
  for (let i = 1; i < segments.length; i++) await requireDirectory(join(root, ...segments.slice(0, i)));
  return readRegularFile(join(root, ...segments));
}

function siteDocument(bytes) {
  const html = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  if ([...html.matchAll(policyTag)].length !== 1) throw new Error("Expected exactly one public HTML policy tag.");
  return html.replace(policyTag, stagePolicyTag);
}

// Package the guest implementation at the stable import path. Desktop and the
// development server read their own source files, never this public substitution.
export const guestSource = "js/public-pinning.js";
export const verificationSource = "js/vendor/verification.js";
const vendorPath = "js/vendor/ethereum-and-cid.js";
const verificationDigest = "466c20a51515d8964e7ef81252c686a323bb70b0d494cb69aaec1bc9fa0b0120";
// Only these retained guest versions ever included a provider. New versions default closed.
const legacyGuest = new Set(["0.9.32", "0.9.33"]);
const walletSections = new Map([
  ["index.html", 10], ["js/script.js", 14], ["js/workspaces.js", 5], ["js/wallet.js", 3],
  ["js/requests.js", 1], ["js/community.js", 2], ["js/feeds.js", 2], ["js/hive.js", 1]
]);

// The public adapter builds controls at run time, outside the static HTML check.
// Preserve historical byte commitments. Current adapters are checked against source and the public transport boundary.
function isHistoricalAdapter(version) {
  return /^0\.9\.(?:[0-9]|[1-3][0-9]|40)$/.test(version);
}
function assertWalletFree(path, bytes, version, retainedPrimary = false) {
  if (path === "js/local-pinning.js") {
    const guestDigest = version === "0.9.34" ?
      "ccc0b1261ffc9122609566853910e8746411d311856c751f4e49d1521bb62b63" :
      version === "0.9.35" || version === "0.9.36" || retainedPrimary ?
      "74704cc434cc9720534958b571325a860aef51361e46c88c2a904d43bcd1a2f2" :
      ["0.9.37","0.9.38","0.9.39","0.9.40"].includes(version) ?
      "049a9698427535574365d05687212ba7dd690ea9c14129905174c8fc63d28691" : undefined;
    if (guestDigest ? createHash("sha256").update(bytes).digest("hex") !== guestDigest :
        !bytes.includes("initializeGuestGuide(dashboard)") ||
        /setup-access|setup-connect-download|\.exe\b|\.msix\b|window\.open|postMessage|fetch\s*\(|sessionStorage|localStorage|XMLHttpRequest|WebSocket|EventSource|sendBeacon|127\.0\.0\.1|pinhive-connect:|https?:\/\/|import\s*\(/i.test(bytes.toString()))
      throw Error("Review the public guest adapter for this release.");
  }
  if (path === vendorPath && createHash("sha256").update(bytes).digest("hex") !== verificationDigest)
    throw Error("Review the pinned verification-only dependency bundle.");
  if (path !== "index.html" && !path.endsWith(".js")) return;
  const text = bytes.toString("utf8");
  if (/data-verify-access|verifyAccess\s*\(|MoopAccess|accessDomain|accessTypes/.test(text))
    throw Error("Wallet access control in a wallet-free release.");
  if (/WALLET ONLY|BrowserProvider|eth_(?:sign|requestAccounts|accounts|chainId|call|send)|personal_sign|eip6963:|braveEthereum|\.ethereum\b|wallet_(?:switch|add|request)|discoverWalletProviders|createWalletSession|checkForSigning|signRequest\b|\.provider\(\)|await sign\(/i.test(text) ||
      (path === "index.html" && /id="(?:connect-wallet-button|wallet-dropdown|request-wallet-action|sign-request-button|sign-feed-publisher|check-moop-balance)"/.test(text)))
    throw Error("Wallet capability in public release: " + path);
}

// Positive section counts catch missing markers. Reject nested or unmatched boundaries.
function withoutWallet(path, input) {
  if (!walletSections.has(path)) return input;
  const html = path === "index.html";
  const start = html ? "<!-- WALLET ONLY -->" : "/* WALLET ONLY */";
  const end = html ? "<!-- END WALLET ONLY -->" : "/* END WALLET ONLY */";
  let inside = false, count = 0;
  const kept = [];
  for (const line of input.toString("utf8").split("\n")) {
    const token = line.trim();
    if (token === start && !inside) {
      inside = true;
      count++;
    } else if (token === end && inside) {
      inside = false;
    } else if (line.includes("WALLET ONLY")) {
      throw Error("Malformed wallet boundary in " + path);
    } else if (!inside) kept.push(line);
  }
  if (inside || count !== walletSections.get(path)) throw Error("Review wallet boundaries in " + path);
  const stripped = kept.join("\n");
  if (!html) return Buffer.from(stripped);
  let messages = 0;
  const document = stripped.replace(/ data-public-copy="([^"<>&]+)">[^<]+<\/p>/g, (_, copy) => {
    messages++;
    return ">" + copy + "</p>";
  });
  if (messages !== 3 || document.includes("data-public-copy")) throw Error("Review public availability messages.");
  return Buffer.from(document);
}

function publicDocument(bytes) {
  const html = siteDocument(bytes).replace(/<!-- LOCAL ONLY -->[\s\S]*?<!-- END LOCAL ONLY -->/g, "");
  if (/LOCAL ONLY|local-companion-phrase|submit-local-pin|setup-access|feed-publication-dialog|companion\/start\.mjs|127\.0\.0\.1|PinHiveConnect\.exe/i.test(html))
    throw Error("Unexpected local controls in public HTML.");
  return Buffer.from(html);
}

function guestAsset(path, bytes) {
  if (path === "index.html") return publicDocument(bytes);
  if (path === "js/local-pinning.js" && /fetch\s*\(|XMLHttpRequest|WebSocket|127\.0\.0\.1|companionCall|sessionStorage/.test(bytes))
    throw Error("Unexpected local transport in public build.");
  if (path === "js/companion-config.js") {
    // Only these numeric limits are imported by the shared display modules.
    const limits = bytes.toString("utf8").split("\n").filter(line =>
      /^export const (LOCAL_PREVIEW_MAX_BYTES|PIN_EVIDENCE_MAX_AGE_MS) = [0-9_* ]+;$/.test(line));
    if (new Set(limits.map(line => line.split(" ")[2])).size !== 2 || limits.length !== 2)
      throw Error("Review the guest display limits.");
    return Buffer.from(limits.join("\n") + "\n");
  }
  return bytes;
}

function canonicalFile(version, path, bytes) {
  if (preserveOriginalLineEndings.has(version) || extname(path) === ".png" || !bytes.includes(13)) return bytes;
  const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  return Buffer.from(text.replace(/\r\n/g, "\n"));
}

function entry(path, bytes) {
  return { path, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
}

function manifest(version, files, headers, profile) {
  if (profile !== undefined) return { schema: 2, version, profile: profileName(profile),
    target: profile === primary ? "production" : "recovery", stage: "read-only", root: siteDirectory,
    files, responseHeaders: headers };
  return { schema: 1, version, stage: "read-only", root: siteDirectory, files, responseHeaders: headers };
}

function releaseVersion(version) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("Expected a three-part PinHive release version.");
  return version;
}

function stampSize(html, bytes) {
  return html.replace(releaseBytesAttribute, (_match, digits) =>
    `data-release-bytes="${String(bytes).padStart(digits.length, "0")}"`);
}

function profileInventory(version, profile) {
  if (profile === undefined) {
    if (!/^0\.9\.(?:2[6-9]|3[0-5])$/.test(version)) throw Error("Unknown historical website.");
    return filesForRelease(version);
  }
  profileName(profile);
  if (filesForRelease(version) !== publicFiles || legacyGuest.has(version)) throw Error("Historical release only.");
  return profile === primary ? primaryFiles : publicFiles;
}

function checkPrimary(path, bytes, version, retainedPrimary = false) {
  if (path === "js/local-pinning.js") assertWalletFree(path, bytes, version, retainedPrimary);
  const required = {
    "index.html": ['id="connect-wallet-button"', 'id="verify-access"'],
    "js/wallet.js": ["createWalletSession", "accessDomain", "eth_call"],
    "js/viewer.js": ["inspectViewerBytes", "inspect-offline-cid"],
    "js/script.js": ["createWalletSession"]
  };
  if (required[path]?.some(token => !bytes.includes(token)) || (path === vendorPath &&
      createHash("sha256").update(bytes).digest("hex") !== "066922c8131d0260d24ad0937fb9b71ede7e5d608658f123fdde728e85944671"))
    throw Error("Incomplete wallet-enabled profile in " + path);
}

function checkAppVersion(bytes, version) {
  const declarations = bytes.toString("utf8").match(/^export const APP_VERSION\b.*$/gm);
  if (declarations?.length !== 1 || declarations[0] !== 'export const APP_VERSION = "' + version + '";')
    throw Error("Release version differs from the current public source in js/config.js.");
}

export async function releaseContents(source, version, profile) {
  releaseVersion(version);
  profileName(profile);
  await requireDirectory(resolve(source));
  const contents = new Map();
  const allowed = profileInventory(version, profile);
  const walletFree = profile === fallback;
  assertNoPrivateReleasePaths(allowed);
  for (const path of allowed) {
    const sourcePath = path === "js/local-pinning.js" ? guestSource :
      walletFree && path === vendorPath ? verificationSource : path;
    const input = await readPublicFile(source, sourcePath);
    let bytes = canonicalFile(version, path, input);
    if (walletFree) bytes = withoutWallet(path, bytes);
    bytes = guestAsset(path, bytes);
    if (walletFree) assertWalletFree(path, bytes, version);
    else checkPrimary(path, bytes, version);
    contents.set(path, bytes);
  }
  checkAppVersion(contents.get("js/config.js"), version);
  const totalBytes = [...contents.values()].reduce((total, bytes) => total + bytes.length, 0);
  const html = contents.get("index.html").toString("utf8");
  // A fixed-width marker records the final site size without changing it.
  contents.set("index.html", Buffer.from(stampSize(html, totalBytes)));
  return contents;
}

export async function sizeDevelopmentIndex(source, version, html) {
  const contents = await releaseContents(source, version, primary);
  const size = [...contents.values()].reduce((total, bytes) => total + bytes.length, 0);
  return Buffer.from(stampSize(html.toString("utf8"), size));
}

export async function verifyReleaseSource(source, { schema, profile, version, files }) {
  if (schema === 1 && ["0.9.34", "0.9.35"].includes(version) && profile === undefined) profile = fallback;
  const contents = await releaseContents(source, version, profile);
  if (files.length !== contents.size || new Set(files.map(file => file.path)).size !== contents.size)
    throw Error("Incomplete source inventory.");
  for (const { path, bytes, sha256 } of files) {
    const current = entry(path, contents.get(path));
    if (current.bytes !== bytes || current.sha256 !== sha256) {
      throw new Error("The selected release differs from the current public source. Review and verify a fresh version.");
    }
  }
}

/* START: Build only from individually approved public files */
export async function buildRelease({ source = project, output, version, profile }) {
  const contents = await releaseContents(source, version, profile);
  await mkdir(output);
  const headers = Buffer.from(json(productionHeaders));
  const files = [];
  for (const [path, bytes] of contents) {
    const target = join(output, siteDirectory, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, bytes, { flag: "wx" });
    files.push(entry(path, bytes));
  }
  await writeFile(join(output, metadataFile), headers, { flag: "wx" });
  const record = manifest(version, files, entry(metadataFile, headers), profile);
  await writeFile(join(output, manifestFile), json(record), { flag: "wx" });
  return record;
}
/* END: Build only from individually approved public files */

async function verifyDirectory(root, paths, prefix = "") {
  await requireDirectory(root);
  const children = new Map();
  for (const path of paths) {
    const [child, ...rest] = path.split("/");
    if (!children.has(child)) children.set(child, []);
    if (rest.length) children.get(child).push(rest.join("/"));
  }
  const actual = await readdir(root);
  assertNoPrivateReleasePaths(actual, prefix);
  if (actual.length !== children.size || actual.some((name) => !children.has(name))) {
    throw new Error("Release directory differs from the explicit allowlist.");
  }
  for (const [child, remaining] of children) {
    if (remaining.length) await verifyDirectory(join(root, child), remaining, `${prefix}${child}/`);
  }
}

export async function verifyRelease(output, version, profile) {
  releaseVersion(version);
  const allowed = profileInventory(version, profile);
  const paths = allowed.map((path) => `${siteDirectory}/${path}`);
  await verifyDirectory(output, [metadataFile, manifestFile, ...paths]);
  const savedManifest = await readRegularFile(join(output, manifestFile));
  // Only the exact retained .37 packet used the earlier walkthrough. Its entire
  // manifest must still match the recomputed record below. Never select it for new source.
  const retainedPrimary = profile === primary && version === "0.9.37" &&
    entry(manifestFile, savedManifest).sha256 === "9ae18e8e4b11259a3d619de1ed6bd8207f858933d7cfc7e9bb475a5a625e073b";
  const headers = await readRegularFile(join(output, metadataFile));
  if (headers.toString("utf8") !== json(productionHeaders)) throw new Error("Release headers do not match the approved policy.");
  const files = [];
  let displayedSize;
  for (const path of allowed) {
    const bytes = await readPublicFile(join(output, siteDirectory), path);
    if (!bytes.equals(canonicalFile(version, path, bytes))) throw new Error("Release text must use canonical LF line endings.");
    if ((allowed === publicFiles || allowed === primaryFiles) && !bytes.equals(guestAsset(path, bytes)))
      throw Error("Release contains local-only assets or a changed guest policy.");
    if (allowed === publicFiles && !legacyGuest.has(version)) assertWalletFree(path, bytes, version);
    if (profile === primary) checkPrimary(path, bytes, version, retainedPrimary);
    if (profile && path === "js/local-pinning.js" && !isHistoricalAdapter(version) &&
        !bytes.equals(canonicalFile(version,guestSource,await readPublicFile(project,guestSource))))
      throw Error("Public guest adapter differs from source.");
    if (profile && path === "js/config.js") checkAppVersion(bytes, version);
    if (path === "index.html") {
      const html = siteDocument(bytes);
      if (!bytes.equals(Buffer.from(html))) throw new Error("Release HTML does not enforce the read-only connection policy.");
      displayedSize = html.match(releaseBytesAttribute)?.[1];
    }
    files.push(entry(path, bytes));
  }
  const record = manifest(version, files, entry(metadataFile, headers), profile);
  if (savedManifest.toString("utf8") !== json(record)) {
    throw new Error("Release files do not match the manifest.");
  }
  if (displayedSize !== undefined && Number(displayedSize) !== files.reduce((total, file) => total + file.bytes, 0)) {
    throw new Error("Displayed application size does not match the verified release files.");
  }
  return record;
}

// Local verification harness. The public host must implement the same header and route rules.
export async function releaseHandler(output, version, profile) {
  if (profile !== fallback) throw Error("Use the intercepted synthetic preview for wallet-enabled review.");
  const record = await verifyRelease(output, version, profileName(profile));
  const allowed = new Map(record.files.map(file => [file.path, file.sha256]));
  const headers = Object.freeze({ ...productionHeaders, "Cache-Control": "no-store" });
  return async (request, response) => {
    const path = request.url.split("?")[0];
    const file = path === "/" ? "index.html" : path.slice(1);
    if (!["GET", "HEAD"].includes(request.method)) {
      return response.writeHead(405, { ...headers, Allow: "GET, HEAD" }).end();
    }
    if (!allowed.has(file)) return response.writeHead(404, headers).end();
    try {
      const bytes = await readPublicFile(join(output, siteDirectory), file);
      if (entry(file, bytes).sha256 !== allowed.get(file)) return response.writeHead(404, headers).end();
      response.writeHead(200, { ...headers,
        "Content-Type": releaseMediaType(file), "Content-Length": bytes.length });
      return response.end(request.method === "HEAD" ? undefined : bytes);
    } catch {
      return response.writeHead(404, headers).end();
    }
  };
}

const previewPort = 8034;
const previewHost = "127.0.0.1";

// Serve a verified snapshot only. Preview never grants access to the development tree.
export async function previewHandler(output, version, source = project, profile = fallback) {
  if (profile !== fallback) throw Error("Use the intercepted synthetic preview for wallet-enabled review.");
  if (filesForRelease(version) !== publicFiles || legacyGuest.has(version)) throw Error("Preview requires a wallet-free release.");
  const record = await verifyRelease(output, version, profile);
  await verifyReleaseSource(source, record);
  const snapshot = new Map();
  for (const file of record.files) {
    const data = await readPublicFile(join(output, siteDirectory), file.path);
    if (data.length !== file.bytes || createHash("sha256").update(data).digest("hex") !== file.sha256)
      throw Error("The preview changed during verification.");
    snapshot.set("/" + file.path, data);
  }
  const headers = {
    ...productionHeaders, "Cache-Control": "no-store",
    "Content-Security-Policy": productionHeaders["Content-Security-Policy"].replace(/connect-src [^;]+/, "connect-src 'none'")
  };
  return (request, response) => {
    if (request.headers.host !== previewHost + ":" + previewPort) return response.writeHead(403, headers).end();
    if (!["GET", "HEAD"].includes(request.method)) return response.writeHead(405, { ...headers, Allow: "GET, HEAD" }).end();
    const name = request.url === "/" ? "/index.html" : request.url;
    const data = snapshot.get(name);
    if (!data) return response.writeHead(404, headers).end();
    response.writeHead(200, { ...headers, "Content-Length": data.length,
      "Content-Type": releaseMediaType(name) });
    response.end(request.method === "HEAD" ? undefined : data);
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { version: currentVersion } = JSON.parse(await readFile(join(project, "package.json"), "utf8"));
    const [command, profile, requestedVersion, ...extra] = process.argv.slice(2);
    if (!["build", "verify", "preview", "check-paths"].includes(command) || extra.length ||
        (command === "check-paths" && profile !== undefined) || (command !== "verify" && requestedVersion !== undefined)) {
      throw new Error("Use build or verify with an explicit profile, preview restricted-wallet-free, or check-paths.");
    }
    if (command === "check-paths") {
      checkTrackedPaths();
      console.log("Release safety check passed for tracked paths.");
    } else {
      const version = releaseVersion(requestedVersion ?? currentVersion);
      const directory = join(project, "release");
      const output = join(directory, artifactName(version, profile));
      if (command === "build") {
        checkTrackedPaths();
        await mkdir(directory, { recursive: true });
      }
      await requireDirectory(directory);
      if (command === "build") await buildRelease({ output, version, profile });
      if (command === "preview") {
        if (version !== currentVersion) throw Error("Preview the current release only.");
        const { createServer } = await import("node:http");
        const server = createServer(await previewHandler(output, version, project, profile));
        server.once("error", () => { console.error("Public preview could not listen on the dedicated loopback port."); process.exitCode = 1; });
        server.listen(previewPort, previewHost, () => console.log(`Public preview http://${previewHost}:${previewPort}/ · Ctrl+C to stop`));
      } else {
        const record = await verifyRelease(output, version, profile);
        console.log(`Verified ${record.files.length} ${profile} files in release/${artifactName(version, profile)}/site. No deployment approval.`);
      }
    }
  } catch (error) {
    console.error(error.code === "EEXIST" ? "The release directory already exists. Retain or move it before building again." : error.message);
    process.exitCode = 1;
  }
}
