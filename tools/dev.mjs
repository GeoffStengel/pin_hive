import { createReadStream } from "node:fs";
import { once } from "node:events";
import { readFile, realpath, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { COMPANION_HOST } from "../js/companion-config.js";
import { configuredPreservationAudit } from "../js/community-store.js";
import { APP_VERSION } from "../js/config.js";
import { sizeDevelopmentIndex } from "./release.mjs";

const root = await realpath(fileURLToPath(new URL("../", import.meta.url)));
const port = Number(process.env.PINHIVE_DEV_PORT ?? "8000");
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("PINHIVE_DEV_PORT must be a port from 1024 to 65535.");
export const origin = `http://${COMPANION_HOST}:${port}`;
const pilotSetting = process.env.PINHIVE_DEV_AUDIT_SOURCE;
const useLocalAuditGateway = process.env.PINHIVE_DEV_AUDIT_LOCAL_GATEWAY === "1";
const developmentStatus = process.env.PINHIVE_DEV_CONNECT_STATUS === "1"
  ? await import("../connect/website/development.mjs") : null;
if (developmentStatus && (origin !== developmentStatus.integratedOrigin || process.env.PINHIVE_FOUNDING_HIVE === "1" ||
    pilotSetting !== undefined || useLocalAuditGateway)) {
  throw new Error("The Connect status trial requires its exact local origin with Founding Hive and audit overrides disabled.");
}
const statusClient = developmentStatus ? await developmentStatus.developmentClient() : null;
const statusStyles = developmentStatus ? await developmentStatus.developmentStyles() : null;
if (useLocalAuditGateway && pilotSetting === undefined) throw new Error("Set the development audit source before enabling the local gateway.");
let pilotConfig;
let pilotGateway;
let pilotConnectionSources;
if (pilotSetting !== undefined) {
  const source = configuredPreservationAudit(JSON.parse(pilotSetting));
  const config = await readFile(resolve(root, "js/config.js"), "utf8");
  const unsetSource = "export const PRESERVATION_AUDIT_SOURCE = null;";
  if (!config.includes(unsetSource)) throw new Error("The development audit override requires an unset source file.");
  pilotConfig = Buffer.from(config.replace(unsetSource, `export const PRESERVATION_AUDIT_SOURCE = ${JSON.stringify(source)};`));
  if (useLocalAuditGateway) {
    const gatewayOrigin = "http://127.0.0.1:8080";
    const targets = { ipns: source.name, ipfs: source.checkpoint };
    pilotConnectionSources = `${gatewayOrigin}/ipns/${targets.ipns} ${gatewayOrigin}/ipfs/${targets.ipfs}`;
    const gatewayCode = await readFile(resolve(root, "js/gateway.js"), "utf8");
    const auditGatewayLoop = "for (const gateway of [primaryGateway, fallbackGateway]) {";
    if (gatewayCode.split(auditGatewayLoop).length !== 2) throw new Error("The development audit gateway override could not find the audit route.");
    // Only the development responses change. The audit still uses the normal bounded fetch and verifier.
    pilotGateway = Buffer.from(gatewayCode.replace(auditGatewayLoop,
      `if (target !== ${JSON.stringify(targets)}[kind]) return;
  for (const gateway of [{ name: "local-kubo", origin: ${JSON.stringify(gatewayOrigin)} }]) {`));
  }
}
const hive = process.env.PINHIVE_FOUNDING_HIVE === "1"
  ? await (await import("../founding/service.mjs")).startLocalHive(origin) : null;
const types = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".png": "image/png" };

/* START: Loopback-only static development server */
export const server = createServer({
  headersTimeout: 5_000, requestTimeout: 8_000, connectionsCheckingInterval: 1_000, maxHeaderSize: 8_192
}, async (request, response) => {
  if (request.headers.host !== `${COMPANION_HOST}:${port}` || request.headersDistinct.host?.length !== 1) {
    response.writeHead(403).end();
    return;
  }
  if (hive && await hive(request, response)) return;
  if (!hive && request.method === "GET" && request.url === "/api/hive") {
    response.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff" });
    response.end(JSON.stringify({ enabled: false, status: "disabled", code: "founding-hive-disabled" }));
    return;
  }
  if (!["GET", "HEAD"].includes(request.method)) {
    response.writeHead(405, { Allow: "GET, HEAD" }).end();
    return;
  }
  if (developmentStatus && request.url === developmentStatus.clientPath) {
    response.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Content-Length": statusClient.length,
      "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    return response.end(request.method === "HEAD" ? undefined : statusClient);
  }
  const path = request.url.split("?")[0];
  const asset = path === "/" ? "/index.html" : path;
  if (!/^\/(?:index\.html|css\/[\w-]+\.css|js\/(?:vendor\/)?[\w-]+\.js|images\/[\w-]+\.png)$/.test(asset)) {
    response.writeHead(404).end();
    return;
  }
  try {
    const expected = resolve(root, `.${asset}`);
    const file = await realpath(expected);
    if (file !== expected) throw new Error("Invalid asset");
    const metadata = await stat(file);
    if (!metadata.isFile()) throw new Error("Invalid asset");
    const html = asset === "/index.html" ? await readFile(file) : null;
    let body = asset === "/js/config.js" ? pilotConfig : asset === "/js/gateway.js" ? pilotGateway :
      html && await sizeDevelopmentIndex(root, APP_VERSION, html).catch(() => html);
    if (html && developmentStatus) {
      if (request.url !== "/") return response.writeHead(404).end();
      body = developmentStatus.insertStatusPanel(body);
    }
    if (asset === "/css/style.css" && statusStyles) body = Buffer.concat([await readFile(file), Buffer.from("\n"), statusStyles]);
    if (html && pilotConnectionSources) {
      const connect = "connect-src 'self' ";
      const page = body.toString("utf8");
      if (page.split(connect).length !== 2) throw new Error("The development audit gateway override could not bind its CSP paths.");
      body = Buffer.from(page.replace(connect, `${connect}${pilotConnectionSources} `));
    }
    response.writeHead(200, { "Content-Type": types[extname(asset)], "Content-Length": body?.length ?? metadata.size,
      "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
      "Content-Security-Policy": "frame-ancestors 'none'",
      "Referrer-Policy": "no-referrer",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()" });
    if (request.method === "HEAD") return response.end();
    if (body) return response.end(body);
    const stream = createReadStream(file);
    stream.on("error", () => response.destroy());
    response.on("close", () => stream.destroy());
    stream.pipe(response);
  } catch {
    response.writeHead(404).end();
  }
});
server.maxConnections = 32;
server.listen(port, COMPANION_HOST);
await once(server, "listening");
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(`PinHive development server at ${origin}/`);
}
/* END: Loopback-only static development server */
