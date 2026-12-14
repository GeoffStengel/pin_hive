using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

public sealed partial class LocalWindow {
  internal string OperationFingerprint {get{return VerifiedSession?expected:null;}}
}

// This owner is part of the existing foreground application. There is no
// listening broker, service, elevated token or user-supplied command line.
sealed partial class WebsiteConnection {
  OperationalAccess access;
  CancellationTokenSource exchange;
  string exchangeId,uploadId,decisionId,kind,root,account,fingerprint;
  int reviewedBytes,reviewedBlocks;
  readonly StringBuilder upload=new StringBuilder();
  readonly Stopwatch consentAge=new Stopwatch();
  int sockets,exports,retrievals,pins,chainCalls,stores,appends;
  bool capacityVerified,persisted;

  bool StartOwner(){
    if(!BuildIdentity.Operational)return true;
    EndOwner();
    try{
      access=new OperationalAccess(owner.OperationFingerprint,ownerStamp);
      if(!SnapshotRecent||!access.Current)throw new InvalidDataException();
      Send("owner "+access.Node+" "+access.Epoch.ToString(CultureInfo.InvariantCulture)+" "+access.Capabilities);
      return true;
    }catch{
      EndOwner();
      owner.WebsiteEnded(this,"Operational access is unavailable. Check the authorized Desktop node and private connection setup. Guest browsing is available.");
      return false;
    }
  }
  void EndOwner(){
    ClearScope();
    access?.Dispose();access=null;
  }
  void ClearScope(){
    exchange?.Cancel();
    exchange=null;exchangeId=null;uploadId=null;upload.Clear();
    decisionId=kind=root=account=fingerprint=null;consentAge.Reset();
    reviewedBytes=reviewedBlocks=sockets=exports=retrievals=pins=chainCalls=stores=appends=0;
    capacityVerified=persisted=false;
  }
  bool ScopeCurrent {
    get{return Connected&&access!=null&&SnapshotRecent&&consentAge.IsRunning&&
      consentAge.ElapsedMilliseconds<(kind=="monitor-session"?300000:30000)&&
      owner.MatchesOperationNode(this,access.Node)&&access.Current;}
  }
  bool ContinuesReview(string[] fields){
    return ScopeCurrent&&retrievals==1&&exports==1&&root==fields[6]&&
      account==fields[7].ToLowerInvariant()&&fingerprint==fields[8]&&
      (kind=="personal-review"&&fields[4]=="personal-recursive"||
       kind=="voluntary-review"&&fields[4]=="contribute-recursive");
  }
  void SetScope(string[] fields){
    ClearScope();
    decisionId=fields[3];kind=fields[4];root=fields[6];account=fields[7].ToLowerInvariant();
    reviewedBytes=int.Parse(fields[10],CultureInfo.InvariantCulture);
    reviewedBlocks=int.Parse(fields[11],CultureInfo.InvariantCulture);
    fingerprint=fields[8];consentAge.Restart();
  }
  bool BrokerFrame(string[] fields){
    if(fields[2]!="broker"&&fields[2]!="abandon"&&fields[2]!="data"&&fields[2]!="release")return false;
    if(!BuildIdentity.Operational||fields.Length<4||!Token(fields[3],32)){Fail();return true;}
    if(!Connected)return true;
    var id=fields[3];
    if(fields[2]=="release"){
      ClearScope();return true;
    }
    if(fields[2]=="abandon"){
      if(exchangeId==id)exchange?.Cancel();
      if(uploadId==id){uploadId=null;upload.Clear();}
      return true;
    }
    if(fields[2]=="data"){
      if(fields.Length!=5||fields[4].Length>6144||upload.Length+fields[4].Length>349528||
         (uploadId!=null&&uploadId!=id)||exchange!=null){Fail();return true;}
      uploadId=id;upload.Append(fields[4]);return true;
    }
    if(exchange!=null||fields.Length<5||fields.Length>9||uploadId!=null&&uploadId!=id){Fail();return true;}
    var data=upload.ToString();
    uploadId=null;upload.Clear();
    Broker(id,fields,data);
    return true;
  }
  void SocketProof(string[] fields,string id){
    if(fields.Length!=9||++sockets>64)throw new InvalidDataException();
    string operation=fields[5],key="read";
    int port=int.Parse(fields[6],NumberStyles.None,CultureInfo.InvariantCulture);
    bool monitoring=kind=="monitor-session"||kind=="traffic-sample";
    bool write=kind=="personal-recursive"||kind=="contribute-recursive";
    switch(operation){
      case "version":case "identity":break;
      case "traffic":if(!monitoring)throw new InvalidDataException();break;
      case "roots":case "direct":case "repository":
        if(monitoring)throw new InvalidDataException();break;
      case "cache":
        if(monitoring||fields[7]!=root||++exports>1)throw new InvalidDataException();
        key="cache";break;
      case "retrieve":
        if(!capacityVerified||++retrievals!=1||fields[7]!=root||
          !(kind=="view-retrieve"||kind=="personal-review"||kind=="voluntary-review"))throw new InvalidDataException();
        key="retrieve";break;
      case "pin":
        if(!write||!capacityVerified||!persisted||++pins!=1||fields[7]!=root||fields[8]!=decisionId)
          throw new InvalidDataException();
        key="pin";break;
      default:throw new InvalidDataException();
    }
    if(key=="read"&&fields[7]!="-"||key!="pin"&&fields[8]!="-")throw new InvalidDataException();
    access.Release(key,port,worker.StandardInput,channel+"|"+(sent+1).ToString(CultureInfo.InvariantCulture)+"|reply "+id+" key");
    sent++;
  }
  async void Broker(string id,string[] fields,string uploadText){
    var token=new CancellationTokenSource(6000);
    exchange=token;exchangeId=id;
    var held=access;
    try{
      if(!ScopeCurrent||fields[4]!="save"&&uploadText.Length!=0)throw new InvalidDataException();
      byte[] result;
      switch(fields[4]){
        case "socket":SocketProof(fields,id);return;
        case "capacity":
          if(fields.Length!=7||!(fields[5]=="pin"&&(kind=="personal-recursive"||kind=="contribute-recursive")||
            fields[5]=="retrieve"&&(kind=="personal-review"||kind=="voluntary-review"||kind=="view-retrieve")))
            throw new InvalidDataException();
          long requested=long.Parse(fields[6],NumberStyles.None,CultureInfo.InvariantCulture);
          capacityVerified=requested==reviewedBytes&&held.Capacity(requested);
          if(!capacityVerified)throw new InvalidDataException();
          result=Encoding.ASCII.GetBytes("allowed");break;
        case "ethereum":
          if(fields.Length!=6||account=="-"||kind=="publication-readback"||++chainCalls>48)throw new InvalidDataException();
          result=await held.Ethereum(fields[5],account,token.Token);break;
        case "load":case "save":
          bool saving=fields[4]=="save";
          if(++stores>36||fields.Length!=(saving?7:6)||saving&&!Token(fields[6],64))throw new InvalidDataException();
          string name=fields[5];
          bool journal=name=="journal";
          bool writing=kind=="personal-recursive"||kind=="contribute-recursive";
          if(journal?(!(writing||kind=="personal-review"||kind=="voluntary-review"||kind=="voluntary-check"||kind=="verify-record")||
            saving&&(!writing||!capacityVerified)):name!="traffic"||kind!="monitor-session")throw new InvalidDataException();
          byte[] body=saving?Convert.FromBase64String(uploadText):null;
          if(saving&&journal){
            if(++appends>2)throw new InvalidDataException();
            string row=Encoding.ASCII.GetString(body).TrimEnd('\n');
            row=row.Substring(row.LastIndexOf('\n')+1);
            if(!persisted){
              string subject=fingerprint=="-"?"null":"\""+fingerprint+"\"";
              if(!row.EndsWith("\"fingerprint\":"+subject+"}",StringComparison.Ordinal)||
                 !row.Contains("\"bytes\":"+reviewedBytes.ToString(CultureInfo.InvariantCulture)+",\"blocks\":"+reviewedBlocks.ToString(CultureInfo.InvariantCulture)+",")||
                 !row.Contains("\"id\":\""+decisionId+"\"")||!row.Contains("\"cid\":\""+root+"\"")||
                !row.Contains("\"nodeHash\":\""+held.Node+"\""))throw new InvalidDataException();
            }else if(pins!=1||!row.StartsWith("{\"verifiedAt\":",StringComparison.Ordinal))throw new InvalidDataException();
          }
          result=await Task.Run(()=>held.Store.Exchange(name,saving?fields[6]:null,body),token.Token);
          if(saving&&journal&&ReferenceEquals(token,exchange))persisted=true;
          break;
        default:throw new InvalidDataException();
      }
      if(!ReferenceEquals(exchange,token)||!ScopeCurrent||token.IsCancellationRequested)throw new InvalidDataException();
      string text=Convert.ToBase64String(result);
      for(int i=0;i<text.Length;i+=6144)
        Send("reply "+id+" part "+text.Substring(i,Math.Min(6144,text.Length-i)));
      Send("reply "+id+" done");
    }catch{
      if(Connected&&ReferenceEquals(exchange,token))Send("reply "+id+" deny");
    }finally{
      if(ReferenceEquals(exchange,token)){exchange=null;exchangeId=null;}
      token.Dispose();
    }
  }
}
