import { integratedOrigin, websiteOrigin } from "./bridge.mjs";
import { runWebsiteWorker } from "./controller.mjs";
import { openLocalSite, openTrialSite } from "./site.mjs";
import { gunzipSync } from "node:zlib";
import html from "./index.html";
import script from "./status.js.txt";
import style from "../help/compact.css";
import logo from "../../images/pin_hive_logo_128.png";

// The launcher pins the bundle and supplies an inherited control channel before any listener opens.
const version = process.argv[2];
if (process.argv.length !== 3 || process.argv[1] !== "website.cjs" || !/^[0-9]+\.[0-9]+\.[0-9]+$/.test(version) ||
    !process.permission || process.permission.has("child") || process.permission.has("fs.write") || process.stdin.isTTY || process.stdout.isTTY) {
  process.exit(1);
}
runWebsiteWorker({ version, async openSite(integrated) {
    if (integrated) {
      // The launcher verifies this bundle, including the embedded asset map, before opening any listener.
      const raw = gunzipSync(Buffer.from(PINHIVE_LOCAL_SITE, "base64"), { maxOutputLength: 3_000_000 });
      const entries = new Map(JSON.parse(raw).map(([route, mime, value]) => [route, [mime, Buffer.from(value, "base64")]]));
      return openLocalSite(entries, Number(new URL(integratedOrigin).port), true);
    } else {
      return openTrialSite({ html, script, style, logo: Buffer.from(logo.split(",")[1], "base64") });
    }
} });
