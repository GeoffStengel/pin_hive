import {request} from "node:http";
import {setTimeout as delay} from "node:timers/promises";
import {verifyNode,counters,inventory,pinInventory,snapshot,unpack,check} from "./status.mjs";
import {kuboCompatibility} from "../kubo-compatibility.mjs";

const allowed = version => kuboCompatibility(version)?.connectRead === true;
const failure = (error,stage) => error?.name==="AbortError"?"timeout":
  error?.code==="ECONNREFUSED"?"offline":error?.code==="KUBO_DENIED"?"access":stage;
const safeVersion = version => typeof version==="string" && /^[0-9]{1,3}(?:\.[0-9]{1,3}){2}(?:-[a-z0-9.-]{1,24})?$/i.test(version) ? version : "unknown";

/* START: Fixed Desktop reads. Only the native host can supply a scoped read key. */
export const observerPaths=Object.freeze({
  version:"/api/v0/version",
  identity:"/api/v0/id?offline=true&timeout=2s",
  traffic:"/api/v0/stats/bw?poll=false&timeout=2s",
  roots:"/api/v0/pin/ls?type=recursive&offline=true&stream=false&timeout=2s",
  direct:"/api/v0/pin/ls?type=direct&offline=true&stream=false&timeout=2s",
  repository:"/api/v0/repo/stat?size-only=true&timeout=2s"
});
const paths=observerPaths;
// Never accept a partial document, ambiguous framing or a late RPC error
// as evidence of an identity, inventory or traffic observation.
export function observerResponseAllowed(response, limit, received) {
  const { headers, headersDistinct, trailers } = response;
  const length = headers["content-length"], transfer = headers["transfer-encoding"];
  if (response.statusCode !== 200 || headersDistinct["content-type"]?.length !== 1 ||
      !/^application\/json(?:;\s*charset=utf-8)?$/i.test(headers["content-type"]) ||
      ["content-encoding", "content-range", "location", "www-authenticate", "x-stream-error"]
        .some(key => Object.hasOwn(headers, key))) return false;
  if (length !== undefined && (headersDistinct["content-length"]?.length !== 1 ||
      !/^[1-9][0-9]{0,5}$/.test(length) || Number(length) > limit)) return false;
  if (transfer !== undefined && (length !== undefined || headersDistinct["transfer-encoding"]?.length !== 1 ||
      !/^chunked$/i.test(transfer))) return false;
  if (received === undefined) return true;
  return response.complete === true && !response.aborted && received > 0 && received <= limit &&
    (length === undefined || Number(length) === received) && Object.keys(trailers).length === 0;
}

// Shared socket gate. Only the private owner can authorize a connected endpoint.
export function authorizeSocket(req, signal, authenticate, beforeSend, requireScoped = true) {
        // No headers, including the request path, are queued before the
        // host proves the server end of this exact connected socket.
        req.once("socket",socket=>socket.once("connect",async()=>{
          const port=socket.localPort;
          const pristine=()=>req.socket===socket&&!req.destroyed&&!req.headersSent&&!signal.aborted&&
            socket.readyState==="open"&&!socket.destroyed&&socket.localPort===port&&
            socket.localAddress==="127.0.0.1"&&socket.remoteAddress==="127.0.0.1"&&socket.remotePort===5001&&
            socket.bytesRead===0&&socket.bytesWritten===0;
          let secret;
          try{
            check(pristine()&&Number.isInteger(port)&&port>1024&&port<=65535&&port!==5001,"Socket");
            secret=await authenticate(port,signal);
            check(pristine()&&(!requireScoped||secret!==null),"Socket");
            if(secret!==null){
              check(Buffer.isBuffer(secret)&&secret.length===64&&
                secret.every(n=>(n>=48&&n<=57)||(n>=97&&n<=102)),"Invalid authorization");
              req.setHeader("Authorization","Bearer "+secret.toString("ascii"));
            }
            beforeSend();
            req.end();
          }catch{req.destroy(Error("Unverified connection"));}
          finally{secret?.fill(0);}
        }));
}

export function reader(authorize, open=request){
  const stats={calls:0,received:0,sent:0,active:0};
  let stopped=false,running=false;
  async function read(key,cancellation,{requireScoped=false}={}){
    cancellation?.throwIfAborted();
    const limit=key==="roots"||key==="direct"?262144:32768;
    check(typeof authorize==="function"&&!stopped&&!running&&Object.hasOwn(paths,key)&&stats.calls<6&&stats.active<20000&&
      stats.received+limit+16384<=1048576,"Budget");
    running=true;stats.calls++;
    const started=performance.now();
    try{
      const bytes=await new Promise((resolve,reject)=>{
        const timeout=AbortSignal.timeout(Math.min(3000,Math.floor(20000-stats.active)));
        const signal=cancellation?AbortSignal.any([timeout,cancellation]):timeout;
        let sent=false;
        const req=open({host:"127.0.0.1",port:5001,family:4,method:"POST",path:paths[key],agent:false,
          maxHeaderSize:8192,headers:{Accept:"application/json","Content-Length":"0","Accept-Encoding":"identity",Connection:"close"},
          signal},res=>{
          const socket=res.socket;
          const abort=()=>{reject(Error("Response"));res.destroy();};
          res.on("error",reject);
          if(sent&&(res.statusCode===401||res.statusCode===403)){
            reject(Object.assign(Error("Read access denied"),{code:"KUBO_DENIED"}));
            res.destroy();
            return;
          }
          if(!sent||socket.remoteAddress!=="127.0.0.1"||socket.remotePort!==5001||
            !observerResponseAllowed(res,limit))return abort();
          const chunks=[];let length=0;
          res.on("data",chunk=>{
            length+=chunk.length;
            if(length>limit||stats.received+socket.bytesRead>1048576)return abort();
            chunks.push(chunk);
          });
          res.on("end",()=>{
            if(signal.aborted||!observerResponseAllowed(res,limit,length)||
              stats.received+socket.bytesRead>1048576)return abort();
            stats.received+=socket.bytesRead;stats.sent+=socket.bytesWritten;
            resolve(Buffer.concat(chunks));
          });
        });
        req.on("error",reject);
        req.on("upgrade",(_,s)=>{s.destroy();reject(Error("Upgrade"));});
        req.on("information",()=>req.destroy(Error("Unexpected interim response")));
      authorizeSocket(req,signal,(port,active)=>authorize(key,stats.calls,port,active),
        ()=>{sent=true;},requireScoped);
      });
      cancellation?.throwIfAborted();
      const value=unpack(bytes);
      check(value!==null&&typeof value==="object"&&!Array.isArray(value),"Response");
      return value;
    }catch(error){stopped=true;throw error;}
    finally{stats.active+=performance.now()-started;running=false;}
  }
  return {read,stats};
}
/* END: Fixed Desktop read capability */

/* START: One consent, one sample pair and no automatic retries */
export async function measure(expected,includeRoots,emit,client=reader(),wait=delay){
  let stage="version";
  const get=name=>{stage=name;return client.read(name);};
  try{
    const {Version:version}=await get("version");
    if(!allowed(version))return emit("error","version",safeVersion(version));
    async function confirm(){
      const info=await get("identity");
      stage="mismatch";verifyNode(info,expected);
    }
    await confirm();
    const first=counters(await get("traffic"));
    emit("sampling");
    const roots=includeRoots?inventory(await get("roots")):null;
    stage="interval";
    const remaining=60000-(performance.now()-first.at);
    check(remaining>0,"Duration");
    await wait(Math.ceil(remaining));
    check(performance.now()-first.at<61500,"Suspend");
    const last=counters(await get("traffic"));
    await confirm();
    stage="interval";
    const result=snapshot(version,first,last,roots);
    const {calls,sent,received,active}=client.stats;
    check(active<=20000&&calls===(includeRoots?6:5)&&received+sent<=1048576,"Budget");
    emit("result",version,roots??"-",result.intervalMs,result.provisional.incoming,result.provisional.outgoing,
      calls,sent,received,Math.round(active));
  }catch(error){
    emit("error",failure(error,stage));
  }
}
/* END: One consent */

/* START: Setup uses only version and offline identity. No inventory, counters or retries. */
export async function identify(expected,emit,client=reader()){
  let stage="version";
  try{
    const {Version}=await client.read("version");
    if(!allowed(Version))return emit("error","version",safeVersion(Version));
    stage="identity";
    const response=await client.read("identity");
    stage="mismatch";
    verifyNode(response,expected);
    stage="invalid";
    const {calls,sent,received,active}=client.stats;
    check(calls===2&&sent+received<=1048576&&active<=6000,"Budget");
    emit("identity",Version,calls,sent,received,Math.round(active));
  }catch(error){
    emit("error",failure(error,stage));
  }
}
/* END: Setup */

/* START: One native approval can capture local metadata. Never resolve or read a content CID. */
export async function readDetails(expected,shareCids,emit,client=reader()){
  let stage="version";
  const get=name=>{stage=name;return client.read(name);};
  try{
    const {Version:version}=await get("version");
    if(kuboCompatibility(version)?.connectInventory!==true)return emit("error","version",safeVersion(version));
    async function confirm(){
      const identity=await get("identity");
      stage="mismatch";verifyNode(identity,expected);
    }
    await confirm();
    const recursive=pinInventory(await get("roots"),"recursive",shareCids);
    const direct=pinInventory(await get("direct"),"direct",shareCids);
    // Kubo embeds SizeStat in its response, emitting these fields at the top level.
    const {RepoSize:bytes,StorageMax:target}=await get("repository");
    check([bytes,target].every(value=>Number.isSafeInteger(value)&&value>=0),"Invalid repository measurement");
    await confirm();
    const {calls,sent,received,active}=client.stats;
    check(calls===6&&received+sent<=1048576&&active<=20000,"Budget");
    const value={recursive,direct,repository:{bytes,target}};
    emit("details",version,Buffer.from(JSON.stringify(value)).toString("base64url"),sent,received,Math.round(active));
  }catch(error){
    emit("error",failure(error,stage));
  }
}
/* END: One native approval */
