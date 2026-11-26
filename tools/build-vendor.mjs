import { build } from "esbuild";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const outputDirectory = "js/vendor";
await mkdir(outputDirectory, { recursive: true });

await build({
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
await writeFile(`${outputDirectory}/LICENSES.txt`, notices.join("\n\n---\n\n"));
