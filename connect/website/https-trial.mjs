import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { bridgePort, websiteOrigin } from "./bridge.mjs";

export const httpsOrigin = "https://pinhive.xyz";
export const trialPath = "/connect-trial/";

// Keep the accepted trial response policy separate from the production release policy.
export const httpsTrialHeaders = Object.freeze({
  "Content-Security-Policy": `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src http://127.0.0.1:${bridgePort}; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; worker-src 'none'`,
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
  "Strict-Transport-Security": "max-age=86400",
  "Cache-Control": "no-store"
});

function replaceOnce(text, from, to) {
  const parts = text.split(from);
  if (parts.length !== 2) throw Error("Unexpected trial script profile");
  return parts.join(to);
}

// This creates only an in-memory candidate. It does not alter native origin trust or a Pages artifact.
export async function httpsTrialAssets() {
  const readText = async path => (await readFile(new URL(path, import.meta.url), "utf8")).replaceAll("\r\n", "\n");
  const [html, source, style, logo] = await Promise.all([
    readText("./index.html"),
    readText("./status.js.txt"),
    readText("../help/compact.css"),
    readFile(new URL("../../images/pin_hive_logo_128.png", import.meta.url))
  ]);
  const script = replaceOnce(
    replaceOnce(source, `const site = "${websiteOrigin}";`, `const site = "${httpsOrigin}";`),
    'const pagePath = "/";', `const pagePath = "${trialPath}";`
  );
  return new Map([
    [trialPath, ["text/html", Buffer.from(html)]],
    [trialPath + "status.js", ["application/javascript", Buffer.from(script)]],
    [trialPath + "compact.css", ["text/css", Buffer.from(style)]],
    [trialPath + "logo.png", ["image/png", logo]]
  ]);
}

// Produce a reviewable byte and policy manifest without contacting the host.
export async function trialManifest() {
  return manifestFor(await httpsTrialAssets());
}

// Provider-neutral, offline route specification. Keep files outside the
// published tree. Only exact URL matches may resolve to a reviewed asset.
export async function trialHostPlan() {
  const manifest = await trialManifest();
  return Object.freeze({
    origin: manifest.origin, reviewedManifest: manifest.sha256,
    http: Object.freeze({ exact: trialPath, status: 308, location: manifest.origin + trialPath }),
    methods: Object.freeze(["GET", "HEAD"]),
    headersOnAllHttpsResponses: manifest.headers,
    exact: Object.freeze(manifest.assets.map(({ path, mime, length, sha256 }) => Object.freeze({
      path, file: path === trialPath ? "entry.html" : path.slice(trialPath.length),
      status: 200, mime, length, sha256
    }))),
    otherwise: Object.freeze({ prefix: trialPath, status: 404 }),
    transformations: false, upstreamFallback: false, directoryIndex: false
  });
}

function manifestFor(candidate) {
  const hash = bytes => createHash("sha256").update(bytes).digest("hex");
  const assets = Array.from(candidate, ([path, [mime, bytes]]) =>
    Object.freeze({ path, mime, length: bytes.length, sha256: hash(bytes) }));
  const plan = { origin: httpsOrigin, headers: httpsTrialHeaders, assets: Object.freeze(assets) };
  return Object.freeze({ ...plan, sha256: hash(JSON.stringify(plan)) });
}

function requirePolicy(response, path) {
  for (const [name, value] of Object.entries(httpsTrialHeaders)) {
    if (response.headers.get(name) !== value) throw Error(`Trial response policy differs at ${path}: ${name}`);
  }
}

async function verifyBytes(response, expected, path, signal) {
  if (!response.body) throw Error(`Missing trial response body at ${path}`);
  const reader = response.body.getReader();
  const stop = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener("abort", stop, { once: true });
  let offset = 0;
  try {
    signal.throwIfAborted();
    for (;;) {
      const { value, done } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      if (value.length > expected.length - offset ||
          !Buffer.from(value).equals(expected.subarray(offset, offset + value.length))) {
        throw Error(`Trial response bytes differ at ${path}`);
      }
      offset += value.length;
    }
    if (offset !== expected.length) throw Error(`Incomplete trial response at ${path}`);
  } finally {
    signal.removeEventListener("abort", stop);
    await reader.cancel().catch(() => {});
  }
}

export async function verifyHttpsTrial(request, reviewedDigest, cancellation) {
  const timeout = AbortSignal.timeout(30000);
  const trial = cancellation ? AbortSignal.any([timeout, cancellation]) : timeout;
  trial.throwIfAborted();
  const assets = await httpsTrialAssets();
  // Verify the very same in-memory bytes that will be used for comparisons.
  if (reviewedDigest !== manifestFor(assets).sha256) throw Error("Missing or changed HTTPS review digest");
  let requests = 0;
  const receive = async (url, method) => {
    trial.throwIfAborted();
    if (++requests > 17) throw Error("Trial request limit");
    const signal = AbortSignal.any([trial, AbortSignal.timeout(5000)]);
    const response = await request(url, { method, redirect: "manual", credentials: "omit", cache: "no-store",
      headers: { "Accept-Encoding": "identity" }, signal });
    if (signal.aborted) {
      await response.body?.cancel().catch(() => {});
      signal.throwIfAborted();
    }
    // A static trial never sets credentials, redirects via Refresh, installs
    // service workers, clears origin data or initiates third-party preloads.
    if (response.redirected || (response.url && response.url !== url) ||
        (url.startsWith("https:") && response.headers.has("Location")) ||
        ["Refresh", "Link", "Set-Cookie", "Service-Worker-Allowed", "Clear-Site-Data",
          "Content-Disposition", "Alt-Svc", "Speculation-Rules", "Report-To", "Reporting-Endpoints",
          "NEL", "Accept-CH", "Critical-CH"].some(header => response.headers.has(header))) {
      await response.body?.cancel().catch(() => {});
      throw Error("Unexpected navigation or side effects in trial response");
    }
    return { response, signal };
  };
  const { response: redirect } = await receive("http://pinhive.xyz" + trialPath, "HEAD");
  if (![301, 308].includes(redirect.status) || redirect.headers.get("Location") !== httpsOrigin + trialPath) {
    throw Error("Trial path did not redirect directly to its exact HTTPS URL");
  }

  for (const [path, [mime, bytes]] of assets) {
    for (const method of ["HEAD", "GET"]) {
      const { response, signal } = await receive(httpsOrigin + path, method);
      try {
        const type = response.headers.get("Content-Type")?.toLowerCase();
        if (response.status !== 200 || (type !== mime && (mime === "image/png" || type !== mime + "; charset=utf-8"))) {
          throw Error(`Unexpected trial status or MIME type for ${method} ${path}`);
        }
        if (response.headers.has("Content-Encoding") || response.headers.has("Content-Range") ||
            (response.headers.has("Content-Length") && response.headers.get("Content-Length") !== String(bytes.length))) {
          throw Error(`Unexpected trial transfer at ${path}`);
        }
        requirePolicy(response, path);
        if (method === "GET") await verifyBytes(response, bytes, path, signal);
      } finally {
        if (response.body && !response.body.locked) await response.body.cancel().catch(() => {});
      }
    }
  }
  for (const name of ["index.html", "unlisted", ".env", "api/v0/id"]) {
    const path = trialPath + name;
    for (const method of ["HEAD", "GET"]) {
      const { response } = await receive(httpsOrigin + path, method);
      try {
        if (response.status !== 404) throw Error(`Expected a closed trial route for ${method} ${path}`);
        requirePolicy(response, path);
      } finally { if (response.body) await response.body.cancel().catch(() => {}); }
    }
  }
  trial.throwIfAborted();
  return { assets: assets.size, requests };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  if (process.argv.length === 3 && process.argv[2] === "--offline-manifest") {
    console.log(JSON.stringify(await trialManifest(), null, 2));
  } else if (process.argv.length === 3 && process.argv[2] === "--offline-host-plan") {
    console.log(JSON.stringify(await trialHostPlan(), null, 2));
  } else if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0") {
    console.error("HTTPS trial verification requires normal TLS certificate validation.");
    process.exitCode = 64;
  } else if (process.argv.length !== 4 || process.argv[2] !== "--verify-approved-https-trial") {
    console.error("Use --verify-approved-https-trial <reviewed-sha256> only after owner approval of the exact trial assets.");
    process.exitCode = 64;
  } else {
    try {
      const result = await verifyHttpsTrial(fetch, process.argv[3]);
      console.log(`Verified ${result.assets} trial assets and closed routes in ${result.requests} bounded requests.`);
    } catch (error) {
      console.error("HTTPS trial qualification stopped: " + error.message);
      process.exitCode = 1;
    }
  }
}
