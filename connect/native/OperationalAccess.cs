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
  readonly ReadAccess approved;
  readonly ConnectedOwner process;
  readonly long stamp;
  StorageBinding storage;
  bool disposed,discoveryAttempted;
  // The private test profile also requires the native development decision.
#if REVIEWED_PROVIDERS
  static readonly bool ProvidersQualified=true;
#else
  static readonly bool ProvidersQualified=false;
#endif
  readonly bool developmentApproved;
  bool ProviderChecksEnabled {get{return ProvidersQualified||developmentApproved&&!disposed;}}
  static readonly Uri Primary=new Uri("https://ethereum-rpc.publicnode.com/");
  static readonly Uri Second=new Uri("https://eth.drpc.org/");
  internal readonly string Node;
  internal readonly PrivateStorage Store;
  internal readonly bool Continuous;
  internal bool CanSample {get{return ProviderChecksEnabled&&Current;}}
  // Authorize only Connect's fixed routes. Stock mode requires separate
  // acceptance of the owner, offline inspection and transfer accounting.
  bool ContentQualified {get{return BuildIdentity.Operational&&(developmentApproved&&!disposed||
    BuildIdentity.OwnerImportQualified&&BuildIdentity.OwnerLocalExportQualified);}}
  internal bool CanPreserve {get{return ContentQualified&&
    Continuous&&(approved.Stock||keys.ContainsKey("import"))&&Current;}}
  internal long Epoch {get{return process.EpochMilliseconds/1000;}}
  internal string Capabilities {get{
    return (CanPreserve?(developmentApproved?"trial":"write"):"read")+(ProviderChecksEnabled?" chain":" local")+(Continuous?" ready":" hold");
  }}
  internal bool Current {
    get{
      try{
        if(disposed||Desktop.Owner()!=stamp)return false;
        approved.Require(Node,stamp);
        foreach(var key in keys.Values)key.Require(Node,stamp);
        return true;
      }catch{return false;}
    }
  }
  static long Read(string target,Action<IntPtr,int> consume){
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
      return ((long)entry.written.dwHighDateTime<<32)|(uint)entry.written.dwLowDateTime;
    }finally{CredFree(data);}
  }
  static bool MatchesKey(string target,string digest,long issued){
    try{
      bool valid=false;
      long current=Read(target,(pointer,count)=>{
        if(count!=64)return;
        var raw=new byte[count];
        try{
          for(int i=0;i<count;i++){
            int c=Marshal.ReadInt16(pointer,i*2);
            if(c<0||c>127)return;
            raw[i]=(byte)c;
          }
          valid=PrivateStorage.Digest(raw)==digest;
        }finally{Array.Clear(raw,0,raw.Length);}
      });
      return valid&&current==issued;
    }catch{return false;}
  }
  static ReadAccess LoadKey(string target,string node,long owner,HashSet<string> seen){
    ReadAccess result=null;
    long issued=0;
    issued=Read(target,(pointer,count)=>{
      if(count!=64)throw new InvalidDataException();
      var raw=new byte[count];
      try{
        using(var secret=new SecureString()){
          for(int i=0;i<count;i++){
            int c=Marshal.ReadInt16(pointer,i*2);
            if(!(c>=48&&c<=57||c>=97&&c<=102))throw new InvalidDataException();
            secret.AppendChar((char)c);raw[i]=(byte)c;
          }
          string digest=PrivateStorage.Digest(raw);
          if(!seen.Add(digest))throw new InvalidDataException();
          result=new ReadAccess(secret,node,owner,()=>MatchesKey(target,digest,issued),digest);
        }
      }finally{Array.Clear(raw,0,raw.Length);}
    });
    return result;
  }
  internal static ReadAccess EnrolledRead(string node,long owner){
    if(!Observation.IsFingerprint(node)||owner==0||Desktop.Owner()!=owner)throw new InvalidDataException();
    return LoadKey("PinHive.Connect/v1/"+node+"/read",node,owner,new HashSet<string>());
  }
  internal OperationalAccess(string node,long owner,ReadAccess verifiedRead,ReadAccess testGrant=null){
    if(!Observation.IsFingerprint(node)||owner==0)throw new InvalidDataException();
    Node=node.ToLowerInvariant();stamp=owner;
    int pid,rpc;
    if(Desktop.RequireOwner(out pid,out rpc)!=stamp)throw new Unavailable("changed");
    process=ConnectedOwner.ForDesktop(pid,rpc);
    try{
      string prefix="PinHive.Connect/v1/"+Node+"/";
      // Borrow the identity proof. Reopening the target here could silently
      // grant a replacement credential a new eight-hour lifetime.
      approved=verifiedRead;
      approved.Require(Node,stamp);
#if DEVELOPMENT_CANDIDATE
      if(!ReferenceEquals(approved,testGrant))throw new InvalidDataException();
      developmentApproved=true;
#else
      if(testGrant!=null)throw new InvalidDataException();
      developmentApproved=false;
#endif
      if(!approved.Stock&&approved.EnrollmentDigest==null)throw new InvalidDataException();
      if(!approved.Stock&&ContentQualified){
        var seen=new HashSet<string>{approved.EnrollmentDigest};
        foreach(string scope in new[]{"cache","retrieve","import"}){
          try{keys.Add(scope,LoadKey(prefix+scope,Node,stamp,seen));}
          catch(FileNotFoundException){}
        }
        if(keys.ContainsKey("import")&&!keys.ContainsKey("retrieve")||
           keys.ContainsKey("retrieve")&&!keys.ContainsKey("cache"))throw new InvalidDataException();
      }
      Store=new PrivateStorage(Node);
      Continuous=Store.Ready();
      if(!Current)throw new InvalidDataException();
    }catch{Dispose();throw;}
  }
  internal Task<byte[]> Read(string operation,CancellationToken cancel){
    if(!Current)throw new InvalidDataException();
    return approved.Read(operation,Node,stamp,process,cancel);
  }
  internal Task<byte[]> Export(string cid,bool local,int limit,CancellationToken cancel,Action guard){
    if(!CanPreserve)throw new InvalidDataException();
    return (approved.Stock?approved:keys[local?"cache":"retrieve"]).Export(cid,local,limit,Node,stamp,process,cancel,guard,this);
  }
  internal Task Import(byte[] car,string digest,string cid,CancellationToken cancel,Action guard){
    if(!CanPreserve)throw new InvalidDataException();
    return (approved.Stock?approved:keys["import"]).Import(car,digest,cid,Node,stamp,process,cancel,guard,this);
  }
  internal bool TestGrant(string node,long owner,ConnectedOwner held){
    return developmentApproved&&Node==node&&stamp==owner&&ReferenceEquals(process,held)&&CanPreserve;
  }
  internal async Task<byte[]> Document(string operation,CancellationToken cancel){
    var data=await Read(operation,cancel);
    int index=Array.IndexOf(data,(byte)10);
    if(index<1||index>16||index+1==data.Length)throw new InvalidDataException();
    var json=new byte[data.Length-index-1];
    Buffer.BlockCopy(data,index+1,json,0,json.Length);
    return json;
  }
  // Perform at most one expensive full-stat request per approved session.
  // Keep repository paths out of monitoring, IPC and persistent settings.
  internal async Task BindStorage(CancellationToken cancel,Action guard){
    guard();
    if(!CanPreserve)throw new InvalidDataException();
    if(storage!=null)return;
    if(discoveryAttempted)throw new InvalidDataException();
    discoveryAttempted=true;
    int pid=process.ProcessId;
    long started=process.Started;
    byte[] reply=await approved.StorageHint(Node,stamp,process,cancel,guard);
    StorageBinding candidate=null;
    try{
      guard();
      candidate=await Task.Run(()=>new StorageBinding(reply,pid,started),cancel);
      cancel.ThrowIfCancellationRequested();
      guard();
      if(!CanPreserve)throw new InvalidDataException();
      storage=candidate;candidate=null;
    }finally{Array.Clear(reply,0,reply.Length);candidate?.Dispose();}
  }
  internal bool Capacity(long bytes,bool dispatch=false){
    return CanPreserve&&storage!=null&&Store.Ready()&&storage.Capacity(bytes,dispatch)&&Current;
  }
  // Construct every byte locally. The worker selects only a chain check,
  // token precision or the approved account. No provider credentials cross IPC.
  internal async Task<byte[]> Ethereum(string operation,string account,CancellationToken cancel){
    if(!CanSample)
      throw new InvalidDataException();
    string parameters;
    if(operation=="chain")parameters="\"method\":\"eth_chainId\",\"params\":[]";
    else{
      if(operation!="decimals"&&"0x"+operation!=account)throw new InvalidDataException();
      string data=operation=="decimals"?"0x313ce567":"0x70a08231"+new string('0',24)+operation;
      parameters="\"method\":\"eth_call\",\"params\":[{\"to\":\"0x75965be2a4c8ba0e9003a512c1914b71e4101ef0\",\"data\":\""+data+"\"},\"latest\"]";
    }
    var body=Encoding.ASCII.GetBytes("{\"jsonrpc\":\"2.0\",\"id\":1,"+parameters+"}");
    // This process owns the HTTPS client. Never inherit a validation bypass
    // or the legacy Framework TLS defaults. No OS or trust-store changes.
    if(ServicePointManager.ServerCertificateValidationCallback!=null)throw new InvalidDataException();
    ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12|SecurityProtocolType.Tls13;
    ServicePointManager.CheckCertificateRevocationList=true;
    var replies=await Task.WhenAll(Query(Primary,body,cancel),Query(Second,body,cancel));
    cancel.ThrowIfCancellationRequested();
    if(!CanSample||replies[0]!=replies[1]||
       (operation=="chain"?replies[0]!="0x1":replies[0].Length!=66)||
       operation=="decimals"&&replies[0]!="0x"+new string('0',62)+"12")throw new InvalidDataException();
    return Encoding.ASCII.GetBytes("{\"jsonrpc\":\"2.0\",\"id\":1,\"result\":\""+replies[0]+"\"}");
  }
  // Exactly three distinct scalar members. No duplicate keys, RPC errors,
  // batches, escapes or numeric/string coercion. Accept any field order.
  const string Member=@"\A[ \r\n\t]*(?:""jsonrpc""[ \r\n\t]*:[ \r\n\t]*""2\.0""|""id""[ \r\n\t]*:[ \r\n\t]*1|""result""[ \r\n\t]*:[ \r\n\t]*""(0x(?:1|[0-9a-fA-F]{64}))"")[ \r\n\t]*\z";
  static string Decode(byte[] bytes){
    string json=new UTF8Encoding(false,true).GetString(bytes).Trim(' ','\r','\n','\t');
    if(json.Length<2||json[0]!='{'||json[json.Length-1]!='}')throw new InvalidDataException();
    var fields=json.Substring(1,json.Length-2).Split(',');
    if(fields.Length!=3)throw new InvalidDataException();
    var seen=new HashSet<string>();
    string result=null;
    foreach(string field in fields){
      var match=System.Text.RegularExpressions.Regex.Match(field,Member);
      if(!match.Success||!seen.Add(field.Split('"')[1]))throw new InvalidDataException();
      if(match.Groups[1].Success)result=match.Groups[1].Value.ToLowerInvariant();
    }
    if(result==null)throw new InvalidDataException();
    return result;
  }
  static async Task<string> Query(Uri rpc,byte[] body,CancellationToken cancel){
    cancel.ThrowIfCancellationRequested();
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
          Array.Resize(ref data,size);return Decode(data);
        }
      }
    }
  }
  public void Dispose(){
    disposed=true;storage?.Dispose();
    foreach(var key in keys.Values)key.Dispose();
    keys.Clear();process.Dispose();
  }
}
