import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { deflateSync } from "node:zlib";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { inspectBlob, checkPublication, setupPlan } from "../tools/publication-hooks.mjs";

/* START: Standalone synthetic Git object and index fixtures */
// Write minimal test data directly under a new temp directory. No Git mutation
// commands, remote connections, checkout, user index or installed hooks.
const url = "https://github.com/GeoffStengel/pin_hive.git";
const sha = b => createHash("sha1").update(b).digest();
const bytes = value => Buffer.from(value);
const secret = "ghp" + "_" + randomBytes(20).toString("hex");
const file = fileURLToPath(new URL("../tools/publication-hooks.mjs", import.meta.url));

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
  const request = (head, branch = "master") => bytes("refs/heads/master " + head + " refs/heads/" + branch + " " + base + "\n");
  const push = async (head, data = request(head), target = url) => {
    await put("refs/heads/master",head+"\n");
    return checkPublication(root,"pre-push",["origin", target],data);
  };
  const run = (env = {}) => spawnSync(process.execPath, [file,"pre-commit"], {
    cwd:root, encoding:"utf8", env:{...process.env,...env}, timeout:30000
  });
  return {root, common, config, put, base, index, revision, request, push, run};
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
  const check = () => checkPublication(root,"pre-commit");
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
  const {revision,base,push} = await repository(t);
  const bad = await revision(base, secret);
  await assert.rejects(push(await revision(bad,"safe")));
  await assert.rejects(push(await revision(base,"safe",secret)));
  const first = await revision(base,"ordinary text");
  await push(await revision(first,"next"));
});

test("publication rejects incorrect targets, missing tips, mixed updates, rewrites and unexpected configuration", async t => {
  const {base,revision,push,put,config,request} = await repository(t);
  const head = await revision(base,"next");
  await assert.rejects(push(head,request(head,"gh-pages")));
  await assert.rejects(push(head,request(head),"https://example.invalid/"));
  await assert.rejects(push(head,Buffer.alloc(0)));
  await assert.rejects(push(head,Buffer.concat([request(head),request(head)])));
  await assert.rejects(push(await revision("","different history")));
  await put("config",config+"[core]\n hooksPath = custom\n");
  await assert.rejects(push(head));
});

test("publication blocks Pages without a production decision even in a separate linked worktree", async t => {
  const {common,base,put,root} = await repository(t);
  const pages = await mkdtemp(join(tmpdir(),"linked pages "));
  t.after(()=>rm(pages,{recursive:true,force:true}));
  await put("refs/heads/gh-pages",base+"\n");
  await put("worktrees/pages/HEAD","ref: refs/heads/gh-pages\n");
  await put("worktrees/pages/commondir","../..\n");
  await put("worktrees/pages/gitdir",join(pages,".git")+"\n");
  await writeFile(join(pages,".git"),"gitdir: "+join(common,"worktrees/pages")+"\n");
  await assert.rejects(checkPublication(pages,"pre-commit"));
  await put("HEAD","ref: refs/heads/gh-pages\n");
  await assert.rejects(checkPublication(root,"pre-commit"));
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

test("publication setup is repeatable in a disposable folder and never replaces an unrelated hook", async t => {
  const {common,put} = await repository(t);
  const sources = new Map(["publication-hooks.mjs","release.mjs","pages.mjs","pages-distribution.mjs"].map(n=>[n,bytes("// fixture\n")]));
  assert.equal(await setupPlan(common,sources),6);
  assert.equal(await setupPlan(common,sources,true),0);
  assert.equal(await setupPlan(common,sources,true),0);
  await put("hooks/pre-push","unrelated");
  await assert.rejects(setupPlan(common,sources,true));
  assert.equal(await readFile(join(common,"hooks/pre-push"),"utf8"),"unrelated");
});

test("installed copies in a disposable repository enforce pre-commit and pre-push without exposing matched values", async t => {
  const runtime = createHash("sha256").update(await readFile(process.execPath)).digest("hex");
  if (runtime !== "0f5adbd4ce3862a1e2105a32f0eeef8343ce57292547ca2e41b2f82ffb86dc73")
    return t.skip("Needs the approved local hook runtime");
  const { common, root, index, base, request, revision, put } = await repository(t);
  const sources = new Map();
  for (const name of ["publication-hooks.mjs", "release.mjs", "pages.mjs", "pages-distribution.mjs"])
    sources.set(name, await readFile(new URL("../tools/" + name, import.meta.url)));
  await setupPlan(common, sources, true);
  const run = (program, args, input) => {
    const result = spawnSync(program, args, {cwd: root, input, encoding:"utf8", timeout:30000});
    assert.equal((result.stdout + result.stderr).includes(secret),false);
    assert.ok(Number.isInteger(result.status));
    return result.status;
  };
  const commitCheck = () => run("git", ["hook","run","pre-commit"]);
  await index("app.js","modified");
  assert.equal(commitCheck(),0);
  await index("app.js",secret);
  assert.notEqual(commitCheck(),0);
  const bash = join(process.env.ProgramFiles, "Git", "bin", "bash.exe");
  for (const [text, allow] of [["safe revision",true],[secret,false]]) {
    const head = await revision(base,text);
    await put("refs/heads/master",head+"\n");
    assert.equal(run(bash, ["--noprofile","--norc",".git/hooks/pre-push","origin",url],request(head))===0,allow);
  }
  await index("app.js","ordinary");
  await put("hooks/pinhive-v1/pages-distribution.mjs","// changed");
  assert.notEqual(commitCheck(),0);
});
