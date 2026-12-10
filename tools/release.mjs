import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const project = fileURLToPath(new URL("../", import.meta.url));
const siteDirectory = "site";
const publicLogo = "images/pin_hive_logo_128.png";
export const publicFiles = Object.freeze([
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

// Retained artifacts still use their original, explicit asset list for verification and rollback.
const previousPublicFiles = Object.freeze(publicFiles.filter((path) => path !== "js/resource-protection.js"));
const legacyPublicFiles = Object.freeze(previousPublicFiles.map((path) =>
  path === publicLogo ? "images/pin_hive_logo_transparent_BKGD.png" : path));
export const filesForRelease = (version) => ["0.9.26", "0.9.27"].includes(version) ? legacyPublicFiles :
  ["0.9.28", "0.9.29", "0.9.30"].includes(version) ? previousPublicFiles : publicFiles;
const preserveOriginalLineEndings = new Set(["0.9.26", "0.9.27", "0.9.28"]);
const privateDirectories = new Set([".aws", ".pinhive", ".ssh"]);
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

function canonicalFile(version, path, bytes) {
  if (preserveOriginalLineEndings.has(version) || extname(path) === ".png" || !bytes.includes(13)) return bytes;
  const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  return Buffer.from(text.replace(/\r\n/g, "\n"));
}

function entry(path, bytes) {
  return { path, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
}

function manifest(version, files, headers) {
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

async function releaseContents(source, version, developmentIndex) {
  releaseVersion(version);
  await requireDirectory(resolve(source));
  const contents = new Map();
  const allowed = filesForRelease(version);
  assertNoPrivateReleasePaths(allowed);
  for (const path of allowed) {
    const input = path === "index.html" && developmentIndex ? developmentIndex : await readPublicFile(source, path);
    const bytes = canonicalFile(version, path, input);
    contents.set(path, path === "index.html" ? Buffer.from(siteDocument(bytes)) : bytes);
  }
  const totalBytes = [...contents.values()].reduce((total, bytes) => total + bytes.length, 0);
  const html = (developmentIndex ?? contents.get("index.html")).toString("utf8");
  // A fixed-width marker records the final site size without changing it.
  contents.set("index.html", Buffer.from(stampSize(html, totalBytes)));
  return contents;
}

export async function sizeDevelopmentIndex(source, version, html) {
  return (await releaseContents(source, version, html)).get("index.html");
}

export async function verifyReleaseSource(source, { version, files }) {
  const contents = await releaseContents(source, version);
  for (const { path, bytes, sha256 } of files) {
    const current = entry(path, contents.get(path));
    if (current.bytes !== bytes || current.sha256 !== sha256) {
      throw new Error("The selected release differs from the current public source. Review and verify a fresh version.");
    }
  }
}

/* START: Build only from individually approved public files */
export async function buildRelease({ source = project, output, version }) {
  const contents = await releaseContents(source, version);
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
  const record = manifest(version, files, entry(metadataFile, headers));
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

export async function verifyRelease(output, version) {
  releaseVersion(version);
  const allowed = filesForRelease(version);
  const paths = allowed.map((path) => `${siteDirectory}/${path}`);
  await verifyDirectory(output, [metadataFile, manifestFile, ...paths]);
  const headers = await readRegularFile(join(output, metadataFile));
  if (headers.toString("utf8") !== json(productionHeaders)) throw new Error("Release headers do not match the approved policy.");
  const files = [];
  let displayedSize;
  for (const path of allowed) {
    const bytes = await readPublicFile(join(output, siteDirectory), path);
    if (!bytes.equals(canonicalFile(version, path, bytes))) throw new Error("Release text must use canonical LF line endings.");
    if (path === "index.html") {
      const html = siteDocument(bytes);
      if (!bytes.equals(Buffer.from(html))) throw new Error("Release HTML does not enforce the read-only connection policy.");
      displayedSize = html.match(releaseBytesAttribute)?.[1];
    }
    files.push(entry(path, bytes));
  }
  const record = manifest(version, files, entry(metadataFile, headers));
  if ((await readRegularFile(join(output, manifestFile))).toString("utf8") !== json(record)) {
    throw new Error("Release files do not match the manifest.");
  }
  if (displayedSize !== undefined && Number(displayedSize) !== files.reduce((total, file) => total + file.bytes, 0)) {
    throw new Error("Displayed application size does not match the verified release files.");
  }
  return record;
}

// Local verification harness. The public host must implement the same header and route rules.
export function releaseHandler(output, version) {
  const allowed = filesForRelease(version);
  return async (request, response) => {
    const path = request.url.split("?")[0];
    const file = path === "/" ? "index.html" : path.slice(1);
    if (!["GET", "HEAD"].includes(request.method)) {
      return response.writeHead(405, { ...productionHeaders, Allow: "GET, HEAD" }).end();
    }
    if (!allowed.includes(file)) return response.writeHead(404, productionHeaders).end();
    try {
      const bytes = await readPublicFile(join(output, siteDirectory), file);
      response.writeHead(200, { ...productionHeaders,
        "Content-Type": mediaTypes[extname(file)], "Content-Length": bytes.length });
      return response.end(request.method === "HEAD" ? undefined : bytes);
    } catch {
      return response.writeHead(404, productionHeaders).end();
    }
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { version: currentVersion } = JSON.parse(await readFile(join(project, "package.json"), "utf8"));
    const [command, requestedVersion, ...extra] = process.argv.slice(2);
    if (!["build", "verify", "check-paths"].includes(command) || extra.length ||
        (command !== "verify" && requestedVersion !== undefined)) {
      throw new Error("Use release:build, release:verify [version], or node tools/release.mjs check-paths.");
    }
    if (command === "check-paths") {
      checkTrackedPaths();
      console.log("Release safety check passed for tracked paths.");
    } else {
      const version = releaseVersion(requestedVersion ?? currentVersion);
      const directory = join(project, "release");
      const output = join(directory, `pinhive-v${version}`);
      if (command === "build") {
        checkTrackedPaths();
        await mkdir(directory, { recursive: true });
      }
      await requireDirectory(directory);
      if (command === "build") await buildRelease({ output, version });
      const record = await verifyRelease(output, version);
      console.log(`Verified ${record.files.length} public files in release/pinhive-v${version}/site.`);
    }
  } catch (error) {
    console.error(error.code === "EEXIST" ? "The release directory already exists. Retain or move it before building again." : error.message);
    process.exitCode = 1;
  }
}
