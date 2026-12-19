import {verify,createPrivateKey,sign} from "node:crypto";
import {mkdir,realpath,lstat,writeFile,rename,readdir} from "node:fs/promises";
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {join,resolve,dirname,isAbsolute} from "node:path";
import {parseUniqueJson} from "../js/json-input.js";
import {build,hash,check,regular,comparedZip,saveExact} from "./portable-zip.mjs";
import {compareApplicationFolders,requireReleaseLauncher,releaseRoot,releasePublicKey,bindInstallerCheck} from "../connect/packaging/release-record.mjs";
import {captureRelease} from "./download-connect.mjs";

const project=fileURLToPath(new URL("../",import.meta.url));
const output=join(project,"release");
const format="portable-zip-v1";
const digest=x=>typeof x==="string" && /^[a-f0-9]{64}$/.test(x);
const filename=v=>"PinHive-Connect-"+v+"-portable-win-x64.zip";
const metadataURL=v=>"https://api.github.com/repos/GeoffStengel/pin_hive/releases/tags/connect-v"+v;
function number(version){
  check(typeof version==="string" && /^(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){3}$/.test(version));
  return version.split(".").reduce((n,c)=>{check(+c<=65535);return n*65536n+BigInt(c)},0n);
}

// Canonical bytes for a reviewed portable release, independent of Windows
// certificate fields. All approval inputs come from the owner, never a URL.
export function portableRecord(policy,bytes,now){
  const {version,inventorySha256,archiveSha256,sequence,issued,expires,floor,withdrawn}=policy;
  check(number(version)>number("0.9.38.49") && (number(version)>number(floor.version) ||
    (version===floor.version && floor.sequence>0 && archiveSha256===floor.sha256 &&
      (!floor.inventorySha256 || inventorySha256===floor.inventorySha256))) &&
    [sequence,issued,expires,floor.sequence,now].every(Number.isSafeInteger) &&
    floor.sequence>=0 && sequence>floor.sequence && issued>0 && issued<=now && now<expires &&
    expires-issued<=180*86400000 && digest(inventorySha256) && digest(archiveSha256) &&
    Array.isArray(withdrawn) && withdrawn.every(digest) && !withdrawn.includes(archiveSha256) && !(floor.revoked && floor.sha256===archiveSha256) &&
    (policy.revoked===undefined || policy.revoked===true) &&
    Buffer.isBuffer(bytes) && bytes.length>0 && bytes.length<=128*1024*1024 && hash(bytes)===archiveSha256);
  return Buffer.from(JSON.stringify({product:"PinHive Connect",channel:"stable",architecture:"x64",format,
    identity:"PinHive.Connect.Portable",publisher:"PinHive",version,sequence,issued,expires,
    bytes:bytes.length,sha256:archiveSha256,inventorySha256,...(policy.revoked?{revoked:true}:{}),
    url:"https://github.com/GeoffStengel/pin_hive/releases/download/connect-v"+version+"/"+filename(version)}));
}

export function authenticatePortable(record,signature,policy,bytes,now=Date.now()){
  const key=releasePublicKey();
  check(Buffer.isBuffer(record) && record.equals(portableRecord(policy,bytes,now)) &&
    Buffer.isBuffer(signature) && signature.length===64 && verify(null,record,key,signature));
  const data=JSON.parse(record);
  const recordSha256=hash(record);
  const metadata=Buffer.from(JSON.stringify({spki:key.export({type:"spki",format:"der"}).toString("base64"),
    record:record.toString("base64"),signature:signature.toString("base64"),recordSha256})+"\n");
  const {version,sequence,identity,publisher,inventorySha256}=data;
  return {metadata,location:metadataURL(version),data,
    pins:{version,sequence,identity,publisher,format,releaseApi:true,archiveBytes:data.bytes,root:releaseRoot,recordSha256,
      metadataSha256:hash(metadata),inventorySha256,archiveSha256:data.sha256}};
}

// Offline recheck of the saved public copies. No compiler or signing access.
export function verifyPortableCopy(policy,bytes,metadata,now=Date.now()){
  const record=portableRecord(policy,bytes,now);
  check(Buffer.isBuffer(metadata) && metadata.length<=6144);
  const proof=parseUniqueJson(metadata.toString("utf8"));
  check(typeof proof.signature==="string" && proof.signature.length===88);
  const result=authenticatePortable(record,Buffer.from(proof.signature,"base64"),policy,bytes,now);
  check(metadata.equals(result.metadata));
  check(!result.data.revoked);
  return result;
}

// Never enable an action from HTML alone. The reviewed site supplies the
// pins and the browser verifies the separately served proof before use.
export function applyPortable(inputs,pins) {
  if(!pins)return false;
  const panel=portablePanel(inputs.get("index.html").toString(),inputs.get("tools/pages-start.js").toString(),pins);
  const url=metadataURL(pins.version);
  inputs.set("index.html",Buffer.from(panel.html.replace("connect-src 'self'", "connect-src 'self' "+url)));
  inputs.set("tools/pages-start.js",Buffer.from(panel.entry));
  return true;
}

export function portablePanel(html,entry,pins){
  const {version,archiveSha256,root}=pins;
  number(version);
  check([root,archiveSha256,pins.recordSha256,pins.metadataSha256,pins.inventorySha256].every(digest));
  const section=/<section class="download-entry" aria-labelledby="connect-download-name">[\s\S]*?<\/section>/g;
  const match=html.match(section);
  const marker="  initialized = true;\n  document.body.inert = false;";
  check(match?.length===1 && html.split('id="download-connect"').length===2 &&
    /id="download-connect"[^>]* disabled>/.test(match[0]) && entry.split(marker).length===2 &&
    !entry.includes("bindInstallerCheck") && !html.includes('id="installer-file"'));
  const header=match[0].split("</h3>")[0]+"</h3>";
  const wrap=s=>s.match(/.{8}/g).join("<wbr>");
  const panel=header+`
        <p class="download-version">v${version}</p>
        <p>Windows 11 · x64 · ZIP</p>
        <a class="download-action" aria-label="Download PinHive Connect for Windows" id="download-connect" aria-describedby="connect-availability" aria-disabled="true" rel="noopener noreferrer" referrerpolicy="no-referrer"><svg aria-hidden="true" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><use href="#download-arrow"/></svg>Download</a>
        <p id="connect-availability">PinHive authenticates this ZIP with Ed25519. The application has no Windows publisher signature.</p>
        <details class="help-topic">
          <summary>Verify ZIP and connect <span role="status" id="installer-check">Checking release details…</span></summary>
          <label>Verify the downloaded ZIP locally${pins.archiveBytes?" ("+(pins.archiveBytes/1048576).toFixed(1)+" MiB)":""} <input id="installer-file" disabled type="file" accept=".zip"></label>
          <ol>
            <li>Check the ZIP above. Windows may show Unknown publisher. Stop on a mismatch, malware alert or security block. Keep protection enabled.</li>
            <li>Choose Extract All into a new folder. Open PinHiveConnect.exe there. Keep the runtime and all other files together.</li>
            <li>Start IPFS Desktop. In Connect, select Set up my node and compare the public Peer ID with Desktop → Status.</li>
            <li>Choose Verify my node, review access, then choose Connect to PinHive. Compare the browser address and code before approving.</li>
            <li>To remove the app, exit Connect and delete the extracted folder. This leaves node data, pins and protected history intact.</li>
          </ol>
          <p>ZIP SHA-256 <code>${wrap(archiveSha256)}</code></p>
          <p>PinHive release key SHA-256 <code>${wrap(root)}</code></p>
        </details>
      </section>`;
  const call="  void bindInstallerCheck("+JSON.stringify(pins)+");";
  return {html:html.replace(section,()=>panel),entry:entry.replace(marker,()=>marker+"\n"+call)+
    "\n"+bindInstallerCheck.toString().replaceAll("\r\n","\n")+"\n"};
}

// Called only by the owner after reviewing the complete canonical record.
export function signEncryptedRecord(record, encrypted, passphrase) {
  try {
    check(Buffer.isBuffer(record) && record.length<=4096 && encrypted.length<=16384 &&
      encrypted.subarray(0,37).equals(Buffer.from("-----BEGIN "+"ENCRYPTED PRIVATE KEY-----")) &&
      passphrase.length>0 && passphrase.length<=1024);
    const key=createPrivateKey({key:encrypted,format:"pem",passphrase});
    check(key.asymmetricKeyType==="ed25519");
    const signature=sign(null,record,key);
    check(verify(null,record,releasePublicKey(),signature));
    return signature;
  } finally { encrypted.fill(0); passphrase.fill(0); }
}

// No key access here. Only paired public build outputs are eligible. A
// manually supplied policy remains supported for independent offline review.
async function signingInputs(mode) {
  const policyPath=join(output,"portable-policy.json");
  const exists=await lstat(policyPath).catch(error=>{if(error.code!=="ENOENT")throw error;});
  if(exists && mode!=="renew")return parseUniqueJson((await regular(policyPath,16384)).toString("utf8"));
  check(mode==="prepare" || mode==="build" || mode==="renew");
  const old=await websiteOffer();
  if(mode==="renew")check(old);
  const base=join(build,"qualified");
  check(await realpath(base)===base);
  const versions=(await readdir(base)).filter(v=>/^\d+(\.\d+){3}$/.test(v)).sort((a,b)=>number(a)>number(b)?1:-1);
  const version=mode==="renew"?old.version:versions.at(-1);
  number(version);
  const folders=["A","B"].map(side=>join(base,version,side));
  const [a,b]=await Promise.all(folders.map(async dir=>{check(await realpath(dir)===dir);return readdir(dir);}));
  check(a.length===1 && b.length===1 && a[0]===b[0] && /^[a-f0-9]{16}$/.test(a[0]));
  const buildId=a[0];
  const app=await compareApplicationFolders(...folders.map(dir=>join(dir,buildId)));
  requireReleaseLauncher(app.rows[0][1]);
  const issue=Date.now();
  const floor=old?{version:old.version,sequence:old.sequence,sha256:old.archiveSha256,inventorySha256:old.inventorySha256}:
    {version:"0.9.38.49",sequence:0};
  const next={version,buildId,inventorySha256:app.inventorySha256,floor,withdrawn:[],
    sequence:floor.sequence+1,issued:issue,expires:issue+180*86400000};
  const {zip,sha256}=await comparedZip(base,next);
  next.archiveSha256=sha256;
  portableRecord(next,zip,issue);
  if(exists) {
    const prior=parseUniqueJson((await regular(policyPath,16384)).toString("utf8"));
    check(prior.version===old.version && prior.archiveSha256===old.archiveSha256 && prior.sequence===old.sequence &&
      !prior.revoked && !prior.withdrawn.includes(sha256));
    next.withdrawn=prior.withdrawn;
  }
  await saveExact(join(output,filename(version)),zip);
  await writeFile(policyPath+".tmp",JSON.stringify(next,null,2)+"\n",{flag:"wx"});
  await rename(policyPath+".tmp",policyPath);
  return next;
}

async function main(mode){
  check(["build","prepare","renew","finish","downloads","verify","owner-sign"].includes(mode) && await realpath(output)===output);
  const policy=await signingInputs(mode);
  if(mode==="renew")mode="prepare";
  const {version,buildId}=policy;
  number(version);
  const path=join(output,filename(version));
  if(mode==="verify"){
    const bytes=await regular(path);
    const id=hash(portableRecord(policy,bytes,Date.now()));
    const proof=await regular(join(output,id+".json"),6144);
    const result=authenticatePortable(portableRecord(policy,bytes,Date.now()),
      Buffer.from(parseUniqueJson(proof.toString()).signature,"base64"),policy,bytes);
    check(proof.equals(result.metadata));
    const {data,location}=result;
    return {path,notes:join(output,id+".release.txt"),metadata:location,github:data.url,sha256:data.sha256,root:releaseRoot,
      revoked:!!data.revoked,publisherAuthenticated:true,windowsSignatureChecked:false,publicationApproved:false};
  }
  check(typeof buildId==="string" && /^[0-9a-f]{16}$/.test(buildId));
  const {zip,app,sha256}=await comparedZip(join(build,"qualified"),policy);
  requireReleaseLauncher(app.rows[0][1]);
  const record=portableRecord(policy,zip,Date.now());
  const id=hash(record),recordPath=join(output,id+".record");
  if(mode==="build"){
    await saveExact(path,zip);
    await saveExact(recordPath,record);
    return {version,path,recordPath,sha256,inventorySha256:app.inventorySha256,publicationApproved:false};
  }
  check((await regular(path)).equals(zip));
  if(mode==="prepare")return {path,recordPath,record:record.toString("base64"),inspection:{
    RecordExpiresMs:policy.expires,version,launcherSha256:app.rows[0][1]}};
  let pending;
  if(mode==="owner-sign") {
    const path=process.env.PINHIVE_SIGNING_KEY_FILE;
    check(typeof path==="string" && isAbsolute(path) && /^[A-Za-z]:[\\/]/.test(path) &&
      !path.slice(2).includes(":") && !path.toLowerCase().startsWith(dirname(dirname(project)).toLowerCase()+"\\") &&
      process.argv[3]===id && (await regular(recordPath,4096)).equals(record));
    const encrypted=await regular(path,16384);
    pending=signEncryptedRecord(record,encrypted,readFileSync(0)).toString("base64");
    mode="finish";
  } else ({signature:pending}=parseUniqueJson(readFileSync(0,"utf8").trim()));
  check(pending===undefined || (mode==="finish" && typeof pending==="string" && pending.length===88));
  const sig=pending===undefined?await regular(recordPath+".sig",64):Buffer.from(pending,"base64");
  check((await regular(recordPath,4096)).equals(record));
  const {metadata,location,data,pins}=authenticatePortable(record,sig,policy,zip);
  if(mode==="finish"){
    await saveExact(recordPath+".sig",sig);
    await saveExact(join(output,id+".json"),metadata);
    const notes=join(output,id+".release.txt");
    await saveExact(notes,Buffer.from("PinHive-Connect-Proof: "+metadata.toString("base64")+"\n"));
    return {path,notes,metadata:location,github:data.url,pins,publicationApproved:false};
  }
  check(!data.revoked && (await regular(join(output,id+".json"),6144)).equals(metadata) &&
    !process.env.NODE_TLS_REJECT_UNAUTHORIZED && !process.env.NODE_USE_ENV_PROXY);
  const [proof,asset]=await captureRelease({...pins,metadata:location,github:data.url,
    bytes:data.bytes,sha256:data.sha256,expires:data.expires});
  check(proof.bytes.equals(metadata) && asset.bytes.equals(zip));
  verifyPortableCopy(policy,asset.bytes,proof.bytes);
  const dir=join(output,"downloaded-"+id);
  await mkdir(dir,{recursive:true});
  check(await realpath(dir)===dir);
  await saveExact(join(dir,filename(version)),asset.bytes);
  await saveExact(join(dir,id+".json"),proof.bytes);
  // Only the independently downloaded pair can become a website input.
  const active=join(output,"portable-download.json");
  const old=await websiteOffer();
  if(old)check(old.recordSha256===id || (pins.sequence>old.sequence &&
    (number(version)>number(old.version) || (version===old.version && sha256===old.archiveSha256))));
  await writeFile(active+".tmp",metadata,{flag:"wx"});
  await rename(active+".tmp",active);
  return {metadata:location,github:data.url,sha256,root:releaseRoot,publicationApproved:false};
}
// Absent evidence means no offer. Never consume an unsigned URL, template or script.
export async function websiteOffer() {
  const path=join(output,"portable-download.json");
  try { await lstat(path); } catch(error) { if(error.code==="ENOENT")return; throw error; }
  check(await realpath(output)===output);
  const metadata=await regular(path,6144);
  const proof=parseUniqueJson(metadata.toString("utf8"));
  const record=Buffer.from(proof.record,"base64"), id=hash(record);
  check(verify(null,record,releasePublicKey(),Buffer.from(proof.signature,"base64")));
  const data=parseUniqueJson(record.toString("utf8"));
  number(data.version);
  const dir=join(output,"downloaded-"+id);
  check(await realpath(dir)===dir && metadata.equals(await regular(join(dir,id+".json"),6144)));
  const bytes=await regular(join(dir,filename(data.version)));
  const policy={...data,archiveSha256:data.sha256,floor:{version:"0.9.38.49",sequence:0},withdrawn:[]};
  const {pins}=verifyPortableCopy(policy,bytes,metadata,data.issued);
  // This local proof sets the minimum sequence. Browsers require a live, unexpired proof.
  check(data.issued<=Date.now());
  return pins;
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{check(process.argv.length===(process.argv[2]==="owner-sign"?4:3));console.log(JSON.stringify(await main(process.argv[2])));}
  catch{console.error("Portable release stopped. Check qualified builds, policy, signature and release bytes.");process.exitCode=1;}
}
