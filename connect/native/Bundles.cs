using System;
using System.Diagnostics;
using System.IO;

/* START: Load only the verified worker and bundled runtime */
sealed class Bundles : IDisposable {
  // Hash the same bounded buffer that is compiled. The worker can import only the observer's built-ins.
  const string Bootstrap =
    "const fs=require('node:fs'),file=process.argv.pop(),fd=fs.openSync('observer.cjs','r'),size=fs.fstatSync(fd).size;" +
    "if(size<1||size>1048576)process.exit(71);const data=Buffer.alloc(size);" +
    "if(fs.readSync(fd,data)!==size)process.exit(71);fs.closeSync(fd);" +
    "if(require('node:crypto').createHash('sha256').update(data).digest('hex').toUpperCase()!==file)process.exit(72);" +
    "globalThis.fetch=globalThis.WebSocket=undefined;" +
    "require('node:vm').compileFunction(data.toString('utf8'),['require'],{filename:'observer.cjs'})(name=>{" +
      "if(!['node:http','node:crypto','node:timers/promises'].includes(name))throw Error('Unexpected module');return require(name)})";
  const string Flags = "--no-addons --no-global-search-paths --disable-proto=throw --input-type=commonjs --permission --allow-net --allow-fs-read=observer.cjs";
#if WEBSITE_TRIAL
  // A distinct locked entry. The ordinary website retains its outbound ban.
  const string OperationalBootstrap =
    "const expected=process.argv.pop(),fs=require('node:fs'),fd=fs.openSync('operations.cjs','r'),size=fs.fstatSync(fd).size;" +
    "if(size<1||size>2097152)process.exit(71);const data=Buffer.alloc(size);" +
    "if(fs.readSync(fd,data)!==size)process.exit(71);fs.closeSync(fd);" +
    "if(require('node:crypto').createHash('sha256').update(data).digest('hex').toUpperCase()!==expected)process.exit(72);" +
    "globalThis.fetch=globalThis.WebSocket=undefined;" +
    "require('node:vm').compileFunction(data.toString('utf8'),['require'],{filename:'operations.cjs'})(name=>{" +
      "if(name==='node:http'){const h=require(name);return {createServer:h.createServer,request:(o,f)=>{" +
      "if(o.host!=='127.0.0.1'||o.port!==5001||o.family!==4||o.agent!==false||o.method!=='POST'||!o.path.startsWith('/api/v0/'))throw Error('Scope');" +
      "return h.request(o,f)}}}" +
      "if(['node:crypto','node:events','node:zlib','node:stream','node:timers/promises'].includes(name))return require(name);throw Error('Unexpected module')})";
  const string WebsiteBootstrap =
    "const expected=process.argv.pop(),fs=require('node:fs'),fd=fs.openSync('website.cjs','r'),size=fs.fstatSync(fd).size;" +
    "if(size<1||size>1048576)process.exit(71);const data=Buffer.alloc(size);" +
    "if(fs.readSync(fd,data)!==size)process.exit(71);fs.closeSync(fd);" +
    "if(require('node:crypto').createHash('sha256').update(data).digest('hex').toUpperCase()!==expected)process.exit(72);" +
    "Object.defineProperty(require('node:net').Socket.prototype,'connect',{value:()=>{throw Error('Outbound disabled')},configurable:false,writable:false});" +
    "globalThis.fetch=globalThis.WebSocket=undefined;" +
    "require('node:vm').compileFunction(data.toString('utf8'),['require'],{filename:'website.cjs'})(name=>{" +
      "if(name==='node:http')return {createServer:require(name).createServer};" +
      "if(name==='node:crypto'||name==='node:events'||name==='node:zlib')return require(name);throw Error('Unexpected module')})";
#endif
  readonly FileStream runtime, source;
  internal readonly ProcessStartInfo Info;

  internal Bundles():this(false){}
#if WEBSITE_TRIAL
  internal
#endif
  Bundles(bool website){
    string directory=LocalWindow.EngineDirectory;
    string executable=Path.Combine(directory,@"runtime\node.exe");
    string file="observer.cjs",expected=BuildIdentity.Observer,bootstrap=Bootstrap,flags=Flags,arguments=file;
#if WEBSITE_TRIAL
    if(website){
      file="website.cjs";expected=BuildIdentity.Website;bootstrap=WebsiteBootstrap;
      if(BuildIdentity.Operational){
        file="operations.cjs";expected=BuildIdentity.Operations;bootstrap=OperationalBootstrap;
      }
      flags=Flags.Replace("observer.cjs",file);arguments=file+" "+BuildIdentity.Version;
    }
#endif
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
