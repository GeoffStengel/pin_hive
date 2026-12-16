// Source checks only. Never start a site, node, bridge, native app or package build.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const cwd = fileURLToPath(new URL("../", import.meta.url));
const edge = process.argv[2] === "--edge";
const pages = process.argv[2] === "--pages-review";
if (process.argv.length !== (edge || pages ? 3 : 2) || Object.keys(process.env).some(k =>
  /^(?:NODE_OPTIONS|NODE_PATH|PWDEBUG|PINHIVE_(?:PUBLICATION_FILE|BROWSER|LOOPBACK_FIXTURE|RETAINED_SIGNING|TEST_.*|CONNECT_TEST_BUILD))$/i.test(k) && process.env[k]))
  throw Error("Check arguments and runtime overrides");

// Compare the primary release with the last pinned primary without writing either
// tree. These values are review evidence only. The hooks decide what can ship.
if (pages) {
  const { createHash } = await import("node:crypto");
  const { preparePagesReview } = await import("./pages-static.mjs");
  const { readPagesCandidate } = await import("./pages-distribution.mjs");
  const hash = data => createHash("sha256").update(data).digest("hex");
  function describe({ manifest, files }) {
    const { version, profile, revision, hosting } = JSON.parse(manifest);
    const paths = [...files.keys()].sort();
    const tree = new Map(files).set("CNAME", Buffer.from("pinhive.xyz")).set(".nojekyll", Buffer.alloc(0));
    const sorted = [...tree.keys()].sort();
    const inventory = sorted.map(path => hash(tree.get(path)) + "  " + path + "\n").join("");
    const blobs = sorted.map(path => {
      const data = tree.get(path);
      return [path, createHash("sha1").update("blob " + data.length + "\0").update(data).digest("hex")];
    });
    return { version, profile, revision, hosting, assets: paths.length,
      bytes: paths.reduce((total, path) => total + files.get(path).length, 0),
      manifest: hash(manifest), tree: hash(inventory), layout: hash(JSON.stringify(blobs)) };
  }
  const retained = describe(await readPagesCandidate(undefined, "wallet-enabled", "0.9.38"));
  const candidate = describe(await preparePagesReview("wallet-enabled"));
  console.log(JSON.stringify({ publicationApproved: false, retained, candidate }, null, 2));
} else {
  qualify();
}

function qualify() {
const total = { passed: 0, failed: 0, skipped: 0, blocked: 0 };
function group(label, files, args = [], gate) {
  const result = spawnSync(process.execPath, ["--test", "--test-reporter=tap", "--test-concurrency=1",
    ...args, ...files], { cwd, env: { ...process.env, PINHIVE_PREVIEW_ONLY: "1" },
    encoding: "utf8", timeout: 600000, maxBuffer: 8 * 1024 ** 2 });
  const output = result.stdout ?? "";
  const count = name => Number(output.match(new RegExp("^# " + name + " (\\d+)$", "m"))?.[1]);
  const passed = count("pass"), failed = count("fail"), skipped = count("skipped");
  if (result.error || ![0, 1].includes(result.status) || !count("tests") ||
      count("tests") !== passed + failed + skipped || Boolean(result.status) !== Boolean(failed)) {
    console.error(label, "FAILED incomplete or inconsistent test run");
    total.failed++;
    return;
  }
  // Only separately selected, single-case historical gates can be blocked.
  const blocked = gate && failed === 1 && count("tests") === 1 && gate.test(output) ? 1 : 0;
  total.passed += passed;
  total.failed += failed - blocked;
  total.skipped += skipped;
  total.blocked += blocked;
  console.log(label, "passed", passed, "failed", failed - blocked, "skipped", skipped, "blocked", blocked);
  // No assertion bodies, operator paths, credentials or captured responses.
  for (const [, index, name] of output.matchAll(/^not ok (\d+) - (.*)$/gm)) {
    const file = files.length === 1 ? files[0] : label;
    console.log(blocked ? "BLOCKED" : "FAILED", index, file ?? label, name.split(" ").slice(0, 6).join(" "));
  }
}

const tests = names => names.split(" ").map(name => "tests/" + name + ".test.mjs");
const connect = names => names.split(" ").map(name => "connect/tests/" + name + ".mjs");
const omit = pattern => ["--test-skip-pattern=^(?:" + pattern + ")"];
const only = pattern => ["--test-name-pattern=^(?:" + pattern + ")"];
if (edge) {
  const ready = () => process.platform === "win32" && spawnSync(join(process.env.ProgramFiles, "Git/bin/bash.exe"),
    ["tools/preview.sh", "check"], { cwd, timeout: 30000 }).status === 0;
  if (!ready()) {
    console.error("BLOCKED Edge preflight. Close IPFS normally and check runtime and protection.");
    total.blocked++;
  } else {
    group("Edge", tests("browser public-candidate"), omit("imports the downloaded live publication|Edge pairs inline"));
    if (!ready()) {
      throw Error("Edge postflight failed. Check protection and running processes.");
    }
  }
} else console.log("Source mode. Edge excluded. Use bash tools/preview.sh qualify for guarded Edge coverage.");
group("Application", tests("requests community diagnostics bandwidth-accounting node-activity viewer"));
group("Founding", tests("founding"), omit("static and combined startup|the development API requires"));
group("Connect", connect("archive readings https-trial"));
group("Recovery", connect("pinning"), only([
  "large site has", "witnessed site receipt", "pin pilot stays", "one page proof", "declined, expired",
  "reject overflow", "lost acknowledgment", "readback rejects", "reconciliation refuses", "expiry after",
  "offline readback", "receipt loss", "unavailable reopen", "coordinator excludes", "restart rejects",
  "orphaned confirmation", "late native output", "an unprotected journal", "an unresponsive commit",
  "normal package inputs", "fresh coordinator", "a host-held prefix", "retained unresolved", "stopped lifecycle",
  "fixed directory", "only transient Kubo", "a vanished FlatFS", "bounded sibling", "scratch budget",
  "observation and dispatch", "unexpected journal", "partial directory", "single-CID", "loss of a complete",
  "altered confirmation"
].join("|")));
group("Website source", connect("website development-status status-bridge"),
  only("retained website schema|an opener, frame|launch diagnostics"));
group("Release", tests("release pages"), omit("the release allowlist excludes|Pages uses only"));
group("Publication", tests("publication-hooks"));
group("Distribution", tests("distribution"), omit("distribution packet matches"));
group("Packaging", connect("release-record"), omit("private package pins"));
group("Windows approval", connect("release-record"), only("private package pins"),
  /error: ['"]?Unreviewed Connect source inputs['"]?\s*$/m);
group("Retained distribution packet", tests("distribution"), only("distribution packet matches"),
  /The selected release differs from the current public source|No reviewed website manifest for this version|ENOENT[^\n]*[\\/]release[\\/]/);

console.log("Excluded: native, listener, live, release generation and installation cases.");
console.log("Offline totals", total);
process.exitCode = total.failed ? 1 : total.blocked || total.skipped ? 2 : 0;
}
