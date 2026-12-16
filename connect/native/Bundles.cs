using System;
using System.Diagnostics;
using System.IO;

/* START: Load only the verified worker and bundled runtime */
sealed class Bundles : IDisposable {
  // Defense in depth for the pinned workers. Path authorization at the
  // daemon cannot distinguish the export options. Never pass through
  // socketPath, lookup, connection factories or additional request options.
  const string Reads = @"version|id\?offline=true&timeout=2s|stats\/bw\?poll=false&timeout=2s|pin\/ls\?type=(?:recursive|direct)&offline=true&stream=false&timeout=2s|repo\/stat\?size-only=true&timeout=2s";
  const string Request =
    "request:(o,f)=>{if(o.host!=='127.0.0.1'||o.port!==5001||o.family!==4||o.agent!==false||o.method!=='POST'||" +
    "o.maxHeaderSize!==8192||Object.keys(o).sort().join()!=='agent,family,headers,host,maxHeaderSize,method,path,port,signal'||" +
    @"typeof o.path!=='string'||!/^\/api\/v0\/(?:";
  const string SendRequest = @")(?![\s\S])/.test(o.path))throw Error('Scope');return h.request(o,f)}";
  // After reading the locked bundle there is no remaining filesystem work.
  // Refuse any launch that retained file, subprocess or worker capabilities.
  const string SealWorker =
    "process.permission.drop('fs.read');" +
    "if(['fs.read','fs.write','child','worker'].some(p=>process.permission.has(p))||" +
    "process.permission.has('fs.read',process.argv[1]))process.exit(73);";
  // Hash the same bounded buffer that is compiled. The worker can import only the observer's built-ins.
  const string Bootstrap =
    "const fs=require('node:fs'),file=process.argv.pop(),fd=fs.openSync('observer.cjs','r'),size=fs.fstatSync(fd).size;" +
    "if(size<1||size>1048576)process.exit(71);const data=Buffer.alloc(size);" +
    "if(fs.readSync(fd,data)!==size)process.exit(71);fs.closeSync(fd);" +
    "if(require('node:crypto').createHash('sha256').update(data).digest('hex').toUpperCase()!==file)process.exit(72);" +
    SealWorker +
    "globalThis.fetch=globalThis.WebSocket=undefined;" +
    "require('node:vm').compileFunction(data.toString('utf8'),['require'],{filename:'observer.cjs'})(name=>{" +
      "if(name==='node:http'){const h=require(name);return {"+Request+Reads+SendRequest+"}}" +
      "if(!['node:crypto','node:timers/promises'].includes(name))throw Error('Unexpected module');return require(name)})";
  const string Flags = "--no-addons --no-global-search-paths --disable-proto=throw --input-type=commonjs --permission --allow-net --allow-fs-read=observer.cjs";
#if WEBSITE_TRIAL
  // A distinct locked entry. The ordinary website retains its outbound ban.
  const string OperationalBootstrap =
    "const expected=process.argv.pop(),fs=require('node:fs'),fd=fs.openSync('operations.cjs','r'),size=fs.fstatSync(fd).size;" +
    "if(size<1||size>2097152)process.exit(71);const data=Buffer.alloc(size);" +
    "if(fs.readSync(fd,data)!==size)process.exit(71);fs.closeSync(fd);" +
    "if(require('node:crypto').createHash('sha256').update(data).digest('hex').toUpperCase()!==expected)process.exit(72);" +
    SealWorker +
    "Object.defineProperty(require('node:net').Socket.prototype,'connect',{value:()=>{throw Error('Outbound disabled')},configurable:false,writable:false});" +
    "globalThis.fetch=globalThis.WebSocket=undefined;" +
    "require('node:vm').compileFunction(data.toString('utf8'),['require'],{filename:'operations.cjs'})(name=>{" +
      "if(name==='node:http')return {createServer:require(name).createServer};" +
      "if(['node:crypto','node:events','node:zlib','node:stream','node:timers/promises'].includes(name))return require(name);throw Error('Unexpected module')})";
  const string WebsiteBootstrap =
    "const expected=process.argv.pop(),fs=require('node:fs'),fd=fs.openSync('website.cjs','r'),size=fs.fstatSync(fd).size;" +
    "if(size<1||size>1048576)process.exit(71);const data=Buffer.alloc(size);" +
    "if(fs.readSync(fd,data)!==size)process.exit(71);fs.closeSync(fd);" +
    "if(require('node:crypto').createHash('sha256').update(data).digest('hex').toUpperCase()!==expected)process.exit(72);" +
    SealWorker +
    "Object.defineProperty(require('node:net').Socket.prototype,'connect',{value:()=>{throw Error('Outbound disabled')},configurable:false,writable:false});" +
    "globalThis.fetch=globalThis.WebSocket=undefined;" +
    "require('node:vm').compileFunction(data.toString('utf8'),['require'],{filename:'website.cjs'})(name=>{" +
      "if(name==='node:http')return {createServer:require(name).createServer};" +
      "if(name==='node:crypto'||name==='node:events'||name==='node:zlib')return require(name);throw Error('Unexpected module')})";
#endif
  readonly FileStream runtime, source;
  internal readonly ProcessStartInfo Info;

  internal Bundles(bool website=false,bool ownerReads=false,bool verifyCar=false){
    string directory=LocalWindow.EngineDirectory;
    string executable=Path.Combine(directory,@"runtime\node.exe");
    string file="observer.cjs",expected=BuildIdentity.Observer,bootstrap=Bootstrap,flags=Flags,arguments=file;
    if(ownerReads){
      if(website)throw new InvalidDataException();
      flags=Flags.Replace(" --allow-net "," ");
      bootstrap="if(process.permission.has('net'))process.exit(73);"+bootstrap;
    }
#if WEBSITE_TRIAL
    if(website){
      file="website.cjs";expected=BuildIdentity.Website;bootstrap=WebsiteBootstrap;
      if(BuildIdentity.Operational){
        file="operations.cjs";expected=BuildIdentity.Operations;bootstrap=OperationalBootstrap;
      }
      flags=Flags.Replace("observer.cjs",file);arguments=file+" "+BuildIdentity.Version;
    }
#endif
    if(verifyCar){
      if(file!="operations.cjs")throw new InvalidDataException();
      flags=flags.Replace(" --allow-net "," ");
      arguments+=" verify-car";
    }
    try {
      runtime=Observation.LockVerified(executable,BuildIdentity.Runtime);
      source=Observation.LockVerified(Path.Combine(directory,file),expected);
      // A placeholder preserves the observer's exact two-entry argv after the digest is consumed.
      Info=new ProcessStartInfo(executable,flags+" --eval \""+bootstrap+"\" "+arguments+" "+expected) {
        UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=directory,
        RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true
      };
      Info.EnvironmentVariables.Clear();
      Info.EnvironmentVariables["SystemRoot"]=Environment.GetFolderPath(Environment.SpecialFolder.Windows);
    } catch (Exception error) {
      Dispose();
      if(error is InvalidDataException||error is UnauthorizedAccessException)
        throw new IOException("The observer files could not be verified.",error);
      throw;
    }
  }

  public void Dispose(){
    if(source!=null)source.Dispose();
    if(runtime!=null)runtime.Dispose();
  }
}
/* END: Load only the verified worker and bundled runtime */
