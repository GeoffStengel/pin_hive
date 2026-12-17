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
  long consentGeneration;
  CancellationTokenSource exchange;
  string exchangeId,uploadId,decisionId,kind,root,account,fingerprint;
  int reviewedBytes,reviewedBlocks;
  readonly StringBuilder upload=new StringBuilder();
  readonly Stopwatch consentAge=new Stopwatch();
  readonly Stopwatch proofAge=new Stopwatch();
  int sockets,exports,retrievals,pins,chainCalls,stores,appends;
  bool capacityVerified,persisted;
  string reviewedHead,reservationHead;
  string transferId,transferRecord;
  byte[] stage,authority;
  string stageHash,walletNonce;
  int stageBytes,stageBlocks;
  long validUntil;
  bool confirmed,publicationEvidence,pendingObservation;
  int publicationLimit;
  static bool Historical(string mode){return mode=="verify-record"||mode=="voluntary-check";}
  static bool Reconciliation(string mode){return mode=="personal-reconcile"||mode=="voluntary-reconcile";}
  static bool ReadbackMode(string mode){return Historical(mode)||Reconciliation(mode)||mode=="publication-readback";}
  bool Readback {get{return ReadbackMode(kind);}}
  bool Publication {get{return kind=="publication-readback";}}
  bool Viewing {get{return kind=="view-cache"||kind=="view-retrieve";}}
  bool Preparing {get{return kind=="personal-review"||kind=="voluntary-review";}}
  bool Preserving {get{return kind=="personal-recursive"||kind=="contribute-recursive";}}
  static long UtcNowMs(){return DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();}
  bool ProofCurrent {get{return proofAge.IsRunning&&proofAge.ElapsedMilliseconds<300000&&
    (validUntil==0||UtcNowMs()<validUntil);}}
  // Expire private evidence even if a worker never sends its release frame.
  void ExpirePreservation(){
    if(proofAge.IsRunning&&(!ProofCurrent||!SnapshotRecent||
       (Preparing||Preserving||Viewing||Readback)&&consentAge.ElapsedMilliseconds>=30000))ClearScope();
  }
  bool CanReviewPreservation(string[] fields,bool write){
    if(ReadbackMode(fields[4])){
      if(write||exchange!=null||!access.CanPreserve||!ProofCurrent||authority==null||
         fields[9]!="cache"||fields[11]!="0"||publicationEvidence!=(fields[4]=="publication-readback"))return false;
      if(publicationEvidence)return kind==null&&walletNonce==null&&fields[7]!="-"&&fields[8]=="-"&&
        fields[10]==authority.Length.ToString(CultureInfo.InvariantCulture);
      if(fields[7]=="-"?fields[8]=="-"||walletNonce!=null:fields[8]!="-"||walletNonce==null||!access.CanSample)
        return false;
      if(Historical(fields[4]))return kind==null&&fields[10]=="8388608";
      return ContinuesVerification(fields)&&pendingObservation&&stageHash!=null&&fields[3]!=decisionId&&
        fields[10]==stageBytes.ToString(CultureInfo.InvariantCulture);
    }
    if(publicationEvidence)return false;
    if(fields[4]=="view-cache"||fields[4]=="view-retrieve")
      return !write&&kind==null&&exchange==null&&access.CanPreserve&&access.CanSample&&ProofCurrent&&
        authority!=null&&walletNonce!=null&&fields[7]!="-"&&fields[8]=="-"&&fields[10]=="8388608"&&fields[11]=="0"&&
        fields[9]==(fields[4]=="view-cache"?"cache":"retrieve");
    if(exchange!=null||!access.CanPreserve||!ProofCurrent||authority==null||fields[9]!="retrieve"||
       fields[7]=="-"&&walletNonce!=null||
       fields[7]!="-"&&(walletNonce==null||!access.CanSample))return false;
    if(!write)return kind==null&&fields[10]=="8388608"&&
      (fields[4]=="personal-review"||fields[4]=="voluntary-review");
    return ContinuesReview(fields)&&decisionId==transferId&&fields[3]!=transferId&&
      stage!=null&&PrivateStorage.Digest(stage)==stageHash&&UtcNowMs()<validUntil&&
      fields[10]==stageBytes.ToString(CultureInfo.InvariantCulture)&&fields[11]==stageBlocks.ToString(CultureInfo.InvariantCulture);
  }

  bool StartOwner(){
    if(!BuildIdentity.Operational)return true;
    EndOwner();
    try{
#if DEVELOPMENT_CANDIDATE
      // Test participation never follows from starting the application,
      // approving status, or possession of a website or wallet session.
      long stamp=ownerStamp;
      var grant=owner.ApprovedRead(stamp);
      if(!SnapshotRecent||!OwnerMatches()||!owner.Visible||
         System.Windows.Forms.MessageBox.Show(owner,
           "Development build · Use only a disposable test node and test wallet.\n\n"+
           owner.OperationFingerprint+"\n\nAllow testing on this node for this connection? "+
           "Wallet checks can send a public address to PublicNode and dRPC. Retrieval and permanent storage still require separate decisions.",
           "PinHive Connect · Private testing",System.Windows.Forms.MessageBoxButtons.YesNo,
           System.Windows.Forms.MessageBoxIcon.Warning,System.Windows.Forms.MessageBoxDefaultButton.Button2)
             !=System.Windows.Forms.DialogResult.Yes||
         !owner.Visible||!SnapshotRecent||!OwnerMatches()||stamp!=ownerStamp||
         !ReferenceEquals(grant,owner.ApprovedRead(stamp))||phase!=Phase.Idle)
        throw new InvalidDataException();
      access=new OperationalAccess(owner.OperationFingerprint,stamp,owner.ApprovedRead(stamp),grant);
#else
      access=new OperationalAccess(owner.OperationFingerprint,ownerStamp,owner.ApprovedRead(ownerStamp));
#endif
      if(!SnapshotRecent||!access.Current)throw new InvalidDataException();
      if(!access.Continuous){
        System.Windows.Forms.MessageBox.Show(owner,
          "Protected history is unavailable. You can still share status. For saved monitoring, disconnect and open Settings → Recovery.",
          "PinHive Connect");
        if(!SnapshotRecent||access==null||!access.Current)throw new InvalidDataException();
      }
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
    if(stage!=null)Array.Clear(stage,0,stage.Length);
    if(authority!=null)Array.Clear(authority,0,authority.Length);
    publicationEvidence=pendingObservation=false;publicationLimit=0;
    stage=authority=null;stageHash=walletNonce=null;stageBytes=stageBlocks=0;validUntil=0;confirmed=false;
    consentGeneration++;
    exchange?.Cancel();
    exchange=null;exchangeId=null;uploadId=null;upload.Clear();
    decisionId=kind=root=account=fingerprint=null;consentAge.Reset();proofAge.Reset();
    reviewedBytes=reviewedBlocks=sockets=exports=retrievals=pins=chainCalls=stores=appends=0;
    capacityVerified=persisted=false;
    reviewedHead=reservationHead=transferId=transferRecord=null;
  }
  bool ScopeCurrent {
    get{return Connected&&access!=null&&SnapshotRecent&&consentAge.IsRunning&&
      consentAge.ElapsedMilliseconds<(kind=="monitor-session"?300000:30000)&&
      (!(Preparing||Preserving||Viewing||Readback)||ProofCurrent)&&owner.MatchesOperationNode(this,access.Node)&&access.Current;}
  }
  bool ContinuesReview(string[] fields){
    return ScopeCurrent&&retrievals==1&&exports==1&&root==fields[6]&&
      account==fields[7].ToLowerInvariant()&&fingerprint==fields[8]&&
      (kind=="personal-review"&&fields[4]=="personal-recursive"||
       kind=="voluntary-review"&&fields[4]=="contribute-recursive");
  }
  bool ContinuesVerification(string[] fields){
    return ScopeCurrent&&exports==1&&pins==0&&root==fields[6]&&
      account==fields[7].ToLowerInvariant()&&fingerprint==fields[8]&&
      (kind=="voluntary-check"&&fields[4]=="voluntary-reconcile"||
       kind=="verify-record"&&fields[4]=="personal-reconcile");
  }
  void SetScope(string[] fields){
    // Preserve the private snapshot only across the exact matched transition.
    bool preserve=fields[4]=="personal-recursive"||fields[4]=="contribute-recursive";
    bool reviewing=fields[4]=="personal-review"||fields[4]=="voluntary-review";
    if(preserve||reviewing||ReadbackMode(fields[4])||fields[4]=="view-cache"||fields[4]=="view-retrieve"){
      if(!CanReviewPreservation(fields,preserve))throw new InvalidDataException();
      consentGeneration++;
      sockets=exports=retrievals=pins=chainCalls=stores=appends=0;
      persisted=capacityVerified=confirmed=false;reservationHead=null;
    }else ClearScope();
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
  static readonly string[] sampleOrder={"version","identity","traffic","version","identity"};
  long lastSampleStart;
  void CheckRead(string[] fields){
    if(Preparing||Preserving||Viewing||Readback){
      if(fields.Length!=9||fields[6]!="owner"||fields[7]!="-"||fields[8]!="-"||++sockets>64||
         !(fields[5]=="identity"||fields[5]=="version"||fields[5]=="roots"||fields[5]=="direct"||fields[5]=="repository"))
        throw new InvalidDataException();
      return;
    }
    int index=sockets%sampleOrder.Length;
    if(fields.Length!=9||fields[5]!=sampleOrder[index]||fields[6]!="owner"||fields[7]!="-"||fields[8]!="-"||
       !(kind=="monitor-session"||kind=="traffic-sample")||sockets>=(kind=="monitor-session"?25:5))
      throw new InvalidDataException();
    if(index==0){
      long now=consentAge.ElapsedMilliseconds;
      if(sockets>0&&now-lastSampleStart<60000)throw new InvalidDataException();
      lastSampleStart=now;
    }
    sockets++;
  }
  // Uses the same pinned operational bundle in one-shot verification mode.
  // It has no browser listener, network grant, key, paths or storage adapter.
  static async Task<string[]> InspectPacket(string header,byte[][] items,CancellationToken cancel){
    using(var files=new Bundles(true,false,true))
    using(var child=new Process{StartInfo=files.Info}){
      cancel.ThrowIfCancellationRequested();
      if(!child.Start())throw new InvalidDataException();
      Action stop=()=>{try{if(!child.HasExited)child.Kill();}catch(InvalidOperationException){}};
      try{
        using(cancel.Register(stop)){
          child.BeginErrorReadLine();
          var input=child.StandardInput.BaseStream;
          foreach(var data in items){
            var line=Encoding.ASCII.GetBytes((header==null?"":header+"\n")+Convert.ToBase64String(data)+"\n");
            header=null;
            try{await input.WriteAsync(line,0,line.Length,cancel);}
            finally{Array.Clear(line,0,line.Length);}
          }
          child.StandardInput.Close();
          var output=child.StandardOutput.BaseStream;
          var result=new byte[160];
          int used=0;
          while(used<result.Length){
            int read=await output.ReadAsync(result,used,result.Length-used,cancel);
            if(read==0)break;
            used+=read;
          }
          cancel.ThrowIfCancellationRequested();
          if(used<2||used==result.Length||result[used-1]!=10||
             !await Task.Run(()=>child.WaitForExit(1200))||child.ExitCode!=0)throw new InvalidDataException();
          return Encoding.ASCII.GetString(result,0,used-1).Split(' ');
        }
      }finally{stop();}
    }
  }

  async Task InspectCar(string phase,byte[] bytes,OperationalAccess held,CancellationToken token,Action guard){
    guard();
    var empty=new byte[0];
    var parts=new byte[13][];
    parts[0]=authority;parts[1]=bytes;
    for(int i=8;i<12;i++)parts[i]=empty; // Optional Ethereum evidence only.
    int index=2;
    foreach(var name in new[]{"version","identity","roots","direct","repository"}){
      parts[index++]=await held.Document(name,token);
      guard();
    }
    parts[index++]=held.Store.Exchange("journal",null,null);
    parts[12]=Encoding.ASCII.GetBytes(transferRecord);
    string head=PrivateStorage.Digest(parts[7]);
    bool prepare=phase=="history-open"||phase=="publication-open"||phase=="prepare"||phase=="view-local"||phase=="view-fetch";
    if(prepare)reviewedHead=head;
    else if(head!=(Readback||Viewing||phase=="stage"?reviewedHead:reservationHead))throw new InvalidDataException();
    if(!Publication&&account!="-")foreach(var method in new[]{"chain","decimals",account.Substring(2),"chain"}){
      parts[index++]=await held.Ethereum(method,account,token);
      guard();
    }
    var header=String.Join("|",new[]{phase,held.Node,root,account,fingerprint,walletNonce??"-",decisionId,
      Readback?reviewedHead:reservationHead??"-",stageHash??"-",reviewedBytes.ToString(CultureInfo.InvariantCulture),
      (Publication?publicationLimit:reviewedBlocks).ToString(CultureInfo.InvariantCulture),transferId});
    var result=await InspectPacket(header,parts,token);
    guard();
    if(PrivateStorage.Digest(held.Store.Exchange("journal",null,null))!=head)throw new InvalidDataException();
    bool historical=Readback&&!Publication;
    if(result.Length!=(prepare?2:historical?5:4)||result[0]!=(prepare?"ready":PrivateStorage.Digest(bytes)))
      throw new InvalidDataException();
    long until=Reading.Number(result[prepare?1:3],9007199254740991L);
    if(until<=UtcNowMs()||validUntil!=0&&until>validUntil)throw new InvalidDataException();
    validUntil=until;
    if(prepare)return;
    if(Publication){
      if(Reading.Number(result[1],262144)!=reviewedBytes||result[2]!="1")throw new InvalidDataException();
      return;
    }
    if(Viewing){
      if(Reading.Number(result[1],8388608)<0||Reading.Number(result[2],256)<1)throw new InvalidDataException();
      return;
    }
    int encoded=(int)Reading.Number(result[1],1048576),blocks=(int)Reading.Number(result[2],256);
    if(encoded<1||blocks<1)throw new InvalidDataException();
    if(historical){
      if(result[4]!="pending"&&result[4]!="recorded")throw new InvalidDataException();
      if(Reconciliation(kind)){
        if(!pendingObservation||result[4]!="pending"||result[0]!=stageHash||encoded!=stageBytes||
           blocks!=stageBlocks)throw new InvalidDataException();
        confirmed=true;
      }else{
        pendingObservation=result[4]=="pending";
        stageBytes=encoded;stageBlocks=blocks;stageHash=result[0];
      }
      return;
    }
    if(phase=="stage"){
      stageBytes=encoded;stageBlocks=blocks;stageHash=result[0];
    }else if(encoded!=reviewedBytes||blocks!=reviewedBlocks)throw new InvalidDataException();
  }

  async Task<byte[]> TransferCar(string[] fields,OperationalAccess held,CancellationTokenSource pending){
    var token=pending.Token;
    long generation=consentGeneration;
    string expectedRecord=transferRecord;
    Action guard=()=>{
      token.ThrowIfCancellationRequested();
      if(!ReferenceEquals(pending,exchange)||!ReferenceEquals(access,held)||generation!=consentGeneration||
         !ScopeCurrent||!held.CanPreserve||authority==null||validUntil!=0&&UtcNowMs()>=validUntil||
         expectedRecord!=null&&held.Store.Usage().Record()!=expectedRecord)
        throw new InvalidDataException();
    };
    guard();
    if(fields.Length!=8||fields[6]!=root||(!capacityVerified&&kind!="view-cache"&&!Readback))throw new InvalidDataException();
    if(fields[4]=="import"){
      if(!Preserving||!persisted||stage==null||pins!=0||exports!=0||fields[7]!=stageHash||decisionId==transferId||
         fields[5]!=decisionId||!held.Capacity(stage.Length))throw new InvalidDataException();
      pins++; // Consume before dispatch. A missing acknowledgment stays unresolved.
      Action reserve=()=>{
        guard();
        if(stage==null||PrivateStorage.Digest(stage)!=stageHash||!held.Capacity(stage.Length)||
          PrivateStorage.Digest(held.Store.Exchange("journal",null,null))!=reservationHead)
          throw new InvalidDataException();
      };
      reserve();
      await InspectCar("commit",stage,held,token,reserve);
      reserve();
      await held.Import(stage,stageHash,root,token,()=>{
        reserve();
        if(!held.Capacity(stage.Length,true))throw new InvalidDataException();
        guard();
      });
      reserve();
      return Encoding.ASCII.GetBytes("pinned");
    }
    int limit=(int)Reading.Number(fields[7],8388608);
    if(Readback){
      if(fields[5]!="cache"||exports!=0||pins!=0||retrievals!=0||limit<1||
         (!Publication&&(limit!=8388608||reviewedHead==null)))throw new InvalidDataException();
      exports++;
      if(Publication){
        publicationLimit=limit;
        transferId=decisionId;
        expectedRecord=transferRecord=held.Store.Usage().Record();
        await InspectCar("publication-open",new byte[0],held,token,guard);
      }
      var local=await held.Export(root,true,limit,token,guard);
      try{
        await InspectCar(Publication?"publication-check":Reconciliation(kind)?"history-close":"history-check",local,held,token,guard);
        guard();
        return local;
      }catch{Array.Clear(local,0,local.Length);throw;}
    }
    if(limit!=8388608)throw new InvalidDataException();
    if(fields[5]=="retrieve"){
      if((!Preparing&&kind!="view-retrieve")||retrievals!=0||exports!=0||reviewedBytes!=limit||!held.Capacity(limit))
        throw new InvalidDataException();
      retrievals++;
      var allowance=held.Store.Usage();
      transferId=decisionId;
      expectedRecord=transferRecord=allowance.Record();
      await InspectCar(Viewing?"view-fetch":"prepare",new byte[0],held,token,guard);
      guard();
      var booked=held.Store.ReserveTransfer(allowance.Revision,transferId,limit,Viewing);
      expectedRecord=transferRecord=booked.Record();
      guard();
      // Count only the first CAR response. Local verification and multipart
      // upload are loopback work. A failed read leaves a full persistent hold.
      var download=await held.Export(root,false,booked.Reserved,token,
        ()=>{guard();if(!held.Capacity(limit,true))throw new InvalidDataException();guard();});
      guard();
      var settled=held.Store.FinishTransfer(booked.Revision,transferId,download.Length);
      expectedRecord=transferRecord=settled.Record();
      guard();
      if(Viewing)await InspectCar("view-downloaded",download,held,token,guard);
      return download;
    }
    if(Viewing){
      if(fields[5]!="cache"||exports!=0||retrievals!=(kind=="view-cache"?0:1))throw new InvalidDataException();
      exports++;
      if(kind=="view-cache"){
        transferId=decisionId;
        expectedRecord=transferRecord=held.Store.Usage().Record();
        await InspectCar("view-local",new byte[0],held,token,guard);
      }
      var cached=await held.Export(root,true,limit,token,guard);
      try{
        await InspectCar(kind=="view-cache"?"view-cached":"view-readback",cached,held,token,guard);
        guard();
        return cached;
      }catch{Array.Clear(cached,0,cached.Length);throw;}
    }
    if(fields[5]!="cache"||exports!=0||!(Preparing&&retrievals==1||Preserving&&pins==1&&persisted))
      throw new InvalidDataException();
    exports++;
    var car=await held.Export(root,true,limit,token,guard);
    try{
      guard();
      await InspectCar(Preparing?"stage":"confirm",car,held,token,guard);
      guard();
      if(Preparing)stage=car;
      else confirmed=true;
      return car;
    }catch{Array.Clear(car,0,car.Length);throw;}
  }
  async void Broker(string id,string[] fields,string uploadText){
    var token=new CancellationTokenSource(fields[4]=="import"||fields[4]=="export"?29000:6000);
    exchange=token;exchangeId=id;
    var held=access;
    try{
      if(fields[4]=="challenge"||fields[4]=="evidence"||fields[4]=="publication"){
        if(fields.Length!=5||kind!=null||!Connected||!SnapshotRecent||!held.CanPreserve||authority!=null)
          throw new InvalidDataException();
        string value;
        if(fields[4]=="challenge"){
          if(uploadText.Length!=0||!held.CanSample)throw new InvalidDataException();
          var random=new byte[32];
          using(var rng=System.Security.Cryptography.RandomNumberGenerator.Create())rng.GetBytes(random);
          value=walletNonce=PrivateStorage.Digest(random);
          proofAge.Restart();
        }else{
          publicationEvidence=fields[4]=="publication";
          if(publicationEvidence&&walletNonce!=null)throw new InvalidDataException();
          if(walletNonce==null)proofAge.Restart();
          if(!ProofCurrent)throw new InvalidDataException();
          authority=Convert.FromBase64String(uploadText);
          if(authority.Length<1||authority.Length>(publicationEvidence?262144:16384))throw new InvalidDataException();
          value="bound";
        }
        Send("reply "+id+" part "+Convert.ToBase64String(Encoding.ASCII.GetBytes(value)));
        Send("reply "+id+" done");
        return;
      }
      if(!ScopeCurrent||fields[4]!="save"&&uploadText.Length!=0)throw new InvalidDataException();
      byte[] result;
      switch(fields[4]){
        case "export":case "import":
          result=await TransferCar(fields,held,token);
          break;
        case "read":
          CheckRead(fields);
          result=await held.Read(fields[5],token.Token);
          break;
        case "capacity":
          if(fields.Length!=7||!(fields[5]=="pin"&&(kind=="personal-recursive"||kind=="contribute-recursive")||
            fields[5]=="retrieve"&&(kind=="personal-review"||kind=="voluntary-review"||kind=="view-retrieve")))
            throw new InvalidDataException();
          long requested=long.Parse(fields[6],NumberStyles.None,CultureInfo.InvariantCulture);
          if(capacityVerified||requested!=reviewedBytes||!Preparing&&!Preserving&&kind!="view-retrieve")throw new InvalidDataException();
          if(Preparing||kind=="view-retrieve")await held.BindStorage(token.Token,()=>{
            if(!ReferenceEquals(exchange,token)||!ReferenceEquals(held,access)||!ScopeCurrent||!Preparing&&kind!="view-retrieve")
              throw new InvalidDataException();
          });
          capacityVerified=held.Capacity(requested);
          if(!capacityVerified)throw new InvalidDataException();
          result=Encoding.ASCII.GetBytes("allowed");break;
        case "ethereum":
          if(fields.Length!=6||account=="-"||Publication||chainCalls>=48||
             fields[5]!=(chainCalls%4==1?"decimals":chainCalls%4==2?account.Substring(2):"chain"))
            throw new InvalidDataException();
          result=await held.Ethereum(fields[5],account,token.Token);break;
        case "load":case "save":
          if(!held.Continuous)throw new InvalidDataException();
          bool saving=fields[4]=="save";
          if(++stores>36||fields.Length!=(saving?7:6)||saving&&!Token(fields[6],64))throw new InvalidDataException();
          string name=fields[5];
          bool journal=name=="journal";
          bool writing=kind=="personal-recursive"||kind=="contribute-recursive";
          bool reconcile=kind=="voluntary-reconcile"||kind=="personal-reconcile";
          if(journal?(!(writing||reconcile||kind=="personal-review"||kind=="voluntary-review"||kind=="voluntary-check"||kind=="verify-record")||
            saving&&!(reconcile&&exports==1||writing&&capacityVerified)):name!="traffic"||kind!="monitor-session")throw new InvalidDataException();
          if(journal&&Historical(kind)&&reviewedHead==null){
            transferId=decisionId;
            transferRecord=held.Store.Usage().Record();
            await InspectCar("history-open",new byte[0],held,token.Token,()=>{
              token.Token.ThrowIfCancellationRequested();
              if(!ReferenceEquals(exchange,token)||!ReferenceEquals(access,held)||!ScopeCurrent||
                 !Historical(kind)||held.Store.Usage().Record()!=transferRecord)throw new InvalidDataException();
            });
          }
          byte[] body=saving?Convert.FromBase64String(uploadText):null;
          if(saving&&journal){
            if(++appends>2)throw new InvalidDataException();
            string row=Encoding.ASCII.GetString(body).TrimEnd('\n');
            row=row.Substring(row.LastIndexOf('\n')+1);
            if(reconcile){
              if(appends!=1||!confirmed||!pendingObservation||fields[6]!=reviewedHead||!ProofCurrent||
                 held.Store.Usage().Record()!=transferRecord||!PrivateStorage.MatchesObservation(body,root,fields[6],fingerprint))
                throw new InvalidDataException();
            }else if(!persisted){
              string subject=fingerprint=="-"?"null":"\""+fingerprint+"\"";
              if(stage==null||fields[6]!=reviewedHead||held.Store.Usage().Record()!=transferRecord||
                 !row.EndsWith("\"carDigest\":\""+stageHash+"\",\"fingerprint\":"+subject+"}",StringComparison.Ordinal)||
                 !row.Contains("\"bytes\":"+reviewedBytes.ToString(CultureInfo.InvariantCulture)+",\"blocks\":"+reviewedBlocks.ToString(CultureInfo.InvariantCulture)+",")||
                 !row.Contains("\"id\":\""+decisionId+"\"")||!row.Contains("\"cid\":\""+root+"\"")||
                !row.Contains("\"nodeHash\":\""+held.Node+"\""))throw new InvalidDataException();
            }else if(!confirmed||UtcNowMs()>=validUntil||pins!=1||exports!=1||fields[6]!=reservationHead||!row.StartsWith("{\"verifiedAt\":",StringComparison.Ordinal))throw new InvalidDataException();
          }
          string usage=journal&&Readback?transferRecord:null;
          string expected=saving?fields[6]:usage!=null?reviewedHead:null;
          if(journal&&Readback&&(expected==null||usage==null))throw new InvalidDataException();
          result=await Task.Run(()=>held.Store.Exchange(name,expected,body,usage,token.Token),token.Token);
          if(saving&&reconcile&&ReferenceEquals(token,exchange)){
            reviewedHead=Encoding.ASCII.GetString(result);
            pendingObservation=false;
          }
          if(saving&&journal&&!reconcile&&!persisted&&ReferenceEquals(token,exchange)){
            reservationHead=Encoding.ASCII.GetString(result);
            persisted=true;
          }
          break;
        default:throw new InvalidDataException();
      }
      if(!ReferenceEquals(exchange,token)||!ScopeCurrent||token.IsCancellationRequested)throw new InvalidDataException();
      if(fields[4]=="ethereum")chainCalls++;
      string text=Convert.ToBase64String(result);
      for(int i=0;i<text.Length;i+=6144){
        // Let cancellation and revocation reach the UI during a large export.
        if(i>0&&i%(6144*32)==0){
          await Task.Yield();
          if(!ReferenceEquals(exchange,token)||!ScopeCurrent||token.IsCancellationRequested)
            throw new InvalidDataException();
        }
        Send("reply "+id+" part "+text.Substring(i,Math.Min(6144,text.Length-i)));
      }
      Send("reply "+id+" done");
    }catch{
      if(Connected&&ReferenceEquals(exchange,token)){
        if(fields[4]=="read"||fields[4]=="ethereum"||Preparing||Preserving||Viewing||Readback||fields[4]=="publication"||fields[4]=="challenge"||fields[4]=="evidence")ClearScope();
        Send("reply "+id+" deny");
      }
    }finally{
      if(ReferenceEquals(exchange,token)){exchange=null;exchangeId=null;}
      token.Dispose();
    }
  }
}

/* START: Local continuity decisions. No website or worker request can reach these controls. */
public sealed partial class LocalWindow {
  System.Windows.Forms.Button recoveryButton;

  bool CanRecover(string node,long stamp){
    return BuildIdentity.Operational&&resetting&&!blocked&&!closing&&Visible&&Current==null&&
      !(website?.Active??false)&&HasVerifiedIdentity&&HasScopedRead&&expected==node&&
      MatchedAt.HasValue&&DateTime.UtcNow>=MatchedAt.Value&&(DateTime.UtcNow-MatchedAt.Value).TotalSeconds<90&&
      age.IsRunning&&age.Elapsed.TotalSeconds<90&&
      IdentityResult.OwnerStamp==stamp&&stamp!=0&&Desktop.Owner()==stamp;
  }
  void ReviewRecovery(){
    string node=expected;
    long stamp=IdentityResult==null?0:IdentityResult.OwnerStamp;
    try{
      if(!CanRecover(node,stamp)){
        settingFeedback.Text="Disconnect and verify your node within 90 seconds of recovery.";return;
      }
      // Snapshot can finish a previously committed rename. Require a current
      // local authorization before inspecting storage and at confirmation.
      readAccess.Require(node,stamp);
      var store=new PrivateStorage(node);
      bool ready=store.Ready(),blank=!ready&&store.Blank();
      using(var dialog=new System.Windows.Forms.Form{Text="PinHive Connect · Recovery",
        ClientSize=new System.Drawing.Size(530,202),FormBorderStyle=System.Windows.Forms.FormBorderStyle.FixedDialog,
        MaximizeBox=false,MinimizeBox=false,ShowInTaskbar=false,StartPosition=System.Windows.Forms.FormStartPosition.CenterParent,
        BackColor=raised,ForeColor=paper}){
        TextAt(dialog,
          (ready?"Protected history is available. Export a fresh copy after changes. Review held transfers in Resources. Keep uncertain pin records for independent review.":
          blank?"No local history found. Restore your latest backup. Start only if you independently confirmed this node has never used Connect storage.":
          "History is incomplete. Only matching missing files can be restored. Preserve conflicts for review. Pinning stays blocked.")+
          "\n\nRecovery covers pin records, allowances and activity. It never retries or gives credit.",16,12,498,120,10,paper);
        var transfer=ActionButton(dialog,ready?"Export encrypted copy":"Restore encrypted copy",16,144,230);
        var start=ActionButton(dialog,"Confirm first use",260,144,245);
        start.Visible=blank;
        transfer.DialogResult=System.Windows.Forms.DialogResult.OK;
        start.DialogResult=System.Windows.Forms.DialogResult.Yes;
        var choice=dialog.ShowDialog(this);
        if(choice==System.Windows.Forms.DialogResult.Yes&&blank){
          if(!ConfirmRecovery("Only for a new node with no previous Connect operations. If any files were lost, cancel and restore instead.\n\nI independently verified first use for node "+node+". Initialize protected history?"))return;
          if(!CanRecover(node,stamp))throw new InvalidDataException();
          readAccess.Require(node,stamp);
          store.Initialize();
          settingFeedback.Text="History initialized. Verify and connect again.";
        }else if(choice==System.Windows.Forms.DialogResult.OK){
          TransferHistory(store,node,stamp,ready);
        }
      }
    }catch{
      settingFeedback.Text="Recovery stopped. Preserve the existing records.";
      System.Windows.Forms.MessageBox.Show(this,"Check the node, recovery key, destination and surviving evidence. A conflicting or interrupted record needs independent review. Never delete records to retry.","PinHive Connect");
    }
  }
  bool ConfirmRecovery(string text){
    return System.Windows.Forms.MessageBox.Show(this,text,"PinHive Connect",System.Windows.Forms.MessageBoxButtons.YesNo,
      System.Windows.Forms.MessageBoxIcon.Warning,System.Windows.Forms.MessageBoxDefaultButton.Button2)==System.Windows.Forms.DialogResult.Yes;
  }
  void TransferHistory(PrivateStorage store,string node,long stamp,bool save){
    using(System.Windows.Forms.FileDialog picker=save?(System.Windows.Forms.FileDialog)new System.Windows.Forms.SaveFileDialog():
      new System.Windows.Forms.OpenFileDialog{Multiselect=false,CheckFileExists=true}){
      picker.DefaultExt="phrecovery";picker.Filter="PinHive recovery (*.phrecovery)|*.phrecovery";
      picker.RestoreDirectory=true;picker.DereferenceLinks=false;
      if(picker.ShowDialog(this)!=System.Windows.Forms.DialogResult.OK)return;
      if(!save&&!ConfirmRecovery("Restore only your independently retained latest copy for "+node+"? A complete local loss can hide rollback. Cancel if later operations may exist or freshness is uncertain."))return;
      byte[] key=save?RecoveryArchive.Random(32):null;
      try{
        using(var dialog=new System.Windows.Forms.Form{Text="PinHive Connect · Recovery key",
          ClientSize=new System.Drawing.Size(550,232),FormBorderStyle=System.Windows.Forms.FormBorderStyle.FixedDialog,
          MaximizeBox=false,MinimizeBox=false,ShowInTaskbar=false,StartPosition=System.Windows.Forms.FormStartPosition.CenterParent,
          BackColor=raised,ForeColor=paper}){
          TextAt(dialog,save?
            "Keep this one-time key separately offline. Anyone with both items can read the history. Type the key below to confirm.\n\n"+Convert.ToBase64String(key):
            "Enter the separate key for this export. Never enter a wallet recovery phrase, IPFS key or password.",16,12,518,104,10,paper);
          var input=new System.Windows.Forms.TextBox{MaxLength=44,UseSystemPasswordChar=true,ShortcutsEnabled=false,
            Bounds=new System.Drawing.Rectangle(18,122,508,30),AccessibleName="PinHive recovery export key"};
          dialog.Controls.Add(input);
          var confirm=ActionButton(dialog,save?"Save new copy":"Restore missing files",16,172,236);
          confirm.DialogResult=System.Windows.Forms.DialogResult.OK;
          if(dialog.ShowDialog(this)!=System.Windows.Forms.DialogResult.OK)return;
          if(input.Text.Length!=44)throw new InvalidDataException();
          if(!save)key=Convert.FromBase64String(input.Text);
          if(key.Length!=32||Convert.ToBase64String(key)!=input.Text)throw new InvalidDataException();
          input.Clear();
        }
        if(!CanRecover(node,stamp))throw new InvalidDataException();
        readAccess.Require(node,stamp);
        RecoveryArchive.FileTransfer(picker.FileName,store,node,key,save);
        settingFeedback.Text=save?"Encrypted copy saved. Keep the key separate.":"History restored. Check pending operations.";
      }finally{if(key!=null)Array.Clear(key,0,key.Length);}
    }
  }
}
/* END: Local continuity decisions */
