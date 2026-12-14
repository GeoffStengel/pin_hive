import { createServer } from "node:http";
import { once } from "node:events";
import { bridgePort, websiteOrigin } from "./bridge.mjs";

// This server has a fixed asset map and no directory, file or proxy lookup.
export async function openTrialSite(assets, port = Number(new URL(websiteOrigin).port)) {
  const entries = new Map([
    ["/", ["text/html; charset=utf-8", assets.html]],
    ["/status.js", ["application/javascript; charset=utf-8", assets.script]],
    ["/compact.css", ["text/css; charset=utf-8", assets.style]],
    ["/logo.png", ["image/png", assets.logo]]
  ]);
  return openLocalSite(entries, port);
}

export async function openLocalSite(entries, port, integrated = false) {
  const policy = {
    "Content-Security-Policy": integrated ?
      `default-src 'none'; base-uri 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self' http://127.0.0.1:${bridgePort} https://ipfs.io https://gateway.pinata.cloud https://*.ipfs.dweb.link; form-action 'none'; frame-ancestors 'none'; worker-src 'none'; object-src 'none'` :
      `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src http://127.0.0.1:${bridgePort}; frame-ancestors 'none'; form-action 'none'; base-uri 'none'`,
    "X-Frame-Options": "DENY",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",
    "Connection": "close"
  };
  let host;
  const server = createServer({ requestTimeout: 4000, headersTimeout: 3500, connectionsCheckingInterval: 500, maxHeaderSize: 4096 }, (req, res) => {
    if (req.socket.remoteAddress !== "127.0.0.1" || req.headersDistinct.host?.length !== 1 || req.headers.host !== host) {
      return res.writeHead(403, policy).end();
    }
    if (req.method !== "GET" && req.method !== "HEAD") return res.writeHead(405, { ...policy, Allow: "GET, HEAD" }).end();
    // Direct OS launches have no referring site. A public page cannot
    // navigate to or embed this origin as a route into Connect.
    const source = req.headersDistinct["sec-fetch-site"];
    const destination = req.headers["sec-fetch-dest"];
    if ((source && (source.length !== 1 || !["none", "same-origin"].includes(source[0]))) ||
        ["frame", "iframe", "object", "embed", "serviceworker", "sharedworker", "worker"].includes(destination) ||
        req.headers.origin && req.headers.origin !== "http://" + host) {
      return res.writeHead(403, policy).end();
    }
    const asset = entries.get(req.url);
    if (!asset) return res.writeHead(404, policy).end();
    res.writeHead(200, { ...policy, "Content-Type": asset[0], "Content-Length": Buffer.byteLength(asset[1]) });
    res.end(req.method === "HEAD" ? undefined : asset[1]);
  });
  server.maxConnections = 8;
  server.maxRequestsPerSocket = 1;
  server.setTimeout(4000, socket => socket.destroy());
  server.listen({ host: "127.0.0.1", port, exclusive: true });
  await once(server, "listening");
  host = `127.0.0.1:${server.address().port}`;
  return { origin: `http://${host}`, close: () => { server.close(); server.closeAllConnections(); } };
}
