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
// Kubo 0.43.1 omits Keys for an empty non-streaming pin/ls reply.
// Only a decoded empty object on this version means zero. Never infer
// presence from an empty response or use the truncated status sample.
export function inventoryKeys(reply,type,version){
  check(reply && typeof reply==="object" && !Array.isArray(reply),"Invalid inventory");
  const fields=Object.keys(reply);
  if(version==="0.43.1" && fields.length===0)return [];
  check(fields.length===1 && fields[0]==="Keys" && reply.Keys &&
    typeof reply.Keys==="object" && !Array.isArray(reply.Keys),"Inventory incomplete");
  const keys=Object.keys(reply.Keys);
  check(keys.length<=4096,"Inventory incomplete");
  pinInventory(reply,type,false);
  return keys;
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
