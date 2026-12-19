using System;
using System.Diagnostics;
using System.IO;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Globalization;
using System.Threading.Tasks;
using System.Text.RegularExpressions;

/* START: Local listener continuity without a command shell or privileged access */
static class Desktop {
  [DllImport("iphlpapi.dll")] static extern uint GetExtendedTcpTable(IntPtr buffer,ref int size,bool order,int family,int table,uint reserved);
  static readonly object gate=new object();
  static long generation,started;
  static int lastPid,lastPort;

  // The daemon's api file selects a candidate only. Never read config, scan
  // ports, follow a remote path or use a gateway as a second RPC candidate.
  internal static int ParseApi(string address){
    var match=Regex.Match(address,@"\A/ip4/127\.0\.0\.1/tcp/([1-9][0-9]{0,4})(?:\r?\n)?\z");
    int port;
    if(!match.Success||!int.TryParse(match.Groups[1].Value,NumberStyles.None,CultureInfo.InvariantCulture,out port)||
       port<=1024||port>65535)throw new Unavailable("rpc-address");
    return port;
  }
  static int ApiPort(){
    var root=Environment.GetEnvironmentVariable("IPFS_PATH");
    if(String.IsNullOrEmpty(root))root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),".ipfs");
    if(!Regex.IsMatch(root,@"\A[A-Za-z]:[\\/]")||root.IndexOf(':',2)>=0||
       new DriveInfo(root.Substring(0,3)).DriveType!=DriveType.Fixed)throw new Unavailable("rpc-path");
    var path=Path.Combine(Path.GetFullPath(root),"api");
    var parts=new System.Collections.Generic.Stack<string>();
    for(var part=path;part!=null;part=Path.GetDirectoryName(part))parts.Push(part);
    try{
      foreach(var part in parts)
        if((File.GetAttributes(part)&FileAttributes.ReparsePoint)!=0)throw new Unavailable("rpc-path");
      using(var file=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read)){
        if(file.Length<1||file.Length>64)throw new Unavailable("rpc-address");
        byte[] bytes=new byte[(int)file.Length];
        if(file.Read(bytes,0,bytes.Length)!=bytes.Length)throw new Unavailable("rpc-address");
        return ParseApi(System.Text.Encoding.ASCII.GetString(bytes));
      }
    }catch(FileNotFoundException){return 5001;}
    catch(DirectoryNotFoundException){return 5001;}
  }
  public static long Owner(){
    int pid,port;
    try{return RequireOwner(out pid,out port);}catch(Unavailable){return 0;}
  }
  internal static long RequireOwner(out int pid,out int port){
    lock(gate){
      string failure="rpc-inspect";
      try{
        var desktop=Process.GetProcessesByName("IPFS Desktop");
        foreach(var app in desktop)app.Dispose();
        if(desktop.Length==0)throw new Unavailable("offline");
        failure="rpc-path";
        port=ApiPort();
        failure="rpc-inspect";
        long ticks=Listener(port,out pid);
        // A port change, lost listener or new process invalidates prior grants,
        // even when the original address is subsequently restored.
        if(pid!=lastPid||port!=lastPort||ticks!=started){
          generation++;lastPid=pid;lastPort=port;started=ticks;
        }
        return generation;
      }catch(Unavailable){lastPid=0;throw;}
      catch{lastPid=0;throw new Unavailable(failure);}
    }
  }
  static long Listener(int port,out int pid){
    int count=0;
    foreach(var ep in IPGlobalProperties.GetIPGlobalProperties().GetActiveTcpListeners()){
      if(ep.Port!=port)continue;
      if(!ep.Address.Equals(System.Net.IPAddress.Loopback))throw new Unavailable("rpc-bind");
      count++;
    }
    if(count!=1)throw new Unavailable(count==0?"rpc-missing":"rpc-bind");
    // IPv4 TCP_TABLE_OWNER_PID_LISTENER. Rows contain the network-order port and local address.
    int size=0;
    if(GetExtendedTcpTable(IntPtr.Zero,ref size,false,2,3,0)!=122||size<4||size>1048576)throw new Unavailable("rpc-inspect");
    var table=Marshal.AllocHGlobal(size);
    try{
      if(GetExtendedTcpTable(table,ref size,false,2,3,0)!=0)throw new Unavailable("rpc-inspect");
      int rows=Marshal.ReadInt32(table);
      if(rows<1||rows>(size-4)/24)throw new Unavailable("rpc-inspect");
      for(int i=0;i<rows;i++){
        int offset=4+i*24;
        if(Marshal.ReadByte(table,offset+8)*256+Marshal.ReadByte(table,offset+9)!=port)continue;
        if(Marshal.ReadInt32(table,offset+4)!=0x0100007f)throw new Unavailable("rpc-bind");
        using(var owner=Process.GetProcessById(Marshal.ReadInt32(table,offset+20))){
          if(owner.ProcessName!="ipfs"||owner.HasExited)throw new Unavailable("rpc-owner");
          pid=owner.Id;
          return owner.StartTime.ToUniversalTime().Ticks;
        }
      }
      throw new Unavailable("rpc-missing");
    }finally{Marshal.FreeHGlobal(table);}
  }
}
/* END: Local listener continuity */

/* START: Bounded aggregate result protocol */
sealed class Reading {
  public long Incoming,Outgoing,Elapsed,Sent,Received,Active,Calls;
  public string Roots, Version, Details, PeerId;
  public int RpcPort;
  public long OwnerStamp;
  public DateTime Checked;
  public bool Stale(DateTime now){return now<Checked||(now-Checked).TotalSeconds>=90;}
  internal static long Number(string text,long upper){
    long result;
    if(!long.TryParse(text,NumberStyles.None,CultureInfo.InvariantCulture,out result)||result<0||result>upper)throw new InvalidDataException();
    return result;
  }
  public static Reading Parse(string line,string channel,bool inventory){
    if(line==null||line.Length>240)throw new InvalidDataException();
    var f=line.Split('|');
    if(f.Length!=11||f[0]!=channel||f[1]!="result"||!BuildIdentity.QualifiedKubo(f[2]))throw new InvalidDataException();
    const long safe=9007199254740991;
    var m=new Reading{Version=f[2],Roots=f[3],Elapsed=Number(f[4],63000),Incoming=Number(f[5],safe),Outgoing=Number(f[6],safe),
      Calls=Number(f[7],6),Sent=Number(f[8],1048576),Received=Number(f[9],1048576),Active=Number(f[10],20000),Checked=DateTime.UtcNow};
    if(inventory)Number(m.Roots,262144);
    if((!inventory && m.Roots!="-")||m.Calls!=(inventory?6:5)||m.Elapsed<59950||m.Incoming+m.Outgoing>safe||
      m.Sent==0||m.Received==0||m.Sent+m.Received>1048576)throw new InvalidDataException();
    return m;
  }
}
/* END: Bounded aggregate result protocol */

sealed class Unavailable:Exception {public Unavailable(string reason):base(reason){}}

/* START: One child with pinned inputs and private, inherited pipes */
sealed class Observation:IDisposable {
  readonly System.Threading.CancellationTokenSource lifetime=new System.Threading.CancellationTokenSource();
  Process child;
  bool stopped;
  public int WorkerId {get;private set;}
  public static bool IsFingerprint(string value){return value!=null&&Regex.IsMatch(value,@"\A[a-fA-F0-9]{64}\z");}
  static string Hex(byte[] data){return BitConverter.ToString(data).Replace("-","");}
  internal static FileStream LockVerified(string path,string expected){
    for(var parent=Path.GetDirectoryName(path);parent!=null;parent=Path.GetDirectoryName(parent)){
      if((File.GetAttributes(parent)&FileAttributes.ReparsePoint)!=0)throw new InvalidDataException();
    }
    if((File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0)throw new InvalidDataException();
    var file=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read,65536,FileOptions.SequentialScan);
    try{
      using(var sha=SHA256.Create())if(Hex(sha.ComputeHash(file))!=expected)throw new InvalidDataException();
      return file;
    }catch{file.Dispose();throw;}
  }
  internal long OwnerStamp;
  // Match the exact read sequence independently of the worker. Do not
  // release a proof for a skipped, repeated or out-of-scope route.
  static string[] Routes(bool identityOnly,bool roots,char detailMode){
    if(identityOnly)return new[]{"version","identity"};
    if(detailMode=='D'||detailMode=='S')return new[]{"version","identity","roots","direct","repository","identity"};
    return roots?new[]{"version","identity","traffic","roots","traffic","identity"}:
      new[]{"version","identity","traffic","traffic","identity"};
  }
  static ConnectedOwner HoldDesktop(int pid,int rpc){
    try{return ConnectedOwner.ForDesktop(pid,rpc);}
    catch{throw new Unavailable("image");}
  }
  internal static Reading ParseIdentity(string line,string channel){
    var f=line.Split('|');
    if((f.Length!=7&&f.Length!=8)||f[0]!=channel||f[1]!="identity"||!BuildIdentity.QualifiedKubo(f[2])||f[3]!="2")throw new InvalidDataException();
    var r=new Reading{PeerId=f.Length==8?f[7]:null,Version=f[2],Calls=2,Sent=Reading.Number(f[4],1048576),Received=Reading.Number(f[5],1048576),Active=Reading.Number(f[6],6000),Checked=DateTime.UtcNow};
    if(r.Sent==0||r.Received==0||r.Sent+r.Received>1048576)throw new InvalidDataException();
    return r;
  }
  public async Task<Reading> Run(string expected,bool roots,Action started,bool identityOnly=false,char detailMode='\0',ReadAccess access=null){
    if(stopped||child!=null||!IsFingerprint(expected))throw new InvalidDataException();
    int pid,rpc;
    var owner=Desktop.RequireOwner(out pid,out rpc);
    if(access==null&&rpc!=5001)throw new Unavailable("rpc-scope");
    bool details=detailMode=='S'||detailMode=='D';
    if((identityOnly&&roots)||(details&&(identityOnly||roots)))throw new InvalidDataException();
    var bytes=new byte[32];using(var rng=RandomNumberGenerator.Create())rng.GetBytes(bytes);
    string channel=Hex(bytes).ToLowerInvariant();
    var routes=Routes(identityOnly,roots,detailMode);
    using(var held=await Task.Run(()=>HoldDesktop(pid,rpc))){
    if(stopped)throw new OperationCanceledException();
    if(Desktop.Owner()!=owner)throw new Unavailable("changed");
    using(var files=new Bundles(false,access!=null)){
      using(var worker=new Process{StartInfo=files.Info}){
        worker.Start();child=worker;
        try{
          WorkerId=worker.Id;
          worker.BeginErrorReadLine();
          if(Desktop.Owner()!=owner)throw new Unavailable("changed");
          if(access!=null)access.Require(expected,owner);
          worker.StandardInput.WriteLine(channel+"|"+expected.ToLowerInvariant()+"|"+(details?detailMode.ToString():identityOnly?"I":roots?"1":"0")+(access==null?"":"|R"));
          string line;
          int proofs=0;
          bool sampling=false;
          while(true){
            line=await worker.StandardOutput.ReadLineAsync();
            if(stopped)throw new OperationCanceledException();
            if(line==channel+"|sampling"){
              if(sampling||identityOnly||details||proofs!=3)throw new InvalidDataException();
              sampling=true;
              started();
              continue;
            }
            if(line==null||!line.StartsWith(channel+"|socket|",StringComparison.Ordinal))break;
            if(line.Length>110||proofs>=routes.Length||(!identityOnly&&!details&&proofs>=3&&!sampling))
              throw new InvalidDataException();
            var fields=line.Split('|');
            if(fields.Length!=5||fields[2]!=(proofs+1).ToString(CultureInfo.InvariantCulture)||
                fields[4]!=routes[proofs])throw new InvalidDataException();
            var proof=channel+"|verified|"+fields[2]+"|"+fields[3];
            if(access==null){
              int port=(int)Reading.Number(fields[3],65535);
              if(fields[3]!=port.ToString(CultureInfo.InvariantCulture)||!held.Matches(port))
                throw new Unavailable("changed");
              worker.StandardInput.WriteLine(proof);
            }else{
              if(fields[3]!="owner")throw new InvalidDataException();
              string result;
              try{result=Convert.ToBase64String(await access.Read(fields[4],expected,owner,held,lifetime.Token));}
              catch(Unavailable error) when(error.Message=="access"){result="denied";}
              lifetime.Token.ThrowIfCancellationRequested();
              await worker.StandardInput.WriteLineAsync(proof+"|"+result);
            }
            proofs++;
          }
          if(stopped)throw new OperationCanceledException();
          if(line==null||line.Length>(details?12000:240)||await worker.StandardOutput.ReadLineAsync()!=null||
            !worker.WaitForExit(1800)||worker.ExitCode!=0)throw new InvalidDataException();
          if(line.StartsWith(channel+"|error|",StringComparison.Ordinal)){
            if(line==channel+"|error|access"&&proofs>0&&Desktop.Owner()==owner)OwnerStamp=owner;
            throw new Unavailable(line.Substring(channel.Length+7));
          }
          if(access!=null)access.Require(expected,owner);
          if(proofs!=routes.Length||(!sampling&&!identityOnly&&!details))throw new InvalidDataException();
          var reading=details?ParseDetails(line,channel):identityOnly?ParseIdentity(line,channel):Reading.Parse(line,channel,roots);
          if(Desktop.Owner()!=owner)throw new Unavailable("changed");
          OwnerStamp=owner;
          if(identityOnly&&access!=null&&(reading.PeerId==null||!LocalWindow.IsPublicPeerId(reading.PeerId)||
             LocalWindow.Digest(reading.PeerId)!=expected.ToLowerInvariant()))throw new Unavailable("mismatch");
          reading.RpcPort=rpc;
          reading.OwnerStamp=owner;
          return reading;
        }finally{Stop();child=null;}
      }
    }
    }
  }
  static Reading ParseDetails(string line,string channel){
    var f=line.Split('|');
    if(f.Length!=7||f[0]!=channel||f[1]!="details"||!BuildIdentity.QualifiedKubo(f[2])||
      !Regex.IsMatch(f[3],@"\A[A-Za-z0-9_-]{1,11200}\z"))throw new InvalidDataException();
    var reading=new Reading{Version=f[2],Details=f[3],Calls=6,Sent=Reading.Number(f[4],1048576),
      Received=Reading.Number(f[5],1048576),Active=Reading.Number(f[6],20000),Checked=DateTime.UtcNow};
    if(reading.Sent==0||reading.Received==0||reading.Sent+reading.Received>1048576)throw new InvalidDataException();
    return reading;
  }
  void Stop(){
    if(child==null)return;
    try{
      if(!child.HasExited){
        try{child.StandardInput.Close();}catch(IOException){}
        if(!child.WaitForExit(600)){child.Kill();child.WaitForExit(1500);}
      }
    }catch(InvalidOperationException){}
  }
  public void Dispose(){if(!stopped){stopped=true;lifetime.Cancel();Stop();lifetime.Dispose();}}
}
/* END: One child */
