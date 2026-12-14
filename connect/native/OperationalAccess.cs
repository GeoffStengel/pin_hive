using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Security;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

// Enrolled per-node targets only. No enumeration, clipboard, persistent
// secrets in Connect settings, daemon configuration changes or key guessing.
sealed class OperationalAccess : IDisposable {
  [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)]
  struct Credential {
    internal uint flags,type;
    internal IntPtr target,comment;
    internal System.Runtime.InteropServices.ComTypes.FILETIME written;
    internal uint size;
    internal IntPtr blob;
    internal uint persist,attributes;
    internal IntPtr data,alias,user;
  }
  [DllImport("advapi32.dll",CharSet=CharSet.Unicode,ExactSpelling=true,SetLastError=true)]
  static extern bool CredReadW(string target,uint type,uint flags,out IntPtr result);
  [DllImport("advapi32.dll")]
  static extern void CredFree(IntPtr result);
  readonly Dictionary<string,ReadAccess> keys=new Dictionary<string,ReadAccess>();
  readonly ConnectedOwner process;
  readonly long stamp;
  readonly Uri rpc;
  readonly string drive;
  internal readonly string Node;
  internal readonly PrivateStorage Store;
  internal long Epoch {get{return process.EpochMilliseconds/1000;}}
  internal string Capabilities {get{
    return (keys.ContainsKey("pin")?"write":keys.ContainsKey("retrieve")?"retrieve":"cache")+
      (rpc==null?" local":" chain");
  }}
  internal bool Current {
    get{
      try{
        if(Desktop.Owner()!=stamp)return false;
        foreach(var key in keys.Values)key.Require(Node,stamp);
        return keys.ContainsKey("read")&&keys.ContainsKey("cache");
      }catch{return false;}
    }
  }
  static void Read(string target,Action<IntPtr,int> consume){
    IntPtr data;
    if(!CredReadW(target,1,0,out data)){
      if(Marshal.GetLastWin32Error()==1168)throw new FileNotFoundException();
      throw new InvalidDataException();
    }
    try{
      var entry=(Credential)Marshal.PtrToStructure(data,typeof(Credential));
      if(entry.type!=1||(entry.persist!=1&&entry.persist!=2)||entry.blob==IntPtr.Zero||
         entry.size==0||entry.size>1024||entry.size%2!=0)
        throw new InvalidDataException();
      consume(entry.blob,(int)entry.size/2);
    }finally{CredFree(data);}
  }
  static string Setting(string path){
    string result=null;
    Read(path,(pointer,count)=>{result=Marshal.PtrToStringUni(pointer,count);});
    if(String.IsNullOrEmpty(result)||result.IndexOf('\0')>=0)throw new InvalidDataException();
    return result;
  }
  static ReadAccess LoadKey(string target,string node,long owner,HashSet<string> seen){
    ReadAccess result=null;
    Read(target,(pointer,count)=>{
      if(count!=64)throw new InvalidDataException();
      var raw=new byte[count];
      try{
        using(var secret=new SecureString()){
          for(int i=0;i<count;i++){
            int c=Marshal.ReadInt16(pointer,i*2);
            if(!(c>=48&&c<=57||c>=97&&c<=102))throw new InvalidDataException();
            secret.AppendChar((char)c);raw[i]=(byte)c;
          }
          if(!seen.Add(PrivateStorage.Digest(raw)))throw new InvalidDataException();
          result=new ReadAccess(secret,node,owner);
        }
      }finally{Array.Clear(raw,0,raw.Length);}
    });
    return result;
  }
  internal static ReadAccess EnrolledRead(string node,long owner){
    if(!Observation.IsFingerprint(node)||owner==0||Desktop.Owner()!=owner)throw new InvalidDataException();
    return LoadKey("PinHive.Connect/v1/"+node+"/read",node,owner,new HashSet<string>());
  }
  internal OperationalAccess(string node,long owner){
    if(!Observation.IsFingerprint(node)||owner==0)throw new InvalidDataException();
    Node=node.ToLowerInvariant();stamp=owner;
    int pid;
    if(Desktop.Owner(out pid)!=stamp)throw new InvalidDataException();
    process=ConnectedOwner.ForDesktop(pid);
    try{
      string prefix="PinHive.Connect/v1/"+Node+"/";
      var seen=new HashSet<string>();
      foreach(string scope in new[]{"read","cache"}){
        keys.Add(scope,LoadKey(prefix+scope,Node,stamp,seen));
      }
      // Missing optional grants omit the dependent actions. Never substitute
      // another credential, volume, provider or a browser-reported balance.
      try{
        drive=Setting(prefix+"volume");
        if(drive.Length!=3||drive[0]<'A'||drive[0]>'Z'||drive.Substring(1)!=@":\")throw new InvalidDataException();
        foreach(string scope in new[]{"retrieve","pin"})
          keys.Add(scope,LoadKey(prefix+scope,Node,stamp,seen));
      }catch(FileNotFoundException){}
      try{
        rpc=new Uri(Setting(prefix+"ethereum"),UriKind.Absolute);
        if(rpc.Scheme!="https"||rpc.Port!=443||rpc.IsLoopback||rpc.HostNameType!=UriHostNameType.Dns||
           rpc.UserInfo!=""||rpc.Fragment!=""||rpc.Query!=""||rpc.AbsolutePath!="/")throw new InvalidDataException();
      }catch(FileNotFoundException){}
      Store=new PrivateStorage(Node);
      if(!Current)throw new InvalidDataException();
    }catch{Dispose();throw;}
  }
  internal void Release(string scope,int port,StreamWriter writer,string prefix){
    if(!Current||!process.Matches(port))throw new InvalidDataException();
    keys[scope].Release(writer,prefix,Node,stamp);
  }
  internal bool Capacity(long bytes){
    if(!keys.ContainsKey("retrieve")||bytes<=0||bytes>8388608)return false;
    foreach(string root in new[]{drive,Path.GetPathRoot(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData))}){
      var disk=new DriveInfo(root);
      if(!disk.IsReady||disk.DriveType!=DriveType.Fixed||disk.AvailableFreeSpace<1073741824L+3*bytes)return false;
    }
    return Current;
  }
  // Construct every byte locally. The worker selects only a chain check,
  // token precision or the approved account. No provider credentials cross IPC.
  internal async Task<byte[]> Ethereum(string operation,string account,CancellationToken cancel){
    if(rpc==null)throw new InvalidDataException();
    string parameters;
    if(operation=="chain")parameters="\"method\":\"eth_chainId\",\"params\":[]";
    else{
      if(operation!="decimals"&&"0x"+operation!=account)throw new InvalidDataException();
      string data=operation=="decimals"?"0x313ce567":"0x70a08231"+new string('0',24)+operation;
      parameters="\"method\":\"eth_call\",\"params\":[{\"to\":\"0x75965be2a4c8ba0e9003a512c1914b71e4101ef0\",\"data\":\""+data+"\"},\"latest\"]";
    }
    var body=Encoding.ASCII.GetBytes("{\"jsonrpc\":\"2.0\",\"id\":1,"+parameters+"}");
    var request=(HttpWebRequest)WebRequest.Create(rpc);
    request.Method="POST";request.ContentType="application/json";request.ContentLength=body.Length;
    request.AllowAutoRedirect=false;request.Proxy=null;request.UseDefaultCredentials=false;
    request.AllowWriteStreamBuffering=false;request.KeepAlive=false;request.MaximumResponseHeadersLength=8;
    request.AutomaticDecompression=DecompressionMethods.None;
    using(cancel.Register(request.Abort)){
      using(var stream=await request.GetRequestStreamAsync())await stream.WriteAsync(body,0,body.Length,cancel);
      using(var response=(HttpWebResponse)await request.GetResponseAsync()){
        if(response.StatusCode!=HttpStatusCode.OK||response.ResponseUri!=rpc||response.ContentLength>4096||
          !String.IsNullOrEmpty(response.ContentEncoding)||response.Headers["Content-Range"]!=null||
          !String.Equals(response.ContentType.Split(';')[0].Trim(),"application/json",StringComparison.OrdinalIgnoreCase))
          throw new InvalidDataException();
        using(var input=response.GetResponseStream()){
          var data=new byte[4097];int size=0,n;
          while(size<data.Length&&(n=await input.ReadAsync(data,size,data.Length-size,cancel))>0)size+=n;
          if(size<1||size>4096||response.ContentLength>=0&&response.ContentLength!=size)throw new InvalidDataException();
          Array.Resize(ref data,size);return data;
        }
      }
    }
  }
  public void Dispose(){
    foreach(var key in keys.Values)key.Dispose();
    keys.Clear();process.Dispose();
  }
}
