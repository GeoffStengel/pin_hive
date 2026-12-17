import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { deflateSync } from "node:zlib";
import { mkdtemp, mkdir, writeFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { inspectBlob, checkPublication } from "../tools/publication-check.mjs";

/* START: Standalone synthetic Git object and index fixtures */
// Write minimal test data directly under a new temp directory. No Git mutation
// commands, remote connections, checkout, user index or installed hooks.
const url = "https://github.com/GeoffStengel/pin_hive.git";
const sha = b => createHash("sha1").update(b).digest();
const bytes = value => Buffer.from(value);
const secret = "ghp" + "_" + randomBytes(20).toString("hex");
const file = fileURLToPath(new URL("../tools/publication-check.mjs", import.meta.url));

async function repository(t) {
  const root = await mkdtemp(join(tmpdir(), "publication test "));
  t.after(() => rm(root, {recursive:true, force:true}));
  const common = join(root, ".git");
  const put = async (name, data) => {
    await mkdir(join(common, name, ".."), {recursive:true});
    await writeFile(join(common, name), data);
  };
  for (const name of ["objects", "refs/heads", "hooks"]) await mkdir(join(common, name), {recursive:true});
  const config = '[core]\n repositoryformatversion = 0\n bare = false\n[remote "origin"]\n url = ' + url + '\n';
  await put("config", config);
  await put("HEAD", "ref: refs/heads/master\n");
  const object = async (kind, body) => {
    const raw = Buffer.concat([bytes(kind + " " + body.length + "\0"), body]);
    const oid = sha(raw).toString("hex");
    await put("objects/" + oid.slice(0,2) + "/" + oid.slice(2), deflateSync(raw));
    return oid;
  };
  const revision = async (parent, text, note = "fixture") => {
    const blob = await object("blob", bytes(text));
    const tree = await object("tree", Buffer.concat([bytes("100644 app.js\0"), Buffer.from(blob,"hex")]));
    const actor = "Fixture <unit@example.invalid> 1700000000 +0000\n";
    return object("commit", bytes("tree " + tree + "\n" + (parent ? "parent " + parent + "\n" : "") +
      "author " + actor + "committer " + actor + "\n" + "\n" + note + "\n"));
  };
  const index = async (name, text, mode = 0o100644) => {
    const header = Buffer.alloc(12);
    header.write("DIRC");
    header.writeUInt32BE(2,4);
    header.writeUInt32BE(name ? 1 : 0,8);
    const record = Buffer.alloc(name ? Math.ceil((63 + name.length) / 8)*8 : 0);
    if (name) {
      record.writeUInt32BE(mode,24);
      Buffer.from(await object("blob", bytes(text)), "hex").copy(record,40);
      record.writeUInt16BE(name.length,60);
      record.write(name,62);
    }
    const body = Buffer.concat([header,record]);
    await put("index",Buffer.concat([body,sha(body)]));
  };
  const base = await revision("", "safe");
  await put("refs/heads/master",base+"\n");
  await put("refs/remotes/origin/master",base+"\n");
  const outgoing = async head => {
    await put("refs/heads/master",head+"\n");
    return checkPublication(root,"outgoing");
  };
  const run = (env = {}, mode = "staged") => spawnSync(process.execPath, [file,mode], {
    cwd:root, encoding:"utf8", env:{...process.env,...env}, timeout:30000
  });
  return {root, common, put, base, index, revision, outgoing, run};
}
/* END: Standalone synthetic Git object and index fixtures */

test("publication scans actual staged objects even with a clean worktree file and emits no secret", async t => {
  const {root,index,run} = await repository(t);
  await writeFile(join(root,"app.js"), "safe");
  await index("app.js",secret);
  const denied = run();
  assert.equal(denied.status,1);
  assert.equal((denied.stdout + denied.stderr).includes(secret),false);
  await writeFile(join(root,"app.js"),secret);
  await index("app.js","harmless");
  assert.equal(run().status,0);
  assert.equal(run({PATH:"",Path:""}).status,1);
});

test("publication rejects forced additions, renamed private destinations and symlinks but allows deletion", async t => {
  const {index,root} = await repository(t);
  const check = async () => checkPublication(root,"staged");
  await index(".env","safe");
  await assert.rejects(check);
  await index("archive/.ipfs/config","ignored");
  await assert.rejects(check);
  await index("renamed.js","safe",0o120000);
  await assert.rejects(check);
  await index("renamed.js","safe");
  await check();
  await index();
  await check();
});

test("publication checks all outgoing revisions, including reverted credentials and sensitive commit messages", async t => {
  const {revision,base,outgoing} = await repository(t);
  const bad = await revision(base, secret);
  await assert.rejects(outgoing(await revision(bad,"safe")));
  await assert.rejects(outgoing(await revision(base,"safe",secret)));
  const first = await revision(base,"ordinary text");
  await outgoing(await revision(first,"next"));
});

test("manual inspection has no installation command and never writes repository hooks", async t => {
  const {common,root,run,put,base} = await repository(t);
  assert.equal(run({}, "install").status,1);
  assert.equal(checkPublication(root,"outgoing"),0);
  assert.deepEqual(await readdir(join(common,"hooks")),[]);
  await put("refs/heads/gh-pages",base+"\n");
  await put("HEAD","ref: refs/heads/gh-pages\n");
  assert.throws(()=>checkPublication(root,"staged"));
});

test("publication denies unsupported paths, disguised binary content and embedded credentials", () => {
  for (const name of [".env.example","a/keys/notes.md","backup/data.json","dump.exe","installer.msix","logs/x.txt",
    "test/.pinhive/data.txt","publisher-backup.json","diagnostic-exports/x.json","a/.build/test.cs","js/file.js\n.md",
    "images/pin_hive_logo_128.png","node_modules/lib.js","dump.zip","datastore/notes.json","diagnostics.txt",
    "connect/operations.cjs","connect/runtime/LICENSE.txt","operator-state/state.json","pinhive-diagnostics.json"])
    assert.throws(()=>inspectBlob(name,bytes("placeholder")));
  for (const value of [secret,"apiKey = '"+randomBytes(20).toString("hex")+"'","-----BEGIN "+"OPENSSH PRIVATE KEY-----",
    "recoveryPhrase: '"+("abc ".repeat(12))+"'","https://user:"+"test@example.invalid","MZabc","x\0y","Bearer "+secret.slice(4),
    ["PINHIVE_API_KEY",randomBytes(20).toString("hex")].join("="),"xprv"+"x".repeat(90)])
    assert.throws(()=>inspectBlob("src/ok.js",bytes(value)));
  inspectBlob("js/diagnostics.js",bytes("const token = tokenAddress;"));
});
