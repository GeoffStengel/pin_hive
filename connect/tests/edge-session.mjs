import { chromium } from "playwright-core";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { integratedOrigin } from "../website/bridge.mjs";
import { openLocalSite } from "../website/site.mjs";
import { testPage } from "./session.mjs";

/* START: Ephemeral browser client. No production route, persistent profile or remote assets. */
export async function edgeSession(nodeHash, observe, lab) {
  const source = await readFile(new URL("../../index.html", import.meta.url), "utf8");
  const html = `<!doctype html><html lang="en"><title>PinHive offline qualification</title>
    <style>body{background:#101915;color:#eff8ef;font:18px/1.5 "Segoe UI";max-width:32em;margin:3em auto;padding:1em}
    output{font:bold 2em monospace;color:#caf859}strong{color:#caf859}</style>
    <main><h1>PinHive Connect · Offline test</h1><p id="notice">Preparing the local test…</p>
    <output aria-label="Verification code"></output><section hidden></section></main></html>`;
  const site = await openLocalSite(new Map([["/", ["text/html; charset=utf-8", html]]]),
    Number(new URL(integratedOrigin).port), true);
  let browser, bridgeOrigin;
  async function close() {
    try { await browser?.close(); } finally { site.close(); }
  }
  try {
    browser = await chromium.launch({ channel: "msedge", headless: !lab });
    const document = await browser.newPage({ serviceWorkers: "block" });
    await document.route("**/*", route => {
      const url = new URL(route.request().url());
      return url.origin === site.origin || url.origin === bridgeOrigin ? route.continue() : route.abort();
    });
    await document.goto(site.origin);
    const client = await document.evaluateHandle(async ({ source, interactive }) => {
      const site = new DOMParser().parseFromString(source, "text/html");
      const panel = document.querySelector("section");
      const notice = document.querySelector("#notice");
      const code = document.querySelector("output");
      // Reuse only the inert contribution elements from Explore and My Hive.
      for (const selector of ["#explore-contribution-count", ".pin-library-summary", "#pin-contribution-summary"]) {
        const node = site.querySelector(selector);
        if (!node || [node, ...node.querySelectorAll("*")].some(el =>
          !["SPAN","P","STRONG"].includes(el.tagName) || [...el.attributes].some(a =>
            !["id","class","role"].includes(a.name)))) throw Error("Unexpected contribution markup");
        panel.append(node);
      }
      function clear() {
        panel.hidden = true;
        panel.replaceChildren();
        code.textContent = "";
        notice.textContent = "Disconnected. Test history cleared.";
      }
      addEventListener("pagehide", clear, { once: true });
      const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
      const keys = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
      if (keys.privateKey.extractable) throw Error("Unexpected key");
      let held;
      return {
        async compare(message) {
          const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(message));
          notice.textContent = "Compare " + location.origin + " and this code in Connect. Approve only if both match. The separate pin decision covers one 64-byte test block.";
          return code.textContent = hex(bytes).slice(0, 8).toUpperCase();
        },
        authorized() {
          code.textContent = "";
          notice.textContent = "Read-only status approved. Review the separate pin prompt in Connect.";
        },
        receipt({ count, bytes, verified, coverage, unpinned, pending, legacy }) {
          const field = id => panel.querySelector("#" + id);
          field("pin-history-count").textContent = count;
          field("pin-history-count-label").textContent = count === 1 ? "recorded contribution" : "recorded contributions";
          field("pin-history-size").textContent = bytes + " B";
          field("pin-history-size-label").textContent = "historical encoded size";
          field("explore-contribution-count").textContent = count + " recorded for this test node";
          const summary = [verified === null ? "Current verification unavailable" : verified + " B verified now"];
          if (unpinned) summary.push("Checked item is no longer pinned");
          if (coverage === "partial") summary.push("Partial check");
          if (pending) summary.push(pending + " unresolved · no credit");
          if (legacy) summary.push(legacy + " without dated receipts · excluded");
          field("pin-contribution-summary").textContent = summary.join(" · ");
          notice.textContent = "Offline contribution history";
          panel.hidden = false;
          return panel.textContent;
        },
        clear, cleared: () => panel.hidden && !panel.textContent && !code.textContent,
        page: hex(await crypto.subtle.exportKey("raw", keys.publicKey)),
        sign: async message => hex(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" },
          keys.privateKey, new TextEncoder().encode(message))),
        async post({ api, path, serialized }) {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), interactive && path === "/review" ? 50000 : 5000);
          try {
            const response = await fetch(api + path, { method: "POST", redirect: "error", credentials: "omit",
              signal: controller.signal, headers: { "Content-Type": "application/json" }, body: serialized });
            const stream = response.body.getReader();
            const decoder = new TextDecoder("utf-8", { fatal: true });
            let payload = "", size = 0;
            for (;;) {
              const { value, done } = await stream.read();
              if (done) break;
              if ((size += value.length) > 4096) throw Error("Excess response");
              payload += decoder.decode(value, { stream: true });
              if (path === "/review" && payload.endsWith("\n")) { held = stream; break; }
            }
            return { status: response.status, payload: payload + decoder.decode(), proof: response.headers.get("X-PinHive-Proof") };
          } catch (error) { controller.abort(); throw error; }
          finally { clearTimeout(timer); }
        },
        cancel: () => held?.cancel()
      };
    }, { source, interactive: Boolean(lab) });
    const review = lab && (async (shown, message) => {
      assert.equal(await client.evaluate((c, value) => c.compare(value), message), shown.code);
      const answer = await lab.review(shown);
      lab.signal.throwIfAborted();
      return answer;
    });
    const session = await testPage(nodeHash, observe, {
      page: await client.evaluate(c => c.page),
      sign: text => client.evaluate((c, data) => c.sign(data), text),
      post(api, path, serialized) {
        bridgeOrigin ??= api;
        return client.evaluate((c, args) => c.post(args), { api, path, serialized });
      }
    }, review);
    if (lab) await client.evaluate(c => c.authorized());
    const clearReceipt = () => client.evaluate(c => c.clear());
    let clearing;
    session.binding.signal.addEventListener("abort", () => {
      clearing = clearReceipt();
      clearing.catch(() => close());
    }, { once: true });
    return { ...session, async assertReceiptCleared() {
      assert.ok(session.binding.signal.aborted && clearing);
      await clearing;
      assert.equal(await client.evaluate(c => c.cleared()), true);
    }, async displayReceipt({ contributions, currentContributions, presence }) {
      assert.ok(session.binding.current());
      const { verifiedEncodedBytes: verified, coverage } = currentContributions;
      const count = contributions.historical.length, bytes = contributions.encodedBytes;
      const { pending, legacy } = contributions;
      const unpinned = presence === "unpinned";
      assert.ok([count, bytes, verified ?? 0, pending, legacy].every(n => Number.isSafeInteger(n) && n >= 0));
      const text = await client.evaluate((c, totals) => c.receipt(totals),
        { count, bytes, verified, coverage, unpinned, pending, legacy });
      assert.equal(text.includes("no longer pinned"), unpinned);
      assert.equal(text.includes("unresolved · no credit"), pending > 0);
      assert.equal(text.includes("without dated receipts · excluded"), legacy > 0);
      assert.equal(text.includes("Partial check"), coverage === "partial");
      assert.ok(text.includes(count + " recorded") && text.includes(bytes + " B historical") &&
        text.includes(verified === null ? "verification unavailable" : verified + " B verified now"));
      if (!session.binding.current()) { await clearReceipt(); throw Error("Access expired"); }
    }, close: async () => {
      try { await client.evaluate(c => c.cancel()).catch(() => {}); await session.close(); }
      finally { await close(); }
    } };
  } catch (error) { await close(); throw error; }
}
/* END: Ephemeral browser client */
