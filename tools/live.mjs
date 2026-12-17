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

export async function previewFiles(root = project) {
  const {version} = JSON.parse(await readPublicFile(root, "package.json"));
  const files = await releaseContents(root, version, primary);
  const html = files.get("index.html").toString();
  const wallet = files.get("js/wallet.js").toString();
  const discovery = /\/\* START: Injected wallet discovery \*\/[\s\S]*?\/\* END: Injected wallet discovery \*\//g;
  check(wallet.match(discovery)?.length === 1);
  files.set("js/wallet.js", Buffer.from(wallet.replace(discovery,
    "export function discoverWalletProviders(){return () => {}}")));
  const page = html.replace(/connect-src [^;]+;/, "connect-src 'self';")
    .replace("<title>", "<title>Local UI preview · ")
    .replace('src="js/script.js"', 'src="live.js"');
  check(page.includes("connect-src 'self';") && page.includes('src="live.js"') &&
    !page.includes("127.0.0.1:8787") && page.includes("Local UI preview"));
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
export async function startPreview(useExtension = false) {
  let snapshot = await previewFiles();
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
      pending = pending.then(() => previewFiles()).then(files => { snapshot = files; console.log("Preview updated."); })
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
  const preview = await startPreview(process.argv[2]==="--live-server");
  console.log("Open http://127.0.0.1:5501/ in a wallet-free browser. Save edits in master. Ctrl+C stops the preview.");
  process.once("SIGINT",preview.close);
}
