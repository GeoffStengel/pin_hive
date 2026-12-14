// Build the guest-only dependency set. Never resolve or install a tool over the network.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const binary = new URL("node_modules/@esbuild/win32-x64/esbuild.exe", root);
const target = new URL("js/vendor/verification.js", root);
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
if (process.argv.length !== 3 || !["--create", "--check"].includes(process.argv[2])) {
  throw Error("Choose --create for a new output or --check for an existing bundle.");
}
if (hash(await readFile(binary)) !== "c7bee37877d0aa6a046e52783fa0a2cf1a9ce5579d68bb3083bda99d4bff18ef") {
  throw Error("Review the installed esbuild 0.28.2 binary against the locked package.");
}
const output = execFileSync(fileURLToPath(binary), [
  "--bundle", "--minify", "--format=esm", "--target=es2022", "--legal-comments=inline",
  "--banner:js=/*! Pinned browser dependencies. See LICENSES.txt and package-lock.json. */"
], {
  cwd: root, windowsHide: true, timeout: 15000, maxBuffer: 512 * 1024,
  input: `export { TypedDataEncoder, getAddress, verifyTypedData } from "ethers";
          export { CID, bases, digest } from "multiformats/basics";`
});
if (/BrowserProvider|eth_sign|eth_requestAccounts|eth_accounts|eip6963:|personal_sign/.test(output)) {
  throw Error("Unexpected provider support in the verification bundle.");
}
if (process.argv[2] === "--create") await writeFile(target, output, { flag: "wx" });
if (!output.equals(await readFile(target))) throw Error("Verification bundle differs.");
console.log("Verification bundle", output.length, hash(output));
