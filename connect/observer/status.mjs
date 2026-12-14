import {createHash,timingSafeEqual} from "node:crypto";
import {cidIdentity,isKuboPeerId} from "../../js/cid.js";
import {parseUniqueJson} from "../../js/json-input.js";

/* START: Only expose bounded, typed aggregate values */
export function check(ok,label){if(!ok)throw new Error(label);}
export function unpack(bytes){
  return parseUniqueJson(new TextDecoder("utf8",{fatal:true}).decode(bytes),"Invalid JSON");
}
export function verifyNode(reply,expected){
  check(isKuboPeerId(reply.ID)&&timingSafeEqual(createHash("sha256").update(reply.ID).digest(),expected),"Unexpected node");
}
export function counters(reply){
  const {TotalIn,TotalOut,RateIn,RateOut}=reply;
  check([TotalIn,TotalOut].every(n=>Number.isSafeInteger(n)&&n>=0)&&
    [RateIn,RateOut].every(n=>Number.isFinite(n)&&n>=0),"Invalid bandwidth report");
  return {incoming:TotalIn,outgoing:TotalOut,at:performance.now(),utc:Date.now()};
}
export function pinInventory(reply,type,shareCids){
  check(reply&&!Array.isArray(reply)&&typeof reply==="object","Invalid inventory");
  if(!Object.keys(reply).length)return {records:0,count:0,cids:shareCids?[]:null};
  check(reply.Keys&&!Array.isArray(reply.Keys)&&typeof reply.Keys==="object","Invalid pin list");
  const unique=new Set();
  const entries=Object.entries(reply.Keys);
  for(const [key,entry] of entries){
    check(entry?.Type===type,"Unexpected pin type");
    const cid=cidIdentity(key);
    check(cid.length<=160,"Unsupported CID length");
    unique.add(cid);
  }
  return {records:entries.length,count:unique.size,cids:shareCids?[...unique].sort().slice(0,24):null};
}
export const inventory=reply=>pinInventory(reply,"recursive",false).count;
export function snapshot(version,a,b,roots){
  const ms=b.at-a.at;
  check(ms>=59950&&ms<=63000&&Math.abs(b.utc-a.utc-ms)<1000,"Timing gap");
  const incoming=b.incoming-a.incoming,outgoing=b.outgoing-a.outgoing;
  check(incoming>=0&&outgoing>=0&&Number.isSafeInteger(incoming+outgoing),"Counter reset");
  return {status:"connected, read-only",version,identity:"matches both checks",recursiveRoots:roots,
    start:new Date(a.utc).toISOString(),end:new Date(b.utc).toISOString(),intervalMs:Math.round(ms),
    provisional:{incoming,outgoing,total:incoming+outgoing},persistentAccounting:false};
}
/* END: Only expose bounded, typed aggregate values */
