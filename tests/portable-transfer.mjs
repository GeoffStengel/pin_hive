// Operator-invoked local transfer of the actual private ZIP. No Internet origin.
import {createServer} from "node:http";
import {once} from "node:events";
import {join} from "node:path";
import {mkdir,rename} from "node:fs/promises";
import {chromium} from "playwright-core";
import {build,candidate,hash,regular,check} from "../tools/portable-zip.mjs";
check(process.argv.length===3 && process.argv[2]==="--edge-loopback");
const dir=join(build,candidate.version);
const name="PinHive-Connect-"+candidate.version+"-private-portable-win-x64.zip";
const file=await regular(join(dir,name));
check(hash(file)==="bfbbe1ae14f4fae2148f06b8b47bd01393b2eda9e4250191f0a6fde7635c0db7");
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
