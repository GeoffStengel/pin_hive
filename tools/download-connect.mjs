import { createHash } from "node:crypto";

// Only the two versioned URLs derived from the reviewed signed record.
// Never forward credentials or print the short-lived CDN query string.
function requireValid(ok) {
  if (!ok) throw Error("Unverified Connect distribution response");
}
export async function captureRelease({version,recordSha256,metadataSha256,metadata,github,bytes,sha256,expires,format="msix"},
  transport = fetch) {
  requireValid(["msix","portable-zip-v1"].includes(format) && /^\d{1,5}(?:\.\d{1,5}){3}$/.test(version) &&
    [recordSha256,metadataSha256,sha256].every(pin=>typeof pin === "string" && /^[a-f0-9]{64}$/.test(pin)) &&
    metadata === "https://pinhive.xyz/downloads/connect-v"+version+"/"+recordSha256+".json" &&
    github === "https://github.com/GeoffStengel/pin_hive/releases/download/connect-v"+version+
      "/PinHive-Connect-"+version+(format==="msix"?"-win-x64.msix":"-portable-win-x64.zip") &&
    Number.isSafeInteger(bytes) && bytes > 0 && bytes <= 128*1024*1024 &&
    Number.isSafeInteger(expires) && Date.now() < expires);
  const signal = AbortSignal.timeout(Math.min(120000,Math.max(1,expires-Date.now())));
  const options = { method:"GET", redirect:"manual", credentials:"omit", referrerPolicy:"no-referrer",
    cache:"no-store", signal, headers:{"Accept-Encoding":"identity"} };
  async function download(url, length, expected) {
    const asset = url === github;
    let response = await transport(url, options);
    try {
      if (asset && response.status === 302) {
        const target = new URL(response.headers.get("location"));
        requireValid(target.origin === "https://release-assets.githubusercontent.com" &&
          !target.username && !target.password && !target.hash &&
          target.pathname.startsWith("/github-production-release-asset/"));
        await response.body?.cancel();
        response = await transport(target.href,options);
      }
      const size = response.headers.get("content-length");
      requireValid(response.status === 200 && !response.redirected && response.body &&
        (!size || (asset ? size === String(length) : /^\d+$/.test(size) && Number(size)<=length)) &&
        ["identity",null].includes(response.headers.get("content-encoding")) &&
        !response.headers.has("content-range"));
      const output = Buffer.alloc(length);
      let received = 0;
      for await (const part of response.body) {
        requireValid(received+part.length<=length && Date.now()<expires);
        output.set(part,received);
        received += part.length;
      }
      const content=output.subarray(0,received);
      requireValid(received>0 && (!asset || received===length) && Date.now()<expires &&
        createHash("sha256").update(content).digest("hex") === expected);
      return {location:url,bytes:content};
    } finally {
      if (response.body && !response.body.locked) await response.body.cancel().catch(()=>{});
    }
  }
  return [await download(metadata,6144,metadataSha256),await download(github,bytes,sha256)];
}
