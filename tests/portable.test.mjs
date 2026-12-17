import {test} from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign} from "node:crypto";
import {readFile} from "node:fs/promises";
import {portableRecord,authenticatePortable,portablePanel,verifyPortableCopy} from "../tools/portable-release.mjs";
import {hash} from "../tools/portable-zip.mjs";
import {captureRelease} from "../tools/download-connect.mjs";
import {releaseRoot,releasePublicKey,requireReleaseLauncher} from "../connect/packaging/release-record.mjs";

// Synthetic inputs, no signing files or Internet access.
const bytes=Buffer.from("synthetic portable package");
const now=Date.now();
const policy={version:"1.2.3.4",sequence:12,issued:now-2000,expires:now+300000,
  inventorySha256:hash("fixture inventory"),archiveSha256:hash(bytes),
  floor:{version:"1.2.3.3",sequence:11},withdrawn:[]};
const record=portableRecord(policy,bytes,now);
const data=JSON.parse(record);
const {publicKey,privateKey}=generateKeyPairSync("ed25519");
const spki=publicKey.export({type:"spki",format:"der"});
const signature=sign(null,record,privateKey);
const recordSha256=hash(record);
const proof=Buffer.from(JSON.stringify({recordSha256,spki:spki.toString("base64"),
  signature:signature.toString("base64"),record:record.toString("base64")})+"\n");
const pins={version:data.version,sequence:data.sequence,format:data.format,identity:data.identity,publisher:data.publisher,
  inventorySha256:data.inventorySha256,archiveSha256:data.sha256,root:hash(spki),recordSha256,metadataSha256:hash(proof)};
const metadata="https://pinhive.xyz/downloads/connect-v1.2.3.4/"+recordSha256+".json";

test("portable policy binds exact archive bytes, version floor, withdrawal and expiry",()=>{
  assert.equal(data.format,"portable-zip-v1");
  assert.equal(data.url,"https://github.com/GeoffStengel/pin_hive/releases/download/connect-v1.2.3.4/PinHive-Connect-1.2.3.4-portable-win-x64.zip");
  for(const change of [{version:"1.2.3.3"},{version:"1.2.3.65536"},{sequence:11},{issued:now+1},
    {withdrawn:[hash(bytes)]},{inventorySha256:"x"},{expires:now},{expires:now+604800000}]){
    assert.throws(()=>portableRecord({...policy,...change},bytes,now));
  }
  assert.throws(()=>portableRecord(policy,Buffer.from("modified"),now));
});
test("the permanent verifier rejects temporary signatures and development launchers",()=>{
  assert.equal(hash(releasePublicKey().export({type:"spki",format:"der"})),releaseRoot);
  assert.throws(()=>authenticatePortable(record,signature,policy,bytes,now));
  assert.throws(()=>verifyPortableCopy(policy,bytes,proof,now));
  assert.throws(()=>verifyPortableCopy(policy,bytes,Buffer.from('{"signature":"a","signature":"b"}'),now));
  for(const id of ["29e7283778e10b6c03d8af3cb104fb732ec5cf45c48b7efab9e4ece5c1dda255",
    "8eae6aff678035db625762c517b8a97dd6a0244da779b49f0420abd37787c168"])assert.throws(()=>requireReleaseLauncher(id));
});
test("simulated GitHub transport rejects format swaps and damaged ZIPs",async()=>{
  const plan={...data,...pins,github:data.url,metadata};
  const receive=async url=>new Response(url===metadata?proof:bytes);
  const result=await captureRelease(plan,receive);
  assert.ok(result[1].bytes.equals(bytes));
  await assert.rejects(captureRelease({...plan,format:"msix"},receive));
  await assert.rejects(captureRelease(plan,async url=>new Response(url===metadata?proof:Buffer.alloc(bytes.length))));
});
async function proposal(config){
  const read=async path=>(await readFile(new URL("../"+path,import.meta.url),"utf8")).replaceAll("\r\n","\n");
  return portablePanel(await read("index.html"),await read("tools/pages-start.js"),config);
}
test("the proposed Downloads UI starts disabled and preserves the independent Desktop link",async()=>{
  const {html,entry}=await proposal(pins);
  assert.match(html,/github.com\/ipfs\/ipfs-desktop\/releases/);
  assert.match(html,/id="download-connect" aria-describedby="connect-availability" aria-disabled="true"/);
  assert.ok(!html.includes(data.url));
  assert.throws(()=>portablePanel(html,entry,pins));
});
if(process.env.PINHIVE_STATIC_REVIEW==="1")test("offline Edge, ephemeral key and intercepted portable proof only",async t=>{
  const {chromium}=await import("playwright-core");
  const browser=await chromium.launch({channel:"msedge",chromiumSandbox:true,args:["--host-resolver-rules=MAP * ~NOTFOUND"]});
  t.after(()=>browser.close());
  const context=await browser.newContext({serviceWorkers:"block",offline:true,acceptDownloads:false});
  const page=await context.newPage();
  const css=await readFile(new URL("../css/style.css",import.meta.url));
  let panel,binding,reply;
  await context.route("**/*",route=>{
    const url=route.request().url();
    if(url===metadata)return route.fulfill({contentType:"application/json",body:reply});
    if(url==="https://pinhive.xyz/binding.js")return route.fulfill({contentType:"text/javascript",body:binding});
    if(url==="https://pinhive.xyz/style.css")return route.fulfill({contentType:"text/css",body:css});
    if(url==="https://pinhive.xyz/")return route.fulfill({contentType:"text/html",
      body:'<!doctype html><link rel="stylesheet" href="/style.css"><main class="request-import">'+panel+'</main><script type="module" src="/binding.js"></script>'});
    return route.abort();
  });
  const setup=async (change={},response=proof)=>{
    const {html,entry}=await proposal({...pins,...change});
    panel=html.match(/<section class="download-entry" aria-labelledby="connect-download-name">[\s\S]*?<\/section>/)[0];
    binding=entry.match(/^  void bindInstallerCheck\(.+\);$/m)[0]+"\n"+entry.slice(entry.lastIndexOf("async function bindInstallerCheck"));
    reply=response;
    await page.goto("https://pinhive.xyz/");
  };
  const link=page.locator("#download-connect"),input=page.locator("#installer-file");
  const wait=prefix=>page.waitForFunction(s=>document.querySelector("#installer-check").textContent.startsWith(s),prefix,{timeout:4000});
  await setup();
  await wait("No file checked");
  assert.equal(await link.getAttribute("href"),data.url);
  await page.locator("summary").click();
  for(const width of [320,375,900]){
    await page.setViewportSize({width,height:820});
    assert.ok(await page.locator(".download-entry").evaluate(panel=>panel.scrollWidth<=panel.clientWidth+1));
  }
  const choose=(buffer,name=data.url.split("/").at(-1))=>input.setInputFiles({name,buffer,mimeType:"application/zip"});
  await choose(bytes);
  await wait("PinHive signature and ZIP match");
  await choose(Buffer.alloc(bytes.length));
  await wait("ZIP verification failed");
  await choose(bytes,"wrong.zip");
  await wait("ZIP verification failed");
  const badProof=Buffer.from(JSON.stringify({...JSON.parse(proof),signature:Buffer.alloc(64).toString("base64")}));
  for(const change of [{root:releaseRoot},{format:"msix"},{archiveSha256:hash("other")},{inventorySha256:hash("other")},
    {metadataSha256:hash(badProof)}]){
    await setup(change,change.metadataSha256?badProof:proof);
    await page.waitForLoadState("networkidle");
    assert.equal(await link.getAttribute("href"),null);
    assert.ok(await input.isDisabled());
  }
});
