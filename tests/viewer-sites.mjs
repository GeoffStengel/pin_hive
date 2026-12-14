import { block, parent, archive, website } from "./viewer-fixture.mjs";

/* START: Synthetic website shapes. No live site or publisher data. */
export async function exampleSite(project) {
  if (!["MOOP", "PinHive"].includes(project)) throw Error("Unknown example");
  const { image } = await website();
  const name = project + " · Offline example";
  const sheet = await block("h1 { color: #507866 } body { background:url(https://asset.invalid/a) }");
  const script = await block('document.body.textContent = "Dynamic content"; window.ethereum.request({method:"eth_requestAccounts"});');
  const docs = await block("<!doctype html><h1>Getting started</h1><p>Read the local guide.</p>");
  const readme = await block("Synthetic site for " + project + ". This is a test fixture.");
  const assets = await parent([["app.js", script], ["icon.png", image], ["style.css", sheet]]);
  const guide = await parent([["index.html", docs]]);
  const content = project === "MOOP" ?
    '<div id="app"></div><noscript>This example needs JavaScript.</noscript>' :
    '<main><h1 style="text-align:center;color:#507866">PinHive</h1><p>Community preservation</p>' +
    '<a href="./guide/">Start</a><form action="https://form.invalid/"><input autofocus></form></main>';
  const html = await block('<!doctype html><html><head><title>' + name + '</title>' +
    '<link rel="stylesheet" href="assets/style.css"><meta http-equiv="refresh" content="0;url=https://redirect.invalid/">' +
    '</head><body><img src="assets/icon.png">' + content + '<script src="assets/app.js"></script>' +
    '<script>fetch("https://script.invalid/")</script></body></html>');
  const root = await parent([["README.txt", readme], ["assets", assets], ["guide", guide], ["index.html", html]]);
  return { root, car: archive(root, assets, guide, html, readme, image, script, sheet, docs) };
}
/* END: Synthetic website shapes. No live site or publisher data. */
