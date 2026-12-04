import { createReadStream } from "node:fs";
import { once } from "node:events";
import { realpath, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { COMPANION_HOST } from "../js/companion-config.js";

const root = await realpath(fileURLToPath(new URL("../", import.meta.url)));
const port = Number(process.env.PINHIVE_DEV_PORT ?? "8000");
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("PINHIVE_DEV_PORT must be a port from 1024 to 65535.");
export const origin = `http://${COMPANION_HOST}:${port}`;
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
    response.writeHead(200, { "Content-Type": types[extname(asset)], "Content-Length": metadata.size,
      "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
      "Content-Security-Policy": "frame-ancestors 'none'",
      "Referrer-Policy": "no-referrer",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()" });
    if (request.method === "HEAD") return response.end();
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
