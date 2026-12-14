import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright-core";
import { integratedOrigin, bridgePort } from "../website/bridge.mjs";
import { localEntries } from "../website/package-local.mjs";
import { clientPath } from "../website/development.mjs";
import { openLocalSite } from "../website/site.mjs";
import { fixedGraph, nestedGraph, nestedCid, importGraph, importCid } from "../pinning/graph.mjs";
import { tierFor } from "../pinning/graph.mjs";
import { qualificationBridge } from "./session.mjs";

/* START: Test-only Edge adapter. No new routes or signing API on the served site. */
// Only the isolated Playwright context receives this closure handle. No key,
// callable signer or request token is assigned to a DOM element or global.
function instrument(source, graph) {
  const end = "})();";
  if (!source.trimEnd().endsWith(end)) throw Error("Unexpected client layout");
  const disconnect = 'if (route === "disconnect") return clear(disconnected);';
  if (source.split(disconnect).length !== 2) throw Error("Unexpected disconnect handler");
  source = source.replace(disconnect, 'if (route === "disconnect") { acknowledged = true; return clear(disconnected); }');
  return source.trimEnd().slice(0, -end.length) + `
    let requested = false, acknowledged = false;
    void captureOfflineClient({
      session() {
        if (!grantIsCurrent() || busy || snapshotState !== "ready") return null;
        return { page, id };
      },
      async request(message) {
        if (requested || !this.session() || pageKeys.privateKey.extractable) throw Error("Inactive client");
        const [scope, origin, host, session, point, intent] = JSON.parse(message);
        if (scope !== "pinhive-pin-recursive-fixture-v1-session" || origin !== site ||
            host !== new URL(api).host || session !== id || point !== page ||
            intent.operation !== "pin-recursive" || intent.cid !== "${graph.cid}" ||
            intent.bytes !== ${graph.encodedBytes} || intent.blocks !== ${graph.blocks} ||
            intent.executionMs !== ${graph.mb === 100 ? 45000 : "undefined"} ||
            intent.importMs !== ${graph.mb === 100 ? 12000 : "undefined"} ||
            intent.expires - intent.issued !== 30000 || Date.now() >= intent.expires) throw Error("Invalid fixture request");
        requested = true;
        return sign(message);
      },
      async read(name) {
        if (!["status","refresh","disconnect"].includes(name)) throw Error("Invalid test action");
        await action(name);
        if (name === "disconnect") return !id && (acknowledged || lastTermination === "browser-disconnected");
        return snapshotState;
      }
    });
  })();`;
}

export async function applicationSession(nodeHash, observe, lab, target) {
  const entries = await localEntries();
  const tier = lab && tierFor(target);
  const vector = tier ? null : lab && target === importCid ? await importGraph() :
    lab && target === nestedCid ? await nestedGraph() : await fixedGraph(Boolean(lab));
  const graph = tier || { cid: vector.cid, encodedBytes: vector.bytes.length, blocks: vector.blocks.length };
  const script = instrument(entries.get(clientPath)[1].toString(), graph);
  const site = await openLocalSite(entries, Number(new URL(integratedOrigin).port), true);
  let browser, bridge;
  async function close() {
    try { await browser?.close(); } finally { site.close(); await bridge?.close(); }
  }
  try {
    browser = await chromium.launch({ channel: "msedge", headless: !lab });
    const page = await browser.newPage({ serviceWorkers: "block" });
    page.setDefaultTimeout(7000);
    const controls = await qualificationBridge(nodeHash, observe, bridgePort);
    bridge = controls.bridge;
    let client;
    await page.exposeBinding("captureOfflineClient", ({ frame }, handle) => {
      if (frame !== page.mainFrame() || client) throw Error("Unexpected page");
      client = handle;
    }, { handle: true });
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.href === site.origin + clientPath) return route.fulfill({ contentType: "text/javascript", body: script });
      return url.origin === site.origin || url.origin === bridge.api ? route.continue() : route.abort();
    });
    const review = page.locator("#connect-trial-status .connect-code");
    await page.goto(site.origin + "/#connect=" + bridge.point + "." + bridge.launch, { waitUntil: "domcontentloaded" });
    await review.waitFor({ state: "visible" });
    const shown = await Promise.race([controls.pending.promise, delay(4000, null, { ref: false })]);
    assert.ok(shown && client && page.url() === site.origin + "/");
    assert.equal(await review.textContent(), shown.code);
    if (lab) {
      assert.equal(await lab.review(shown), shown.id);
      lab.signal.throwIfAborted();
    } else await delay(1050);
    controls.allow(shown.id);
    let session;
    for (let i = 0; i < 100 && !session; i++) {
      session = await client.evaluate(c => c.session());
      if (!session) await delay(50);
    }
    assert.ok(session, "Status did not become ready");
    const binding = controls.bind(session.page, session.id);
    const summary = page.locator("#offline-contribution");
    const clear = () => summary.evaluateAll(nodes => nodes.forEach(node => node.remove()));
    let clearing;
    binding.signal.addEventListener("abort", () => {
      clearing = clear();
      clearing.catch(() => close());
    }, { once: true });
    return {
      binding, close,
      async request(message) {
        assert.ok(binding.current());
        return { host: binding.host, origin: site.origin, remoteAddress: "127.0.0.1",
          proof: await client.evaluate((c, value) => c.request(value), message) };
      },
      async action(name, expected = 200) {
        // The signed revocation stream can finish before the HTTP reply,
        // causing clear() to abort the request. Require either verified proof.
        if (name === "disconnect") {
          assert.equal(await client.evaluate(c => c.read("disconnect")), true);
          assert.ok(binding.signal.aborted);
          return;
        }
        const response = page.waitForResponse(r => r.url() === bridge.api + "/" + name && r.request().method() === "POST");
        const [reply, state] = await Promise.all([response, client.evaluate((c, route) => c.read(route), name)]);
        assert.equal(reply.status(), expected);
        return { state };
      },
      async displayReceipt({ contributions, currentContributions, presence }) {
        assert.ok(binding.current());
        assert.equal(presence, "verified");
        assert.equal(contributions.historical.length, 1);
        assert.equal(contributions.pending, 0);
        assert.equal(contributions.historical[0].cid, graph.cid);
        assert.equal(contributions.encodedBytes, graph.encodedBytes);
        assert.equal(currentContributions.verifiedEncodedBytes, graph.encodedBytes);
        assert.equal(currentContributions.coverage, "complete");
        const text = "1 recorded contribution · " + contributions.encodedBytes + " B historical · " +
          currentContributions.verifiedEncodedBytes + " B verified now";
        await page.locator("#connect-trial-management").evaluate((panel, message) => {
          const row = document.createElement("p");
          row.id = "offline-contribution";
          row.className = "record-note";
          row.setAttribute("role", "status");
          row.textContent = message;
          panel.append(row);
        }, text);
        if (!binding.current()) { await clear(); throw Error("Session expired"); }
        await summary.waitFor({ state: "visible" });
        assert.equal(await summary.textContent(), text);
      },
      async assertReceiptCleared() {
        assert.ok(binding.signal.aborted && clearing);
        await clearing;
        assert.equal(await summary.count(), 0);
      }
    };
  } catch (error) { await close(); throw error; }
}
/* END: Test-only Edge adapter */
