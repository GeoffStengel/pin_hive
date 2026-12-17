import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { readFile, lstat, realpath, writeFile, mkdir } from "node:fs/promises";
import { captureRelease } from "./download-connect.mjs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseUniqueJson } from "../js/json-input.js";
import { releasePublicKey, releaseRoot, reviewSigningFolders, prepareReleaseRecord, signingInputPins,
  verifyInstallerFile, compareInspection, prepareWebsiteMetadata, verifyPinHiveDownload,
  prepareDownloadIntegration } from "../connect/packaging/release-record.mjs";

/* START: Owner release inputs. No key material, subprocesses or networking. */
const root = fileURLToPath(new URL("../", import.meta.url));
const build = join(root, "connect", ".build");
const output = join(root, "release");
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const sumsPin = "3d6f22489e6bcd8d822bc957c6944136d0f345b7c22efa8c9f02757267360f0a";
function check(condition) {
  if (!condition) throw Error("Release input mismatch");
}
async function input(path, maximum) {
  const info = await lstat(path);
  check(info.isFile() && info.nlink === 1 && info.size > 0 && info.size <= maximum && await realpath(path) === path);
  const bytes = await readFile(path);
  check(bytes.length === info.size);
  return bytes;
}
export async function runtimeSums() {
  const bytes = await input(join(build,"metadata","SHASUMS256.txt.asc"),3449);
  check(sha(bytes) === "712591a659bf019e0979f545d322c9c00d9cc5b924c9cc25d20ee3ab850817d0");
  const sums = Buffer.from(bytes.toString("ascii").split("\n\n")[1] + "\n\n");
  check(sha(sums) === sumsPin);
  return sums;
}
export async function ownerInputs(reviewOnly = false) {
  check(await realpath(output) === output);
  const config = parseUniqueJson((await input(join(output,"connect-policy.json"),16384)).toString("utf8"));
  const { operationalVersion:version, buildId, inventorySha256, floor, sequence, issued, expires, withdrawn } = config;
  check(/^(?:0|[1-9]\d{0,4})(?:\.(?:0|[1-9]\d{0,4})){3}$/.test(version) && /^[0-9a-f]{16}$/.test(buildId) &&
    typeof version === "string" && typeof buildId === "string" &&
    Array.isArray(withdrawn) && withdrawn.every(pin => typeof pin === "string" && /^[0-9a-f]{64}$/.test(pin)));
  const policy = { ...config, repository:"GeoffStengel/pin_hive", root:releaseRoot,
    withdrawn:new Set(withdrawn), reviewedSumsSha256:sumsPin };
  const folder = pass => join(build, "qualified", version, pass, buildId);
  const { staging, application } = await reviewSigningFolders({a:folder("A"), b:folder("B"),
    assets:join(build,"Assets"), sums:await runtimeSums(), approvedInventorySha256:inventorySha256, policy});
  check(application.rows.find(([name]) => name === "PinHiveConnect.exe")[1].startsWith(buildId));
  if (reviewOnly) return staging;
  const pins = signingInputPins(staging, policy);
  const path = join(output, "PinHive-Connect-" + version + "-win-x64.msix");
  return { policy, path, pins, staging, floor, sequence, issued, expires };
}

async function command(mode) {
  const publicKey = releasePublicKey();
  if (mode === "identity") return { algorithm:publicKey.asymmetricKeyType, fingerprint:releaseRoot };
  if (mode === "review") return ownerInputs(true);
  check(["inputs","prepare","finish","downloads"].includes(mode));
  const options = await ownerInputs();
  if (mode === "inputs") return options.pins;
  const { policy, path, staging, floor } = options;
  const record = await prepareReleaseRecord(path,options);
  const data = JSON.parse(record);
  const recordPath = join(output,sha(record)+".record");
  if (mode === "prepare") {
    return { record:record.toString("base64"), recordPath, path,
      inspection:{ ...Object.fromEntries(["signerSha256","manifestSha256","payloadSha256","projectLicenseSha256"]
        .map(k => [k[0].toUpperCase()+k.slice(1),policy[k]])), PackageBytes:data.bytes, PackageSha256:data.sha256,
        RecordExpiresMs:data.expires, Identity:data.identity, Publisher:data.publisher, Version:data.version } };
  }
  const {inspection,signature:pending} = parseUniqueJson(readFileSync(0, "utf8").trim());
  check(pending === undefined || (mode === "finish" && typeof pending === "string" && pending.length === 88));
  const signature = pending === undefined ? await input(recordPath+".sig",64) : Buffer.from(pending,"base64");
  check(signature.length === 64 && (pending === undefined || signature.toString("base64") === pending));
  check((await input(recordPath,4096)).equals(record));
  const report = await verifyInstallerFile(path,{record,signature,publicKey,trust:policy,floor,now:Date.now()});
  const review = compareInspection(report,inspection,policy,floor,Date.now(),staging);
  const proof = prepareWebsiteMetadata(review,policy,floor,Date.now());
  const save = (name,bytes) => writeFile(join(output,name),bytes,{flag:"wx"});
  if (mode === "finish") {
    if (pending !== undefined) await save(sha(record)+".record.sig",signature);
    await save(sha(record)+".json",proof.bytes);
    return { metadata:proof.location, github:data.url, pins:proof.pins, publicationApproved:false };
  }
  // Only separately captured responses are accepted here. Never substitute
  // the signing inputs for a copy downloaded through each channel.
  check(!process.env.NODE_TLS_REJECT_UNAUTHORIZED && !process.env.NODE_USE_ENV_PROXY);
  const copies = await captureRelease({...proof.pins,metadata:proof.location,github:data.url,
    sha256:data.sha256,bytes:data.bytes,expires:data.expires});
  const capture = join(output,"downloaded-"+sha(record));
  await mkdir(capture,{recursive:true});
  check(await realpath(capture) === capture);
  const asset = join(capture,data.url.split("/").at(-1));
  for (const copy of copies) {
    const name=join(capture,new URL(copy.location).pathname.split("/").at(-1));
    try { await writeFile(name,copy.bytes,{flag:"wx"}); }
    catch (e) {
      if (e.code !== "EEXIST") throw e;
      check((await input(name,copy.bytes.length)).equals(copy.bytes));
    }
  }
  const [metadata] = copies;
  await verifyPinHiveDownload(asset,metadata,{pins:proof.pins,trust:policy,floor});
  const proposed = prepareDownloadIntegration({review,policy,floor,now:Date.now(),
    copies,
    html:await readFile(join(root,"index.html"),"utf8"),
    entry:(await readFile(join(root,"tools/pages-start.js"),"utf8")).replaceAll("\r\n","\n")});
  await save(sha(record)+".index.html",proposed.html);
  await save(sha(record)+".start.js",proposed.entry);
  return {github:proposed.github,metadataPath:proposed.metadataPath,installer:asset,
    publisher:data.publisher,sha256:data.sha256,root:releaseRoot,publicationApproved:false};
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    check(process.argv.length === 3);
    console.log(JSON.stringify(await command(process.argv[2])));
  } catch {
    console.error("Connect release stopped. Check the approved policy, compared builds, file identities, signatures and dates.");
    process.exitCode = 1;
  }
}
/* END: Owner release inputs */
