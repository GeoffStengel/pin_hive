import { gunzipSync } from "node:zlib";
import { integratedOrigin } from "../website/bridge.mjs";
import { openLocalSite } from "../website/site.mjs";
import { runWebsiteWorker } from "../website/controller.mjs";
import { verifiedAssets } from "./operations.mjs";
import { windowsController } from "./windows-host.mjs";
import { APP_VERSION } from "../../js/config.js";

// This entry has no standalone CLI. Only the separately pinned owner can
// bind an approved identity or release credentials on the inherited pipe.
if (process.argv.length !== 3 || process.argv[1] !== "operations.cjs" || process.argv[2] !== APP_VERSION ||
    !process.permission || process.permission.has("child") || process.permission.has("fs.write") ||
    process.stdin.isTTY || process.stdout.isTTY) process.exit(1);
runWebsiteWorker({ version: APP_VERSION, createController: windowsController, async openSite() {
  const bytes = gunzipSync(Buffer.from(PINHIVE_LOCAL_SITE, "base64"), { maxOutputLength: 3000000 });
  const entries = new Map(JSON.parse(bytes).map(([path, mime, data]) => [path, [mime, Buffer.from(data, "base64")]]));
  return openLocalSite(verifiedAssets(entries, PINHIVE_ASSET_DIGEST), Number(new URL(integratedOrigin).port), true);
} });
