// Operator-invoked local transfer of the actual candidate ZIP. No Internet origin.
import {createServer} from "node:http";
import {once} from "node:events";
import {join} from "node:path";
import {mkdir,rename} from "node:fs/promises";
import {chromium} from "playwright-core";
import {build,comparedZip,hash,regular,check} from "../tools/portable-zip.mjs";
check(process.argv.length===3 && process.argv[2]==="--edge-loopback");
const release=join(build,"../../release");
const policy=JSON.parse(await regular(join(release,"portable-policy.json"),16384));
const {zip,sha256}=await comparedZip(join(build,"qualified"),policy);
const dir=join(build,"qualified",policy.version);
const name="PinHive-Connect-"+policy.version+"-portable-win-x64.zip";
const file=await regular(join(release,name));
check(file.equals(zip) && hash(file)===sha256 && sha256===policy.archiveSha256);
const destination=join(dir,"Edge transfer");
await mkdir(destination);
let host;
const server=createServer((req,res)=>{
  if(req.headers.host!==host || req.method!=="GET" || req.socket.remoteAddress!=="127.0.0.1")
    return res.writeHead(403).end();
  if(req.url==="/")return res.writeHead(200,{"Content-Type":"text/html","Content-Security-Policy":"default-src 'none'"})
    .end('<a href="/'+name+'">Download test ZIP</a>');
  if(req.url!=="/"+name)return res.writeHead(404).end();
  res.writeHead(200,{"Content-Type":"application/zip","Content-Disposition":'attachment; filename="'+name+'"',
    "Content-Length":file.length,"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}).end(file);
});
server.listen(0,"127.0.0.1");
await once(server,"listening");
host="127.0.0.1:"+server.address().port;
let browser;
try {
  browser=await chromium.launch({channel:"msedge",chromiumSandbox:true,downloadsPath:destination,
    ignoreDefaultArgs:["--disable-client-side-phishing-detection","--safebrowsing-disable-auto-update"]});
  const page=await browser.newPage({serviceWorkers:"block"});
  await page.goto("http://"+host+"/");
  const pending=page.waitForEvent("download",{timeout:15000});
  await page.getByRole("link").click();
  const item=await pending;
  check(item.suggestedFilename()===name && !await item.failure());
  // Rename the original browser file on the same volume, preserving any streams.
  const original=await item.path();
  check((await regular(original)).equals(file));
  await rename(original,join(destination,name));
  console.log("Real Edge loopback download matched",file.length,hash(file));
}finally{
  await browser?.close();
  server.closeAllConnections();server.close();
}
