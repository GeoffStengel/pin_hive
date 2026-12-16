import { build } from "esbuild";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const outputDirectory = "js/vendor";
await mkdir(outputDirectory, { recursive: true });

if (process.argv.length > 2 && (process.argv.length !== 3 || process.argv[2] !== "--notices-only"))
  throw Error("Unexpected vendor build option");
if (process.argv.length === 2) await build({
  stdin: {
    contents: `
      export { BrowserProvider, TypedDataEncoder, getAddress, verifyTypedData } from "ethers";
      export { CID, bases, digest } from "multiformats/basics";
    `,
    resolveDir: "."
  },
  bundle: true,
  minify: true,
  format: "esm",
  target: "es2022",
  outfile: `${outputDirectory}/ethereum-and-cid.js`,
  banner: { js: "/*! Pinned browser dependencies. See LICENSES.txt and package-lock.json. */" },
  legalComments: "inline"
});

const { packages } = JSON.parse(await readFile("package-lock.json", "utf8"));
const notices = [];
for (const [directory, metadata] of Object.entries(packages)) {
  if (!directory || metadata.dev) continue;
  const files = await readdir(directory);
  const license = files.find((file) => /^licen[sc]e(?:\.|$)/i.test(file));
  if (!license) throw new Error(`Missing license in ${directory}`);
  const name = directory.split("node_modules/").at(-1);
  notices.push(`${name} ${metadata.version}\n\n${await readFile(join(directory, license), "utf8")}`);
}
// The bundler can strip ordinary copyright comments from vendored source.
// Retain the original base-x lines and the complete MIT permission text.
const codec = await readFile("node_modules/multiformats/src/vendor/base-x.js", "utf8");
const credits = codec.split(/\r?\n/).slice(2, 6).map(line => line.replace(/^\/\/ /, ""));
if (!credits[0].includes("base-x contributors") || !credits[1].includes("Bitcoin Core developers") ||
    !credits[2].includes("MIT software license")) throw Error("Review nested base-x attribution");
const permission = (await readFile("LICENSE", "utf8")).replaceAll("\r\n", "\n").split("\n").slice(4).join("\n");
if (!permission.startsWith("Permission is hereby granted")) throw Error("Missing MIT terms");
notices.push(["base-x (vendored in multiformats)", "", ...credits, "", permission].join("\n"));
// Git source trees store the reviewed notices with LF, even when an installed license uses CRLF.
await writeFile(`${outputDirectory}/LICENSES.txt`, notices.join("\n\n---\n\n").replaceAll("\r\n", "\n"));
