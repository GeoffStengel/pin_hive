import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { inflateRawSync } from "node:zlib";
import assert from "node:assert/strict";

// Historical test fixtures only. No filesystem extraction or release fallback.
// Parse only the exact fixed, single-volume Windows archive pinned below.
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const archive = new URL("../release/PinHive-qualification-through-0.9.40.zip",import.meta.url);
export async function archivedRelease(version,profile="wallet-enabled") {
  const pages = version === "0.9.38";
  assert.ok(pages || version === "0.9.37");
  assert.ok(profile==="wallet-enabled" || (pages && profile==="restricted-wallet-free"));
  const prefix = "Historical-releases/pinhive-"+profile+"-v"+version+(pages?"-pages-candidate/":"/");
  const stat = await lstat(archive);
  assert.ok(stat.isFile() && stat.size === 8049643);
  const zip = await readFile(archive);
  assert.equal(hash(zip),"94225b723cf423dc3f6971fc29371c216cc197fa7f4c48ad5aa49d9fc0f62db9");
  const end = zip.length-22;
  assert.equal(zip.readUInt32LE(end),0x06054b50);
  assert.equal(zip.readUInt16LE(end+10),873);
  const entries = new Map();
  let at = zip.readUInt32LE(end+16);
  for (let i=0;i<873;i++){
    assert.equal(zip.readUInt32LE(at),0x02014b50);
    const size = zip.readUInt16LE(at+28);
    const name = zip.toString("utf8",at+46,at+46+size);
    if(name.startsWith(prefix)){
      const header = zip.readUInt32LE(at+42);
      assert.equal(zip.readUInt32LE(header),0x04034b50);
      const data = header+30+zip.readUInt16LE(header+26)+zip.readUInt16LE(header+28);
      const raw = zip.subarray(data,data+zip.readUInt32LE(at+20));
      const method = zip.readUInt16LE(at+10);
      assert.ok(method===0 || method===8);
      const content = method ? inflateRawSync(raw,{maxOutputLength:1048576}) : raw;
      assert.equal(content.length,zip.readUInt32LE(at+24));
      entries.set(name.slice(prefix.length),content);
    }
    at += 46+size+zip.readUInt16LE(at+30)+zip.readUInt16LE(at+32);
  }
  assert.equal(at,end);
  const manifest=entries.get("manifest.json");
  assert.equal(hash(manifest),profile==="restricted-wallet-free"?"d0aba83ee566a608792569d36ebca9c52e768be8bac480362d3f726210c6ee22":
    pages?"f45d5436ddfc070306f97ad0529d6e21e9793d41cb155bcf29411a4a35f29024":
    "9ae18e8e4b11259a3d619de1ed6bd8207f858933d7cfc7e9bb475a5a625e073b");
  const record=JSON.parse(manifest), files=new Map();
  assert.equal(record.version,version);
  assert.equal(record.profile,profile);
  assert.equal(entries.size,pages?9:49);
  for (const file of record.files){
    const bytes=entries.get("site/"+file.path);
    assert.equal(bytes.length,file.bytes);
    assert.equal(hash(bytes),file.sha256);
    files.set(file.path,bytes);
  }
  assert.equal(files.size,pages?8:47);
  return {manifest,files,headers:entries.get("headers.json")};
}
