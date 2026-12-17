import {createHash} from "node:crypto";
import {crc32,deflateRawSync} from "node:zlib";
import {join,resolve} from "node:path";
import {readFile,lstat,realpath,writeFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {compareApplicationFolders} from "../connect/packaging/release-record.mjs";

const project=fileURLToPath(new URL("../",import.meta.url));
export const build=join(project,"connect",".build");
export const candidate=Object.freeze({version:"0.9.40.52",buildId:"29e7283778e10b6c",
  inventorySha256:"17ee2cb039c1748f5552aa6fb8546b7941362ac844627f4895aa4351940409be"});
export const hash=bytes=>createHash("sha256").update(bytes).digest("hex");
export function check(ok){if(!ok)throw Error("Portable package verification failed");}

export async function regular(file,max=128*1024*1024){
  const s=await lstat(file);
  check(s.isFile() && s.nlink===1 && s.size>0 && s.size<=max && await realpath(file)===file);
  const bytes=await readFile(file);
  check(bytes.length===s.size);
  return bytes;
}

// Exact layout from compareApplicationFolders. ZIP32, fixed DOS epoch,
// no extra data, paths from neither user input nor untrusted archives.
export async function encodeFolder(dir,application){
  const parts=[],directory=[];
  let offset=0;
  check(application.rows.length===9);
  for(const [path,digest] of application.rows){
    check(/^(?:(?:notices|runtime)\/)?[A-Za-z0-9_-]+\.(?:exe|cjs|txt)$/.test(path));
    const raw=await regular(join(dir,path));
    check(hash(raw)===digest);
    const name=Buffer.from(path,"ascii"), packed=deflateRawSync(raw,{level:9});
    const local=Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20,4);
    local.writeUInt16LE(8,8);
    local.writeUInt16LE(33,12);
    local.writeUInt32LE(crc32(raw),14);
    local.writeUInt32LE(packed.length,18);
    local.writeUInt32LE(raw.length,22);
    local.writeUInt16LE(name.length,26);
    const central=Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(20,4);
    local.copy(central,6,4);
    central.writeUInt32LE(offset,42);
    parts.push(local,name,packed);directory.push(central,name);
    offset+=local.length+name.length+packed.length;
  }
  const index=Buffer.concat(directory),end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(application.rows.length,8);
  end.writeUInt16LE(application.rows.length,10);
  end.writeUInt32LE(index.length,12);
  end.writeUInt32LE(offset,16);
  return Buffer.concat([...parts,index,end]);
}
export async function comparedZip(base,{version,buildId,inventorySha256}){
  check(typeof version==="string" && /^\d{1,5}(?:\.\d{1,5}){3}$/.test(version) &&
    typeof buildId==="string" && /^[0-9a-f]{16}$/.test(buildId));
  const a=join(base,version,"A",buildId), b=join(base,version,"B",buildId);
  const app=await compareApplicationFolders(a,b);
  check(app.inventorySha256===inventorySha256 && app.rows[0][1].startsWith(buildId));
  const zip=await encodeFolder(a,app);
  check(zip.equals(await encodeFolder(b,app)) && zip.length<=128*1024*1024);
  return {app,zip,sha256:hash(zip)};
}
export async function saveExact(path,bytes){
  try{await writeFile(path,bytes,{flag:"wx"});}
  catch(e){if(e.code!=="EEXIST")throw e;}
  check((await regular(path,bytes.length)).equals(bytes));
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  check(process.argv.length===2);
  const {app,zip,sha256}=await comparedZip(build,candidate);
  const file=join(build,candidate.version,"PinHive-Connect-"+candidate.version+"-private-portable-win-x64.zip");
  await saveExact(file,zip);
  console.log({file,sha256,bytes:zip.length,files:app.rows.length,inventorySha256:app.inventorySha256,
    publisherAuthenticated:false,distributionApproved:false});
}
