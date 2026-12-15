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
  public static long Owner(){int pid;return Owner(out pid);}
  internal static long Owner(out int pid){
    pid=0;
    var desktop=Process.GetProcessesByName("IPFS Desktop");
    foreach(var app in desktop)app.Dispose();
    if(desktop.Length==0)return 0;
    int count=0;
    foreach(var ep in IPGlobalProperties.GetIPGlobalProperties().GetActiveTcpListeners()){
      if(ep.Port!=5001)continue;
      if(!ep.Address.Equals(System.Net.IPAddress.Loopback))return 0;
      count++;
    }
    if(count!=1)return 0;
    // IPv4 TCP_TABLE_OWNER_PID_LISTENER. Rows contain the network-order port and local address.
    int size=0;
    if(GetExtendedTcpTable(IntPtr.Zero,ref size,false,2,3,0)!=122||size<4||size>1048576)return 0;
    var table=Marshal.AllocHGlobal(size);
    try{
      if(GetExtendedTcpTable(table,ref size,false,2,3,0)!=0)return 0;
      int rows=Marshal.ReadInt32(table);
      if(rows<1||rows>(size-4)/24)return 0;
      for(int i=0;i<rows;i++){
        int offset=4+i*24;
        if(Marshal.ReadByte(table,offset+8)*256+Marshal.ReadByte(table,offset+9)!=5001)continue;
        if(Marshal.ReadInt32(table,offset+4)!=0x0100007f)return 0;
        using(var owner=Process.GetProcessById(Marshal.ReadInt32(table,offset+20))){
          if(owner.ProcessName!="ipfs"||owner.HasExited)return 0;
          pid=owner.Id;
          return ((long)owner.Id<<32) ^ owner.StartTime.ToUniversalTime().Ticks;
        }
      }
      return 0;
    }finally{Marshal.FreeHGlobal(table);}
  }
}
/* END: Local listener continuity */

/* START: Bounded aggregate result protocol */
sealed class Reading {
  public long Incoming,Outgoing,Elapsed,Sent,Received,Active,Calls;
  public string Roots, Version, Details;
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
  static ConnectedOwner HoldDesktop(int pid){
    try{return ConnectedOwner.ForDesktop(pid);}
    catch{throw new Unavailable("image");}
  }
  internal static Reading ParseIdentity(string line,string channel){
    var f=line.Split('|');
    if(f.Length!=7||f[0]!=channel||f[1]!="identity"||!BuildIdentity.QualifiedKubo(f[2])||f[3]!="2")throw new InvalidDataException();
    var r=new Reading{Version=f[2],Calls=2,Sent=Reading.Number(f[4],1048576),Received=Reading.Number(f[5],1048576),Active=Reading.Number(f[6],6000),Checked=DateTime.UtcNow};
    if(r.Sent==0||r.Received==0||r.Sent+r.Received>1048576)throw new InvalidDataException();
    return r;
  }
  public async Task<Reading> Run(string expected,bool roots,Action started,bool identityOnly=false,char detailMode='\0',ReadAccess access=null){
    if(stopped||child!=null||!IsFingerprint(expected))throw new InvalidDataException();
    int pid;
    var owner=Desktop.Owner(out pid);
    if(owner==0)throw new Unavailable("offline");
    bool details=detailMode=='S'||detailMode=='D';
    if((identityOnly&&roots)||(details&&(identityOnly||roots)))throw new InvalidDataException();
    var bytes=new byte[32];using(var rng=RandomNumberGenerator.Create())rng.GetBytes(bytes);
    string channel=Hex(bytes).ToLowerInvariant();
    var routes=Routes(identityOnly,roots,detailMode);
    using(var held=await Task.Run(()=>HoldDesktop(pid))){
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
