import {verify} from "node:crypto";
import {mkdir,realpath,readFile} from "node:fs/promises";
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {join,resolve} from "node:path";
import {parseUniqueJson} from "../js/json-input.js";
import {build,hash,check,regular,comparedZip,saveExact} from "./portable-zip.mjs";
import {requireReleaseLauncher,releaseRoot,releasePublicKey,bindInstallerCheck} from "../connect/packaging/release-record.mjs";
import {captureRelease} from "./download-connect.mjs";

const project=fileURLToPath(new URL("../",import.meta.url));
const output=join(project,"release");
const format="portable-zip-v1";
const digest=x=>typeof x==="string" && /^[a-f0-9]{64}$/.test(x);
const filename=v=>"PinHive-Connect-"+v+"-portable-win-x64.zip";
const metadataURL=(v,id)=>"https://pinhive.xyz/downloads/connect-v"+v+"/"+id+".json";
function number(version){
  check(typeof version==="string" && /^(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){3}$/.test(version));
  return version.split(".").reduce((n,c)=>{check(+c<=65535);return n*65536n+BigInt(c)},0n);
}

// Canonical bytes for a reviewed portable release, independent of Windows
// certificate fields. All approval inputs come from the owner, never a URL.
export function portableRecord(policy,bytes,now){
  const {version,inventorySha256,archiveSha256,sequence,issued,expires,floor,withdrawn}=policy;
  check(number(version)>number("0.9.38.49") && number(version)>number(floor.version) &&
    [sequence,issued,expires,floor.sequence,now].every(Number.isSafeInteger) &&
    floor.sequence>=0 && sequence>floor.sequence && issued>0 && issued<=now && now<expires &&
    expires-issued<=604800000 && digest(inventorySha256) && digest(archiveSha256) &&
    Array.isArray(withdrawn) && withdrawn.every(digest) && !withdrawn.includes(archiveSha256) &&
    Buffer.isBuffer(bytes) && bytes.length>0 && bytes.length<=128*1024*1024 && hash(bytes)===archiveSha256);
  return Buffer.from(JSON.stringify({product:"PinHive Connect",channel:"stable",architecture:"x64",format,
    identity:"PinHive.Connect.Portable",publisher:"PinHive",version,sequence,issued,expires,
    bytes:bytes.length,sha256:archiveSha256,inventorySha256,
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
  return {metadata,location:metadataURL(version,recordSha256),data,
    pins:{version,sequence,identity,publisher,format,root:releaseRoot,recordSha256,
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
  return result;
}

// Never enable an action from HTML alone. The reviewed site supplies the
// pins and the browser verifies the separately served proof before use.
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
        <p>Windows 11 x64 · Portable ZIP · ${version}</p>
        <p id="connect-availability">PinHive authenticates this ZIP with Ed25519. The application has no Windows publisher signature.</p>
        <a class="button button-outline" id="download-connect" aria-describedby="connect-availability" aria-disabled="true" rel="noopener noreferrer" referrerpolicy="no-referrer">Download for Windows</a>
        <label>Verify the downloaded ZIP locally <input id="installer-file" disabled type="file" accept=".zip"></label>
        <p role="status" id="installer-check">Checking release details…</p>
        <details class="help-topic">
          <summary>Extract and connect</summary>
          <ol>
            <li>Check the ZIP above. Stop on a mismatch or a Windows or antivirus warning.</li>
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

async function main(mode){
  check(["build","prepare","finish","downloads","verify"].includes(mode) && await realpath(output)===output);
  const policy=parseUniqueJson((await regular(join(output,"portable-policy.json"),16384)).toString("utf8"));
  const {version,buildId}=policy;
  number(version);
  const path=join(output,filename(version));
  if(mode==="verify"){
    const bytes=await regular(path);
    const id=hash(portableRecord(policy,bytes,Date.now()));
    const proof=await regular(join(output,id+".json"),6144);
    const {data,location}=verifyPortableCopy(policy,bytes,proof);
    return {path,metadata:location,github:data.url,sha256:data.sha256,root:releaseRoot,
      publisherAuthenticated:true,windowsSignatureChecked:false,publicationApproved:false};
  }
  check(typeof buildId==="string" && /^[0-9a-f]{16}$/.test(buildId));
  const {zip,app,sha256}=await comparedZip(join(build,"qualified"),policy);
  requireReleaseLauncher(app.rows[0][1]);
  if(mode==="build"){
    await saveExact(path,zip);
    return {path,sha256,inventorySha256:app.inventorySha256,publicationApproved:false};
  }
  check((await regular(path)).equals(zip));
  const record=portableRecord(policy,zip,Date.now());
  const id=hash(record),recordPath=join(output,id+".record");
  if(mode==="prepare")return {path,recordPath,record:record.toString("base64"),inspection:{
    RecordExpiresMs:policy.expires,version,launcherSha256:app.rows[0][1]}};
  const {signature:pending}=parseUniqueJson(readFileSync(0,"utf8").trim());
  check(pending===undefined || (mode==="finish" && typeof pending==="string" && pending.length===88));
  const sig=pending===undefined?await regular(recordPath+".sig",64):Buffer.from(pending,"base64");
  check((await regular(recordPath,4096)).equals(record));
  const {metadata,location,data,pins}=authenticatePortable(record,sig,policy,zip);
  if(mode==="finish"){
    await saveExact(recordPath+".sig",sig);
    await saveExact(join(output,id+".json"),metadata);
    return {metadata:location,github:data.url,pins,publicationApproved:false};
  }
  check((await regular(join(output,id+".json"),6144)).equals(metadata) &&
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
  const proposal=portablePanel(await readFile(join(project,"index.html"),"utf8"),
    (await readFile(join(project,"tools/pages-start.js"),"utf8")).replaceAll("\r\n","\n"),pins);
  await saveExact(join(output,id+".index.html"),Buffer.from(proposal.html));
  await saveExact(join(output,id+".start.js"),Buffer.from(proposal.entry));
  return {metadata:location,github:data.url,sha256,root:releaseRoot,publicationApproved:false};
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{check(process.argv.length===3);console.log(JSON.stringify(await main(process.argv[2])));}
  catch{console.error("Portable release stopped. Check qualified builds, policy, signature and release bytes.");process.exitCode=1;}
}
