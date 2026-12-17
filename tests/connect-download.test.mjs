import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {captureRelease} from "../tools/download-connect.mjs";

const hash = text => createHash("sha256").update(text).digest("hex");
const recordSha256 = hash("ephemeral test record");
const version = "1.2.3.4";
const plan = {version, recordSha256, metadataSha256:hash("proof"), bytes:4,sha256:hash("test"),
  github:"https://github.com/GeoffStengel/pin_hive/releases/download/connect-v1.2.3.4/PinHive-Connect-1.2.3.4-win-x64.msix",
  metadata:"https://pinhive.xyz/downloads/connect-v1.2.3.4/"+recordSha256+".json", expires:Date.now()+60000};
const cdn="https://release-assets.githubusercontent.com/github-production-release-asset/123/456?sig=fixture";
test("simulated GitHub release fetch follows one exact asset redirect with no credentials",async()=>{
  const calls=[];
  const copies=await captureRelease(plan,async(url,options)=>{
    calls.push(url);
    assert.equal(options.redirect,"manual");
    assert.equal(options.credentials,"omit");
    assert.equal(options.referrerPolicy,"no-referrer");
    if(url===plan.github) return Response.redirect(cdn,302);
    return new Response(url===plan.metadata?"proof":"test");
  });
  assert.deepEqual(calls,[plan.metadata,plan.github,cdn]);
  assert.deepEqual(copies.map(c=>c.location),[plan.metadata,plan.github]);
  assert.deepEqual(copies.map(c=>c.bytes.toString()),["proof","test"]);
});
test("untrusted and expired inputs never start a request",async()=>{
  let calls=0;
  for(const change of [{metadata:plan.github},{github:plan.github+"?latest"},{bytes:134217729},{expires:0}]){
    await assert.rejects(captureRelease({...plan,...change},async()=>{calls++}));
  }
  assert.equal(calls,0);
});
test("simulated proof failures stop before an installer request",async()=>{
  for(const res of [Response.redirect(cdn),new Response("wrong"),new Response("x".repeat(6145)),new Response("proof",{status:206})]){
    let calls=0;
    await assert.rejects(captureRelease(plan,async()=>{calls++;return res}));
    assert.equal(calls,1);
  }
});
test("simulated installer rejects other hosts, multiple hops, partial and changed bytes",async()=>{
  for(const res of [Response.redirect(cdn.replace("https:","http:")),Response.redirect(cdn.replace(".com/",".com.invalid/")),
    Response.redirect(cdn.replace("https://","https://user@")),Response.redirect(cdn),new Response("test",{status:206}),
    new Response("test",{headers:{"content-range":"bytes 0-3/6"}}),new Response("test",{headers:{"content-length":"40"}}),
    new Response("tEst"),new Response("tes"),new Response("tests")]){
    let calls=0;
    await assert.rejects(captureRelease(plan,async(url)=>{calls++;return url===plan.metadata?new Response("proof"):res}));
    assert.ok(calls<=3);
  }
});
