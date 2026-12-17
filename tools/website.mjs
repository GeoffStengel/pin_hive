// Only explicit preparation or rollback writes a site.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { realpath } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { primary } from "./release.mjs";
import { staticSite, committedSite, verifyDevelopment, verifyGitSnapshot, verifyPagesWorktree, verifyStaticFiles } from "./pages.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const target = resolve(root, "../pinhive-pages");
const hash = (data, algo = "sha256") => createHash(algo).update(data).digest("hex");
const git = (cwd, ...args) => execFileSync("git", ["--no-optional-locks","--no-replace-objects",
  "--no-lazy-fetch", ...args], {cwd, encoding:"utf8", stdio:["ignore","pipe","ignore"]});
const requireMatch = ok => { if (!ok) throw Error("Unexpected checkout, index or release. Review both directories before continuing."); };

export function inventory(files) {
  const rows = [...files.keys()].sort().map(name => {
    const body = files.get(name);
    const oid = hash(Buffer.concat([Buffer.from("blob " + body.length + "\0"),body]), "sha1");
    return {name, oid, sha256: hash(body)};
  });
  return {
    tree: hash(rows.map(x => x.sha256 + "  " + x.name + "\n").join("")),
    layout: hash(JSON.stringify(rows.map(x => [x.name,x.oid]))),
    snapshot: rows.map(x => "100644 blob " + x.oid + "\t" + x.name + "\0").join("")
  };
}

async function review() {
  const { preparePagesReview } = await import("./pages-static.mjs");
  const site = await preparePagesReview(primary);
  const files = new Map(site.files).set("CNAME",Buffer.from("pinhive.xyz")).set(".nojekyll",Buffer.alloc(0));
  const {tree,layout} = inventory(files);
  console.log({profile:site.profile, files:files.size, bytes:site.bytes, tree, layout,
    manifestBytes:Buffer.byteLength(site.manifest), manifest:site.sha256, revision:site.revision});
  console.log("Review only. No worktree changes.");
}

async function main([mode, ...extra]) {
  requireMatch(!extra.length && ["Prepare","Review","Rollback","Check"].includes(mode) &&
    await realpath(process.cwd()) === await realpath(root) &&
    !Object.keys(process.env).some(key => /^GIT_(DIR|COMMON_DIR|WORK_TREE|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|GRAFT_FILE|SHALLOW_FILE)$/i.test(key)));
  if (mode === "Review") return review();
  const checking = mode === "Check";
  await verifyDevelopment(root, undefined, true);
  const state = await verifyPagesWorktree(root, target);
  requireMatch(state.head && state.format === "sha1" && (checking || state.head === state.remote));
  const current = await staticSite(root, "current");
  const rollback = mode === "Rollback" ? await staticSite(root, "rollback") : committedSite(root);
  function identify(snapshot, staged = false) {
    try {
      verifyGitSnapshot(snapshot, current, state.format, staged);
      return "current";
    } catch {
      verifyGitSnapshot(snapshot, rollback, state.format, staged);
      return "rollback";
    }
  }
  function baseline() {
    requireMatch(state.head === git(target, "rev-parse", "HEAD").trim());
    return {
      head: identify(git(target, "ls-tree", "-rz", state.head)),
      index: identify(git(target, "ls-files", "--stage", "-z"), true)
    };
  }
  const before = baseline();
  let variant = mode === "Rollback" ? "rollback" : "current";
  if (checking) {
    try { await verifyStaticFiles(target, current); }
    catch { await verifyStaticFiles(target, rollback); variant = "rollback"; }
  } else {
    requireMatch(before.head === before.index);
    // Allow a second invocation to review an already prepared site.
    const activating = variant === "current" && current.get("index.html").includes('id="installer-file"');
    let needsUpdate = false;
    if (before.head !== variant) {
      try { await verifyStaticFiles(target, variant === "current" ? current : rollback); }
      catch { needsUpdate = true; }
    }
    if (needsUpdate && (activating || !git(target, "status", "--porcelain=v1", "--untracked-files=all"))) {
      execFileSync(process.execPath, ["tools/pages.mjs", "static", "prepare", variant, target], {cwd:root, stdio:"inherit"});
    }
  }
  const site = variant === "current" ? current : rollback;
  await verifyStaticFiles(target, site);
  const after = baseline();
  requireMatch(after.head === before.head && after.index === before.index);
  await verifyDevelopment(root, undefined, true);
  if (checking) requireMatch(variant === "current" && (before.index === before.head || before.index === variant));
  console.log({...after, worktree:variant, tree:inventory(site).tree, files:site.size});
  console.log(checking ? "Verified Pages contents. No files changed." :
    "Verified. Review the gh-pages changes. No Git staging, commit or push was performed.");
}
if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
