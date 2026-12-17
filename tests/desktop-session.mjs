// Run only after verifying Desktop, the Connect window, protection and free
// loopback ports. The operator owns all prompts and quits Desktop from its tray.
import {qualifiedKubo,disposableEnvironment} from "../connect/pinning/disposable.mjs";
import {nestedGraph} from "../connect/pinning/graph.mjs";
import {execFileSync,spawn} from "node:child_process";
import {join,dirname,resolve} from "node:path";
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,realpathSync,existsSync} from "node:fs";
import {build,check,hash,regular} from "../tools/portable-zip.mjs";
check(process.argv.length===3 && process.argv[2]==="--offline-desktop");
const kubo=await qualifiedKubo();
const dir=resolve(dirname(kubo),"../../../../.."),desktop=join(dir,"IPFS Desktop.exe");
check(hash(readFileSync(desktop))==="890c9f6d6ab3179325ccfaac28ea5a6c920b26b94a7b01a86f6c6a9b3ac30144");
check(hash(await regular(join(dir,"resources/app.asar"),512*1024*1024))==="fa112f1a3bf189f1f8110432f43c389c94216506a06ce435d7846ee4f2f1418c");
const root=mkdtempSync(join(build,"desktop-"));
check(realpathSync(root)===root);
const env=disposableEnvironment(root);
const data=join(root,"data"),repo=env.IPFS_PATH;
mkdirSync(data);
function run(args,input){
  check(!existsSync(join(repo,"api")));
  return execFileSync(kubo,["--offline","--repo-dir="+repo,...args],
    {env,cwd:root,windowsHide:true,timeout:12000,input,maxBuffer:32768,stdio:["pipe","pipe","pipe"]}).toString().trim();
}
run(["init","--empty-repo=true","--profile=autoconf-off"]);
const path=join(repo,"config"),cfg=JSON.parse(readFileSync(path));
check(cfg.AutoConf.Enabled===false);
Object.assign(cfg,{
  Addresses:{API:"/ip4/127.0.0.1/tcp/5001",Gateway:"/ip4/127.0.0.1/tcp/18080",Swarm:[]},
  Bootstrap:[],Peering:{Peers:[]},Routing:{Type:"none"},Discovery:{MDNS:{Enabled:false}},
  AutoTLS:{Enabled:false},AutoNAT:{ServiceMode:"disabled"},Provide:{Enabled:false},
  Swarm:{DisableNatPortMap:true,EnableHolePunching:false,RelayClient:{Enabled:false},RelayService:{Enabled:false},
    Transports:{Network:{TCP:true,Websocket:false,QUIC:false,WebTransport:false,WebRTCDirect:false}}}
});
writeFileSync(path,JSON.stringify(cfg));
const peer=run(["id","--format=<id>"]);
check(peer===cfg.Identity.PeerID);
const graph=await nestedGraph();
for(const part of graph.blocks)
  check(run(["block","put","--cid-codec="+part.codec,"--mhtype=sha2-256","--pin=false"],part.bytes)===part.cid.toString());
check(!run(["pin","ls","-q","--type=recursive"]).includes(graph.cid));
writeFileSync(join(data,"config.json"),JSON.stringify({ipfsConfig:{path:repo,flags:["--agent-version-suffix=desktop","--offline"]},
  daemonConfigRevision:8,automaticGC:false,disableAutoUpdate:true,openWebUIAtLaunch:true,language:"en"}),{flag:"wx"});
const child=spawn(desktop,["--user-data-dir="+data],{env:{...env,NODE_ENV:"development",IPFS_CHECK_FOR_UPDATES:"false",
  Path:join(env.SystemRoot,"System32")},cwd:root,stdio:"ignore",windowsHide:false});
console.log({folder:root.slice(build.length+1),desktop:child.pid,peer,fingerprint:hash(peer),fixture:graph.cid});
child.once("exit",code=>console.log({desktopExit:code}));
