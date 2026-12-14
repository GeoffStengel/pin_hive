import { MOOP_CONFIG } from "../js/config.js";
import { parseUniqueJson } from "../js/json-input.js";
const rpcByteLimit = 4096, deadlineMs = 6000;
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/* START: Independent, bounded eligibility verification */
export function createMoopCheck(input, fetcher = globalThis.fetch) {
  let endpoint;
  try { endpoint = new URL(input); } catch { throw new Error("Set PINHIVE_ETHEREUM_RPC to a trusted Ethereum mainnet RPC URL."); }
  if ((endpoint.protocol !== "https:" && !(endpoint.protocol === "http:" && endpoint.hostname === "127.0.0.1")) ||
      endpoint.username || endpoint.password || endpoint.hash) {
    throw new Error("Use an HTTPS Ethereum RPC URL or an HTTP RPC on 127.0.0.1.");
  }
  async function rpc(method, params = []) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), deadlineMs);
    try {
      const response = await fetcher(endpoint, {
        method: "POST", headers: { "content-type": "application/json" }, redirect: "error",
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: controller.signal
      });
      const declared = response.headers.get("content-length");
      if (response.status !== 200 || !response.body || (declared !== null &&
          (!/^(?:0|[1-9]\d{0,3})$/.test(declared) || Number(declared) > rpcByteLimit))) {
        void response.body?.cancel().catch(() => {});
        throw new Error("The Ethereum RPC did not return a valid response.");
      }
      const chunks = [];
      let size = 0;
      for await (const chunk of response.body) {
        size += chunk.byteLength;
        if (size > rpcByteLimit) throw new Error("The Ethereum RPC response is too large.");
        chunks.push(chunk);
      }
      if (declared !== null && !response.headers.has("content-encoding") && size !== Number(declared))
        throw Error("Incomplete Ethereum RPC response.");
      const result = parseUniqueJson(decoder.decode(Buffer.concat(chunks, size)));
      if (result?.jsonrpc !== "2.0" || result.id !== 1 || typeof result.result !== "string" || Object.hasOwn(result, "error")) {
        throw new Error("The Ethereum RPC did not return a result.");
      }
      return result.result;
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  }

  return async (wallet) => {
    if (typeof wallet !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(wallet)) throw Error("Invalid requester.");
    if (await rpc("eth_chainId") !== "0x1") throw new Error("The configured RPC is not on Ethereum mainnet.");
    const precision = await rpc("eth_call", [{ to: MOOP_CONFIG.tokenAddress, data: "0x313ce567" }, "latest"]);
    if (!/^0x[0-9a-fA-F]{64}$/.test(precision) || BigInt(precision) !== BigInt(MOOP_CONFIG.decimals))
      throw Error("Unexpected MOOP token precision.");
    const data = `0x70a08231${wallet.slice(2).toLowerCase().padStart(64, "0")}`;
    const result = await rpc("eth_call", [{ to: MOOP_CONFIG.tokenAddress, data }, "latest"]);
    if (!/^0x[0-9a-fA-F]{64}$/.test(result)) throw new Error("Invalid MOOP balance.");
    if (await rpc("eth_chainId") !== "0x1") throw Error("The configured RPC left Ethereum mainnet.");
    return BigInt(result) >= MOOP_CONFIG.minimumTokens * 10n ** BigInt(MOOP_CONFIG.decimals);
  };
}
/* END: Independent, bounded eligibility verification */
