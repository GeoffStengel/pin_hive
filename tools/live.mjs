// Live preview from master. Never create a second editable website.
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { watch } from "node:fs";
import { readFile,realpath } from "node:fs/promises";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { primary, readPublicFile, releaseContents, productionHeaders, releaseMediaType } from "./release.mjs";
import { riskCategories } from "./release-evidence.mjs";

const project = fileURLToPath(new URL("../", import.meta.url));
const check = ok => { if (!ok) throw Error("Unsafe or unexpected Live Server input"); };

/* START: Simulated wallet for the isolated preview only */
// Build only the signing helpers missing from the public read-only vendor module.
// The account is generated in the preview tab and discarded on reload.
let signerModule;
async function previewSigner() {
  const { checkedBuild } = await import("./pages-static.mjs");
  const build = await checkedBuild();
  const result = await build({
    stdin: { contents: 'export { SigningKey, computeAddress } from "ethers";', resolveDir: project },
    write: false, bundle: true, platform: "browser", format: "esm", target: "es2022",
    minify: true, legalComments: "inline", sourcemap: false
  });
  check(result.outputFiles.length === 1);
  return Buffer.from(result.outputFiles[0].contents);
}

const previewDiscovery = String.raw`
/* START: Local preview wallet */
import { SigningKey, computeAddress } from "./preview-signer.js";

export function discoverWalletProviders(target, onProviders) {
  if (target !== target.top || target.location.origin !== "http://127.0.0.1:5501") return () => {};
  let signer, address;
  const word = value => "0x" + value.toString(16).padStart(64, "0");
  function approve(action) {
    if (!target.confirm("PinHive local preview · Simulated wallet\n\n" + action +
        "\n\nNo real wallet, tokens or transaction.")) {
      throw Object.assign(Error("Simulation declined."), { code: 4001 });
    }
  }
  const provider = {
    async request({ method, params }) {
      if (method === "eth_chainId") return mainnet;
      if (method === "eth_accounts") return address ? [address] : [];
      if (method === "eth_requestAccounts") {
        approve("Connect a temporary test account with 1 simulated MOOP?");
        signer = new SigningKey(crypto.getRandomValues(new Uint8Array(32)));
        address = computeAddress(signer.publicKey);
        return [address];
      }
      if (address && method === "eth_call") {
        const { to, data } = params[0];
        if (to.toLowerCase() !== tokenAddress) return "0x"; // No ENS record.
        if (data === "0x313ce567") return word(BigInt(decimals));
        if (data === "0x70a08231" + address.slice(2).toLowerCase().padStart(64, "0")) return word(tokenUnit);
      }
      if (address && method === "eth_signTypedData_v4" && params[0] === address) {
        const payload = JSON.parse(params[1]);
        const { message } = payload;
        const expires = Number(message.expiresAt) * 1000;
        if (payload.primaryType === "MoopAccess" && message.origin === target.location.origin &&
            message.account === address.toLowerCase() && message.token === tokenAddress &&
            message.purpose === "Verify wallet ownership for PinHive only. No transfer or device access." &&
            /^0x[0-9a-f]{64}$/.test(message.nonce) && expires > Date.now() &&
            expires <= Date.now() + websiteAccessLifetime &&
            params[1] === JSON.stringify(TypedDataEncoder.getPayload(accessDomain, accessTypes, message))) {
          approve("Sign the MOOP Access message for this local preview?");
          return signer.sign(TypedDataEncoder.hash(accessDomain, accessTypes, message)).serialized;
        }
      }
      throw Object.assign(Error("Only simulated MOOP verification is available."), { code: 4200 });
    }
  };
  onProviders([{ provider, name: "Simulated wallet", key: "preview" }]);
  return () => {};
}
/* END: Local preview wallet */
`;
/* END: Simulated wallet for the isolated preview only */

export async function previewFiles(root = project, { simulateWallet = false } = {}) {
  const {version} = JSON.parse(await readPublicFile(root, "package.json"));
  const files = await releaseContents(root, version, primary);
  let page = files.get("index.html").toString()
    .replace(/connect-src [^;]+;/, "connect-src 'self';")
    .replace("<title>", "<title>Local UI preview · ")
    .replace('src="js/script.js"', 'src="live.js"');
  check(page.includes("connect-src 'self';") && page.includes('src="live.js"') &&
    !page.includes("127.0.0.1:8787") && page.includes("Local UI preview"));

  // Leave the website's provider discovery intact unless the launcher explicitly
  // selects simulation. Never switch providers based on a URL or browser input.
  if (simulateWallet) {
    const wallet = files.get("js/wallet.js").toString();
    const discovery = /\/\* START: Injected wallet discovery \*\/[\s\S]*?\/\* END: Injected wallet discovery \*\//g;
    check(wallet.match(discovery)?.length === 1);
    signerModule ??= await previewSigner();
    files.set("js/preview-signer.js", Buffer.from(signerModule));
    files.set("js/wallet.js", Buffer.from(wallet.replace(discovery, () => previewDiscovery)));
    page = page.replace('class="brand-tagline">Explore &amp; preserve IPFS content', 'class="brand-tagline">Local preview · Simulated wallet')
      .replace('id="wallet-dropdown-heading">Wallet', 'id="wallet-dropdown-heading">Wallet · Simulation');
    check(page.includes("Local preview · Simulated wallet") && page.includes("Wallet · Simulation"));
  }
  files.set("index.html", Buffer.from(page));
  const hash = createHash("sha256");
  for (const [name, bytes] of files) {
    if (!name.endsWith(".png")) check(!riskCategories(bytes.toString()).length);
    hash.update(name).update(bytes);
  }
  const revision = hash.digest("hex");
  files.set("live.js", Buffer.from([
    'if (self !== top || !["http://127.0.0.1:5501","http://localhost:5501"].includes(location.origin)) {',
    '  document.documentElement.replaceChildren();',
    '} else {',
    '  async function reload() {',
    '    try {',
    '      const res = await fetch("./revision.txt",{cache:"no-store",redirect:"error",credentials:"omit"});',
    '      const value = res.ok && await res.text();',
    '      if (value && /^[a-f0-9]{64}$/.test(value) && value !== "'+revision+'") return location.reload();',
    '    } catch {}',
    '    setTimeout(reload, document.hidden ? 5000 : 1500);',
    '  }',
    '  setTimeout(reload, 1500);',
    '  await import("./js/script.js");',
    '}'
  ].join("\n")));
  files.set("revision.txt", Buffer.from(revision));
  return files;
}

// Serve the current in-memory source snapshot only. No project directory is mounted.
export function previewRequest(files, request, response) {
  const policy = "Content-Security-Policy";
  const headers = {...productionHeaders, "Cache-Control":"no-store", "Cross-Origin-Resource-Policy":"same-origin",
    [policy]: productionHeaders[policy].replace(/connect-src [^;]+/, "connect-src 'self'")};
  const host = "127.0.0.1:5501";
  if (request.headersDistinct.host?.length !== 1 || request.headers.host !== host ||
      (request.headers.origin && request.headers.origin !== "http://" + host) ||
      !["none","same-origin",undefined].includes(request.headers["sec-fetch-site"]))
    return response.writeHead(403, headers).end();
  if (!["GET","HEAD"].includes(request.method)) return response.writeHead(405, headers).end();
  if (!request.url.startsWith("/")) return response.writeHead(404, headers).end();
  const key = request.url.slice(1) || "index.html";
  const data = files.get(key);
  if (!data || !releaseMediaType(key)) return response.writeHead(404, headers).end();
  return response.writeHead(200, {...headers,"Content-Type":releaseMediaType(key),"Content-Length":data.length})
    .end(request.method === "HEAD" ? undefined : data);
}

// Optional VS Code installation. Never serve the workspace as the static root.
async function installedLiveServer() {
  const file=join(homedir(),".vscode","extensions","ritwickdey.liveserver-5.7.10","node_modules","live-server","index.js");
  check(await realpath(file)===file && createHash("sha256").update(await readFile(file)).digest("hex")===
    "4d63178979dda6685df246ec0ef3d5ee02a74b9684fab1b80df621c87486de93");
  return createRequire(import.meta.url)(file);
}
export async function startPreview(useExtension = false, simulateWallet = false) {
  const loadSnapshot = () => previewFiles(project, { simulateWallet });
  let snapshot = await loadSnapshot();
  const serve = (request,response) => previewRequest(snapshot,request,response);
  const extension = useExtension ? await installedLiveServer() : null;
  const server = extension ? extension.start({host:"127.0.0.1", port:5501, open:false, cors:false,
    root:join(project,"images"), watch:["css","images","js","index.html","package.json"].map(p=>join(project,p)),
    middleware:[serve], logLevel:0, disableGlobbing:true}) :
    createServer({headersTimeout:5000,requestTimeout:8000,maxHeaderSize:8192},serve);
  // The revision endpoint handles refresh. Do not expose an upgrade/proxy endpoint.
  if (extension) server.removeAllListeners("upgrade");
  server.maxConnections = 24;
  if (!extension) server.listen(5501,"127.0.0.1");
  try { await once(server,"listening"); } catch (error) { extension?.shutdown(); throw error; }
  const watchers = [];
  let timer, pending = Promise.resolve();
  function refresh() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      pending = pending.then(loadSnapshot).then(files => { snapshot = files; console.log("Preview updated."); })
        .catch(() => console.error("Preview unchanged. Check the saved source files."));
    }, 250);
  }
  function close() {
    clearTimeout(timer);
    for (const watcher of watchers) watcher.close();
    if (extension) extension.shutdown();
    else server.close();
    server.closeAllConnections();
  }
  try {
    if (extension) {
      extension.watcher.on("all",refresh);
      await once(extension.watcher,"ready");
    } else {
      for (const folder of ["css","images","js"]) watchers.push(watch(join(project,folder),{recursive:true},refresh));
      watchers.push(watch(project, (_, file) => { if (["index.html","package.json"].includes(file)) refresh(); }));
    }
    return {close};
  } catch (error) { close(); throw error; }
}
if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  check(args.every(arg => ["--live-server", "--simulated-wallet"].includes(arg)));
  const simulateWallet = args.includes("--simulated-wallet");
  const preview = await startPreview(args.includes("--live-server"), simulateWallet);
  console.log("Open http://127.0.0.1:5501/ ·", simulateWallet ? "Simulated wallet only." :
    "Browser wallets enabled. Check the origin and message before approving.");
  console.log("Save edits in master. Ctrl+C stops the preview.");
  process.once("SIGINT",preview.close);
}
