const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
const {EventEmitter,once}=require("node:events"),crypto=require("node:crypto"),{test}=require("node:test");
const {spawn}=require("node:child_process");
const build=require.main===module?process.env.PINHIVE_CONNECT_TEST_BUILD:path.dirname(path.dirname(process.execPath));
const code=fs.readFileSync(path.join(build,"observer.cjs"),"utf8");
const peer="QmZWmkZfpK4XGRwF6NsnMx8CCE1QEndheLK1Aps36d4Yaz",cid="QmRTV3h1jLcACW4FRfdisokkQAk4E4qDhUzGpgdrd4JAFy";
const sha=s=>crypto.createHash("sha256").update(s).digest("hex");
const frame="b".repeat(64)+"|"+sha(peer)+"|1\r\n";
const scopedFrame=frame.replace("|1\r","|1|R\r"),syntheticReadKey="c".repeat(64);
let n=0;
const pass=name=>console.log("PASS",++n,name);
/* Run the exact bundled observer in an isolated context with no real HTTP implementation. */
async function fixture(fault="",input=frame){
  const calls=[],out=[],stdin=new EventEmitter(),stdout=new EventEmitter();
  const allowed=["/api/v0/version","/api/v0/id?offline=true&timeout=2s","/api/v0/stats/bw?poll=false&timeout=2s","/api/v0/pin/ls?type=recursive&offline=true&stream=false&timeout=2s"];
  if(input.includes("|D|")||input.includes("|S|"))
    allowed.push("/api/v0/pin/ls?type=direct&offline=true&stream=false&timeout=2s","/api/v0/repo/stat?size-only=true&timeout=2s");
  let now=0,finished,exitCode=null,proofs=0,sent=0,current,headers=0;
  let unsafeOutput=false;
  const scoped=input.includes("|R");
  const done=new Promise(resolve=>finished=resolve);
  stdin.pause=stdin.destroy=()=>{};
  stdout.write=text=>{
    // Inspect the full frame before removing its channel. A throw inside the
    // mock could be caught by the worker, so check this latch after exit.
    if(text.includes(syntheticReadKey)||!text.startsWith("b".repeat(64)+"|")||
        !/^[^\r\n]+\n$/.test(text)){unsafeOutput=true;finished();return true;}
    const fields=text.trim().split("|");
    if(fields[1]!=="socket")return out.push(text.trim().slice(65));
    if(fields.length!==5){unsafeOutput=true;finished();return true;}
    const sequence=++proofs;
    assert.equal(fields[0],"b".repeat(64));
    assert.equal(fields[2],String(sequence));
    if(scoped&&require.main===module){
      assert.equal(fields[3],"owner");
      const index=["version","identity","traffic","roots","direct","repository"].indexOf(fields[4]);
      assert.ok(index>=0&&index<allowed.length);
      calls.push({path:allowed[index],native:true});
      if(fault==="lostHost")return stdin.emit("end");
      const json=JSON.stringify([{Version:"0.43.1"},{ID:peer},
        {TotalIn:now?910:10,TotalOut:now?32:0,RateIn:0,RateOut:0},
        {Keys:{[cid]:{Type:"recursive"}}},{Keys:{[peer]:{Type:"direct"}}},{RepoSize:300,StorageMax:400}][index]);
      const data=Buffer.from("250 "+(json.length+150)+"\n"+json).toString("base64");
      const ack=[fault==="wrongChannel"?"d".repeat(64):fields[0],"verified",
        fault==="wrongSequence"?0:sequence,fault==="wrongClient"?"49001":"owner",
        fault==="denied"||fault==="revoked"&&index===5?"denied":fault==="missingKey"?"":fault==="badKey"?"!":data];
      if(fault==="extraField")ack.push("extra");
      const response=ack.join("|")+"\r\n";
      stdin.emit("data",Buffer.from(response.slice(0,21)));
      if(fault==="partialProof")return stdin.emit("end");
      if(!["wrongChannel","wrongClient","wrongSequence","missingKey","badKey","extraField"].includes(fault))sent++;
      return stdin.emit("data",Buffer.from(response.slice(21)));
    }
    assert.equal(fields[3],String(49000+sequence));
    assert.equal(fields[4],["version","identity","traffic","roots","direct","repository"][allowed.indexOf(calls.at(-1).path)]);
    assert.equal(sent,sequence-1);
    if(fault==="lostHost")return stdin.emit("end");
    if(fault==="earlyBytes")current.bytesRead=1;
    if(fault==="closedSocket")current.destroyed=true;
    const reply=[fault==="wrongChannel"?"d".repeat(64):fields[0],"verified",fault==="wrongSequence"?0:sequence,fault==="wrongClient"?1:fields[3]];
    if(scoped&&fault!=="missingKey"||fault==="unexpectedKey")
      reply.push(fault==="badKey"?"x".repeat(64):syntheticReadKey);
    if(fault==="extraField")reply.push("extra");
    const ack=reply.join("|")+"\r\n";
    stdin.emit("data",Buffer.from(ack.slice(0,21)));
    if(fault==="partialProof")return stdin.emit("end");
    stdin.emit("data",Buffer.from(ack.slice(21)));
  };
  stdout.end=fn=>fn();
  function request(options,receive){
    if(scoped&&require.main===module){unsafeOutput=true;finished();throw Error("Worker opened scoped socket");}
    calls.push(options);
    const index=allowed.indexOf(options.path),r=new EventEmitter(),res=new EventEmitter();
    const reply=[{Version:fault==="version"?"1.0.0":fault==="legacy"?"0.36.0":"0.43.1"},
      {ID:fault==="identity"||fault==="late"&&now?cid:peer},
      {TotalIn:now?(fault==="reset"?1:910):10,TotalOut:now?32:0,RateIn:0,RateOut:0},
      {Keys:{[cid]:{Type:fault==="direct"?"direct":"recursive"}}},
      {Keys:{[peer]:{Type:"direct"}}},{RepoSize:300,StorageMax:400}][index];
    let bytes=Buffer.from(JSON.stringify(reply));
    if(fault==="duplicate")bytes=Buffer.from('{"Version":"0.36.0","Version":"0.36.0"}');
    if(fault==="large")bytes=Buffer.alloc(32769);
    if(fault==="roots"&&index===3)bytes=Buffer.alloc(262145);
    Object.assign(res,{destroy(){},complete:fault!=="truncated",statusCode:fault==="redirect"?302:fault==="denied"?403:
      fault==="revoked"&&index===5?401:200,
      headers:{"content-type":"application/json",...(fault==="encoding"?{"content-encoding":"gzip"}:{})},
      trailers:fault==="trailer"?{"x-stream-error":"test"}:{},
      headersDistinct:{"content-type":["application/json"]},
      socket:{remoteAddress:"127.0.0.1",remotePort:fault==="wrongPort"?80:5001,bytesRead:bytes.length+150,bytesWritten:152}});
    r.destroy=error=>r.emit("error",error);
    r.method=options.method;r.path=options.path;
    r.getHeaders=()=>({host:"127.0.0.1:5001",accept:options.headers.Accept,
      "content-length":options.headers["Content-Length"],"accept-encoding":options.headers["Accept-Encoding"],
      connection:options.headers.Connection});
    r.setHeader=(name,value)=>{
      headers++;
      assert.ok(scoped&&proofs===headers&&sent===headers-1&&current===r.socket);
      assert.ok(name==="Authorization"&&value==="Bearer "+syntheticReadKey);
    };
    if(require.main===module){
      const socket=r.socket=current=Object.assign(new EventEmitter(),{
        localAddress:"127.0.0.1",remoteAddress:"127.0.0.1",remotePort:5001,localPort:49000+calls.length,
        readyState:"open",bytesWritten:0,bytesRead:0
      });
      queueMicrotask(()=>{r.emit("socket",socket);socket.emit("connect");});
    }
    r.end=()=>{
      sent++;
      if(fault==="timeout")return r.emit("error",{name:"AbortError"});
      if(fault==="offline")return r.emit("error",{code:"ECONNREFUSED"});
      receive(res);res.emit("data",bytes);res.emit("end");
    };
    return r;
  }
  const modules={"node:crypto":crypto,"node:http":{request},"node:timers/promises":{setTimeout:async ms=>{if(fault==="interrupt"){stdin.emit("end");return new Promise(()=>{});}now+=ms+(fault==="gap"?6000:0);}}};
  const context={require:key=>{assert.ok(Object.hasOwn(modules,key));return modules[key];},process:{stdin,stdout,argv:["node","observer"],exit:status=>{exitCode=status;finished();}},
    Buffer,TextDecoder,TextEncoder,Uint8Array,DataView,ArrayBuffer,URL,AbortSignal,Date:class extends Date{static now(){return now;}},performance:{now:()=>now},
    setTimeout:()=>0,clearTimeout:()=>{}};
  context.global=context;
  vm.runInNewContext(code,context);
  stdin.emit("data",Buffer.from(input));
  await done;
  assert.ok(!unsafeOutput,"Unexpected observer output");
  for(const o of calls){
    if(o.native){assert.ok(scoped&&allowed.includes(o.path));continue;}
    assert.ok(!Object.keys(o.headers).some(h=>h.toLowerCase()==="authorization"));
    assert.equal(o.host,"127.0.0.1");assert.equal(o.port,5001);assert.equal(o.method,"POST");
    assert.equal(o.agent,false);assert.equal(o.headers["Content-Length"],"0");assert.ok(allowed.includes(o.path));
  }
  // Only the scoped identity proof can return the matched public ID to the native owner.
  const identityProof=scoped&&input.includes("|I|")&&out[0]?.startsWith("identity|");
  const sanitized=identityProof?out.map(line=>line.split("|").slice(0,-1).join("|")):out;
  if(identityProof){
    assert.equal(out.length,1);assert.equal(out[0].split("|").length,7);
    assert.equal(out[0].split("|").at(-1),peer);
  }
  assert.ok(!JSON.stringify(sanitized).includes(peer)&&!JSON.stringify(out).includes(cid)&&!JSON.stringify(out).includes(sha(peer)));
  assert.ok(!JSON.stringify(out).includes(syntheticReadKey));
  assert.equal(headers,scoped&&require.main!==module?sent:0);
  return {out,order:calls.map(o=>allowed.indexOf(o.path)),exitCode,proofs,sent};
}
if(require.main!==module){
  // The interactive qualification driver may load only the retained 39B worker.
  assert.equal(sha(Buffer.from(code)),"ce45e5bb5175cfb1e03e8b8f8a4848e8b417f92071354a2e6925a74ac4c60a4b");
  module.exports=fixture;
}else{
test("scoped observer accepts only fixed owner responses and never opens a socket", {timeout:5000}, async()=>{
  const full=await fixture("",scopedFrame);
  assert.equal(full.sent,6);assert.equal(full.exitCode,0);
  assert.match(full.out.at(-1),/^result\|/);
  const denied=await fixture("denied",scopedFrame);
  assert.equal(denied.sent,1);assert.deepEqual(denied.out,["error|access"]);
  for(const fault of ["wrongClient","wrongChannel","wrongSequence","missingKey","unexpectedKey","badKey","extraField","partialProof","lostHost","earlyBytes","closedSocket"]){
    const attempt=await fixture(fault,["unexpectedKey","earlyBytes","closedSocket"].includes(fault)?frame:scopedFrame);
    assert.equal(attempt.proofs,1);assert.equal(attempt.sent,0);
    assert.deepEqual(attempt.order,[0]);
    const socketFailure=fault==="earlyBytes"||fault==="closedSocket";
    assert.equal(attempt.exitCode,socketFailure?0:2);
    assert.deepEqual(attempt.out,socketFailure?["error|version"]:[]);
  }
  assert.equal((await fixture("interrupt",scopedFrame)).sent,4);
});
test("packaged requests require a fresh connected-owner proof before every send",async()=>{
  const full=await fixture();
  assert.equal(full.proofs,6);assert.equal(full.sent,6);
  for(const fault of ["lostHost","earlyBytes","closedSocket","wrongSequence"]){
    const attempt=await fixture(fault);
    assert.equal(attempt.proofs,1);
    assert.equal(attempt.sent,0);
    const socketFailure=fault==="earlyBytes"||fault==="closedSocket";
    assert.equal(attempt.exitCode,socketFailure?0:2);
    assert.deepEqual(attempt.out,socketFailure?["error|version"]:[]);
  }
  assert.deepEqual((await fixture("trailer")).out,["error|version"]);
  assert.deepEqual((await fixture("denied")).out,["error|access"]);
});
test("bundled observer preserves RPC and consent boundaries", {timeout:5000}, async()=>{
  const identityFrame=frame.replace("|1\r\n","|I\r\n");
  const id=await fixture("",identityFrame);
  assert.deepEqual(id.order,[0,1]);assert.match(id.out[0],/^identity\|0.43.1\|2\|/);assert.equal(id.out.length,1);
  pass("setup only checks version and offline identity");
  const legacy=await fixture("legacy",identityFrame);
  assert.deepEqual(legacy.order,[0]);assert.equal(legacy.out[0],"error|version|0.36.0");
  pass("the legacy profile stops before node identity access");
  for(const [fault,reason] of [["version","version|1.0.0"],["identity","mismatch"],["timeout","timeout"],
    ["offline","offline"],["redirect","version"],["large","version"],["encoding","version"],["duplicate","version"]]){
    const attempt=await fixture(fault,identityFrame);
    assert.deepEqual(attempt.order,fault==="identity"?[0,1]:[0]);
    assert.equal(attempt.sent,attempt.order.length);
    assert.deepEqual(attempt.out,["error|"+reason]);pass("setup fails closed on "+fault);
  }
  const full=await fixture();
  assert.deepEqual(full.order,[0,1,2,3,2,1]);assert.equal(full.exitCode,0);
  assert.equal(full.out[0],"sampling");assert.match(full.out[1],/^result\|0.43.1\|1\|60000\|900\|32\|6\|/);
  pass("exact bundle, private CRLF frame, routes and aggregate-only output");
  const light=await fixture("",frame.replace("|1\r\n","|0\n"));
  assert.deepEqual(light.order,[0,1,2,2,1]);assert.match(light.out[1],/^result\|0.43.1\|-\|/);
  pass("inventory skipped without opt-in");
  const bad=await fixture("",frame+"extra");assert.equal(bad.exitCode,2);assert.equal(bad.order.length,0);pass("malformed control frame rejected");
  for(const [fault,expected,limit] of [
    ["version","version|1.0.0",1],["identity","mismatch",2],["late","mismatch",6],["direct","roots",4],["roots","roots",4],
    ["reset","interval",6],["gap","interval",4],["duplicate","version",1],["large","version",1],
    ["truncated","version",1],["wrongPort","version",1],["redirect","version",1],["encoding","version",1],
    ["timeout","timeout",1],["offline","offline",1]]){
    const result=await fixture(fault);
    assert.equal(result.out.at(-1),"error|"+expected);assert.equal(result.order.length,limit);pass(fault+" stops without retry");
  }
  const interrupted=await fixture("interrupt");
  assert.equal(interrupted.exitCode,2);assert.deepEqual(interrupted.out,["sampling"]);
  assert.deepEqual(interrupted.order,[0,1,2,3]);pass("controller loss during interval produces no result or further RPC");
});
test("session reads keep identity setup and each website disclosure separate",async()=>{
  const setup=await fixture("",scopedFrame.replace("|1|","|I|"));
  assert.deepEqual(setup.order,[0,1]);assert.match(setup.out[0],/^identity\|/);
  for(const mode of ["S","D"]){
    const input=scopedFrame.replace("|1|","|"+mode+"|");
    const details=await fixture("",input);
    assert.deepEqual(details.order,[0,1,3,4,5,1]);
    assert.match(details.out[0],/^details\|/);
    const value=JSON.parse(Buffer.from(details.out[0].split("|")[2],"base64url"));
    assert.deepEqual(Object.keys(value),["recursive","direct","repository"]);
    assert.ok(!JSON.stringify(value).includes(syntheticReadKey));
    for(const pin of [value.direct,value.recursive]){
      assert.equal(pin.count,1);
      if(mode==="D")assert.equal(pin.cids.length,1);
      else assert.equal(pin.cids,null);
    }
    const revoked=await fixture("revoked",input);
    assert.deepEqual(revoked.out,["error|access"]);assert.equal(revoked.sent,5);
  }
});

test("the real packaged worker exits on parent EOF before consent", {timeout:5000}, async()=>{
  const source=fs.readFileSync(path.join(__dirname,"../native/Bundles.cs"),"utf8");
  const bootstrap=source.split("const string Bootstrap =")[1].split("const string Flags")[0];
  const script=[...bootstrap.matchAll(/"([^"]*)"/g)].map(match=>match[1]).join("");
  const flags=source.match(/const string Flags = "([^"]+)"/)[1].split(" ");
  const child=spawn(path.join(build,"runtime","node.exe"),
    [...flags,"--eval",script,"observer.cjs",sha(code).toUpperCase()],
    {cwd:build,windowsHide:true,env:{SystemRoot:process.env.SystemRoot},stdio:["pipe","pipe","pipe"]});
  try {
    const result=once(child,"close");
    const output=[];
    child.stdout.on("data",chunk=>output.push(chunk));
    child.stdin.end();
    const [status]=await result;
    assert.equal(status,2);
    assert.equal(output.length,0);
  } finally {
    if(child.exitCode===null&&child.signalCode===null)child.kill();
  }
});
}
