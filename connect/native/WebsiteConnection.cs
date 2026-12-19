using System;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Windows.Forms;

/* START: Website authorization inside the native window */
sealed partial class WebsiteConnection : IDisposable {
  internal const string Origin="http://127.0.0.1:49770";
  enum Phase { Starting, Idle, Launching, Waiting, Review, Deciding, Ending, Connected, Stopped }
  readonly LocalWindow owner;
  readonly Timer timer=new Timer {Interval=200};
  readonly Stopwatch lifetime=new Stopwatch(),requestAge=new Stopwatch(),observationAge=new Stopwatch(),ownerAge=new Stopwatch();
  readonly Label status,code,countdown;
  readonly Button allow,reject;
  readonly CheckBox matched, shareCids, shareTraffic;
  Bundles bundle;
  Process worker;
  string channel,pending,displayedCode,kuboVersion;
  int sent,received,seconds,remainingSnapshot;
  long observedAt,ownerStamp;
  bool connectWhenReady, guestWhenReady, includeCids, includeTraffic, lastSnapshotRecent;
  string endingMessage;
  Phase phase;
  Observation detailCheck;

  internal readonly Panel View;
  internal readonly Button Cancel;
  internal bool Connected {get{return phase==Phase.Connected;}}
  internal bool CheckingDetails {get{return detailCheck!=null;}}
  internal bool Active {get{return connectWhenReady||(phase!=Phase.Starting&&phase!=Phase.Idle&&phase!=Phase.Stopped);}}
  internal bool SnapshotRecent {
    get {
      long age=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()-observedAt;
      return observationAge.ElapsedMilliseconds<remainingSnapshot&&age>=0&&age<90000;
    }
  }

  internal WebsiteConnection(LocalWindow owner){
    this.owner=owner;
    View=owner.Block(56,426);
    View.Visible=false;
    owner.TextAt(View,BuildIdentity.Operational?"Allow status and review requests?":"Allow read-only access?",20,14,408,42,16,owner.paper,true);
    owner.TextAt(View,Origin,20,56,408,29,10,owner.historical,true);
    status=owner.TextAt(View,"Starting the local website…",20,99,408,64,10,owner.muted);
    code=owner.TextAt(View,"",20,171,252,54,22,owner.lime,true);
    code.BackColor=owner.raised;
    code.Visible=false;
    code.TextAlign=ContentAlignment.MiddleCenter;
    code.AccessibleName="Verification code";
    countdown=owner.TextAt(View,"",277,185,151,30,10,owner.historical,true);
    countdown.AccessibleName="Approval time remaining";
    matched=new CheckBox{Text="The address and code match my PinHive tab.",Bounds=new Rectangle(20,231,408,45),
      ForeColor=owner.paper,Font=new Font("Segoe UI",10),Visible=false};
    View.Controls.Add(matched);
    shareCids=ShareOption("Include pinned CIDs (content addresses)",279);
    shareTraffic=ShareOption("Include my latest activity sample",309);
    reject=owner.ActionButton(View,"Reject",20,373,104);reject.Visible=false;
    Cancel=owner.ActionButton(View,"Cancel connection",132,373,155);
    allow=owner.ActionButton(View,"Approve",295,373,133,true);allow.Visible=false;
    matched.TabIndex=0;shareCids.TabIndex=1;shareTraffic.TabIndex=2;
    reject.TabIndex=3;Cancel.TabIndex=4;allow.TabIndex=5;
#if PIN_LAB && QUALIFICATION
    BindOfflineReview();
#else
    allow.Click+=(s,e)=>Approve();
    reject.Click+=(s,e)=>Reject();
    Cancel.Click+=(s,e)=>Revoke("Connection cancelled.");
    timer.Tick+=(s,e)=>Tick();
#endif
    matched.CheckedChanged+=(s,e)=>RefreshApproval();
  }

  CheckBox ShareOption(string label,int top){
    var option=new CheckBox{Text=label,Bounds=new Rectangle(20,top,408,26),
      ForeColor=owner.paper,Font=new Font("Segoe UI",10),Visible=false};
    View.Controls.Add(option);
    return option;
  }

  internal void Start(){
    lifetime.Start();
    try{
      bundle=new Bundles(true);
      byte[] nonce=new byte[32];
      using(var random=RandomNumberGenerator.Create())random.GetBytes(nonce);
      channel=BitConverter.ToString(nonce).Replace("-","").ToLowerInvariant();
      var child=new Process{StartInfo=bundle.Info};
      child.OutputDataReceived+=(s,e)=>{
        if(owner.IsDisposed)return;
        try{owner.BeginInvoke((Action)(()=>Receive(e.Data)));}catch(InvalidOperationException){}
      };
      try{child.Start();}catch{child.Dispose();throw;}
      worker=child;worker.BeginErrorReadLine();worker.BeginOutputReadLine();
      worker.StandardInput.WriteLine("HELLO "+channel+" STATIC");
      timer.Start();
    }catch{Fail();}
  }

  // A guest receives only the fixed local root, after our worker confirms binding.
  internal void OpenGuest(){
    if(Active)return;
    if(phase==Phase.Starting){guestWhenReady=true;return;}
    if(phase!=Phase.Idle||!owner.Visible||owner.WindowState==FormWindowState.Minimized)return;
    try{
      using(var browser=Process.Start(new ProcessStartInfo(Origin+"/"){UseShellExecute=true})){}
    }catch{owner.WebsiteEnded(this,"Browser unavailable. Use Copy guest address to open PinHive manually.");}
  }

  internal void Launch(){
    guestWhenReady=false;
    if(phase==Phase.Starting){
      connectWhenReady=true;
      status.Text="Starting local PinHive. The browser will open when it is ready.";
      return;
    }
    if(phase!=Phase.Idle)return;
    var reading=owner.IdentityResult;
    if(reading==null||!ApplyObservation(reading)){
      owner.WebsiteEnded(this,"Verify your node again before connecting.");return;
    }
    if(!OwnerMatches()){
      owner.Fail("changed");
      owner.WebsiteEnded(this,"IPFS Desktop changed or stopped. Check the node identity in Settings.");
      return;
    }
    if(!StartOwner())return;
    phase=Phase.Launching;
    status.Text="Preparing a one-time browser connection…";
    lifetime.Restart();
    timer.Interval=200;timer.Start();
    SendObservation("launch");
  }

  bool ApplyObservation(Reading reading){
    long observed, remaining;
    if(!owner.TryWebsiteStatus(out observed,out remaining)||reading.OwnerStamp==0||!BuildIdentity.QualifiedKubo(reading.Version))return false;
    observedAt=observed;remainingSnapshot=(int)remaining;kuboVersion=reading.Version;ownerStamp=reading.OwnerStamp;
    observationAge.Restart();ownerAge.Restart();
    return true;
  }

  internal void RefreshObservation(Reading reading){
    if(!Connected)return;
    if(reading.OwnerStamp!=ownerStamp||reading.Version!=kuboVersion||!OwnerMatches()){
      Revoke("The node changed. Verify and authorize again.",true);return;
    }
    if(ApplyObservation(reading))SendObservation("refresh");
  }

  bool OwnerMatches(){
    try{return ownerStamp!=0&&Desktop.Owner()==ownerStamp;}catch{return false;}
  }

  void SendObservation(string action){
    Send(action+" "+observedAt.ToString(CultureInfo.InvariantCulture)+" "+
      remainingSnapshot.ToString(CultureInfo.InvariantCulture)+" "+kuboVersion+
      (action=="launch"&&BuildIdentity.Operational&&owner.VerifiedPeerId.Length>0?
        " "+owner.VerifiedPeerId+" "+LocalWindow.BuildVersion:""));
  }

  static bool Token(string value,int digits){
    return value.Length==digits&&Regex.IsMatch(value,@"\A[0-9a-f]+\z");
  }

  void Receive(string line){
    if(phase==Phase.Stopped)return;
    if(line==null||line.Length>(BuildIdentity.Operational?6400:640)){Fail();return;}
    var fields=line.Split('|');
    if(fields.Length<3||fields[0]!=channel||fields[1]!=(++received).ToString(CultureInfo.InvariantCulture)){Fail();return;}
    if(BrokerFrame(fields))return;
    if(line.Length>640){Fail();return;}
    if(fields[2]=="operation-review"){
      if(!BuildIdentity.Operational||access==null){Fail();return;}
      if(phase==Phase.Connected)ReviewOperation(fields);
      else if(phase!=Phase.Ending)Fail();
      return;
    }
    if(line.Length>270){Fail();return;}
    if(phase==Phase.Starting&&received==1&&fields[2]=="site"&&fields.Length==3){
      phase=Phase.Idle;
      timer.Stop();
      bool queued=connectWhenReady;
      connectWhenReady=false;
      if(queued)Launch();
      else if(guestWhenReady){guestWhenReady=false;OpenGuest();}
      return;
    }
    if(phase==Phase.Launching&&fields[2]=="ready"&&fields.Length==5&&Token(fields[3],130)&&
        fields[3].StartsWith("04",StringComparison.Ordinal)&&Token(fields[4],64)){
      if(!SnapshotRecent){Revoke("The node check expired. Verify it again before connecting.");return;}
      phase=Phase.Waiting;
      status.Text="Compare the address and code with the new PinHive tab.";
      OpenAuthorizationTab(fields[3],fields[4]);
      return;
    }
    if(phase==Phase.Waiting&&fields[2]=="approval"&&fields.Length==6&&Token(fields[3],64)&&Regex.IsMatch(fields[4],@"\A[0-9A-F]{8}\z")&&
        int.TryParse(fields[5],NumberStyles.None,CultureInfo.InvariantCulture,out seconds)&&seconds>0&&seconds<=BuildIdentity.ApprovalMs/1000){
      phase=Phase.Review;pending=fields[3];displayedCode=fields[4];requestAge.Restart();
      status.Text="Share your public Peer ID, pin counts and storage usage for up to 8 hours. Reject unexpected requests or any address or code mismatch.";
      code.Visible=allow.Visible=reject.Visible=matched.Visible=true;
      shareCids.Visible=shareTraffic.Visible=true;
      owner.DrawApprovalAttention();
      RefreshApproval();return;
    }
    if(fields.Length==3&&fields[2]=="connected"&&phase==Phase.Deciding){
      if(!OwnerMatches()){
        Revoke("The node changed before authorization finished.",true);
        return;
      }
      phase=Phase.Connected;
      lastSnapshotRecent=true;timer.Interval=1000;
      owner.WebsiteAuthorized(this);
      return;
    }
    if(fields.Length==4&&fields[2]=="read-request"&&Token(fields[3],64)){
      if(phase==Phase.Connected)ReadAndShare(fields[3],false);
      return;
    }
    if(fields.Length==3&&fields[2]=="ended"&&phase!=Phase.Starting){
      if(phase==Phase.Idle)return;
      var message=endingMessage??(phase==Phase.Connected?"Website access ended. Browsing is still available.":
        SnapshotRecent?"Connection was rejected or expired.":"The node check expired. Choose Verify and connect to continue.");
      ReturnToGuest(message);
      return;
    }
    if(fields.Length==4&&fields[2]=="unavailable"&&(phase==Phase.Launching||phase==Phase.Ending)){
      if(fields[3]=="port-busy")ReturnToGuest("The connection port is busy. Close any older PinHive session and try again.");
      else if(fields[3]=="snapshot-rejected")ReturnToGuest("The node check could not be accepted. Verify your node again.");
      else if(fields[3]=="snapshot-clock")ReturnToGuest("The node check appears to be in the future. Check the system clock and verify again.");
      else if(fields[3]=="snapshot-version")ReturnToGuest("This Kubo version is not qualified for sharing. Check the IPFS Desktop version.");
      else if(fields[3]=="snapshot-expired")ReturnToGuest("The node check expired before sharing. Choose Verify and connect.");
      else if(fields[3]=="bridge-unavailable")ReturnToGuest("The local connection service could not start. Reopen PinHive Connect and try again.");
      else Fail();
      return;
    }
    // A private reply may already be queued when the owner revokes or the check expires.
    if(phase==Phase.Ending&&(fields[2]=="approval"||fields[2]=="ready"||fields[2]=="connected"))return;
    Fail();
  }

  bool reviewingOperation;
  // An expired native question must not remain actionable after the browser stops waiting.
  // The caller rechecks the complete scope and node after the modal loop returns.
  bool AskOperation(string detail,Stopwatch elapsed,long generation){
    using(var question=new Form {Text="PinHive Connect",StartPosition=FormStartPosition.CenterParent,
      FormBorderStyle=FormBorderStyle.FixedDialog,MinimizeBox=false,MaximizeBox=false,ShowInTaskbar=false,
      Font=SystemFonts.MessageBoxFont,ClientSize=new Size(476,366),AutoScaleMode=AutoScaleMode.Font})
    using(var clock=new Timer {Interval=200}){
      var body=new TextBox {ReadOnly=true,Multiline=true,WordWrap=true,ScrollBars=ScrollBars.Vertical,
        Text=detail.Replace("\n","\r\n"),Bounds=new Rectangle(12,12,452,296),TabStop=false,
        BackColor=SystemColors.Window,AccessibleName="Review this request"};
      var remaining=new Label {Bounds=new Rectangle(12,320,220,32),TextAlign=ContentAlignment.MiddleLeft};
      var decline=new Button {Text="No",Bounds=new Rectangle(360,320,104,32),DialogResult=DialogResult.No,TabIndex=0};
      var accept=new Button {Text="Yes",Bounds=new Rectangle(246,320,104,32),DialogResult=DialogResult.Yes,Enabled=false,TabIndex=1};
      question.Controls.AddRange(new Control[]{body,remaining,decline,accept});
      question.CancelButton=decline;
      question.ActiveControl=decline;
      EventHandler update=(s,e)=>{
        long left=30000-elapsed.ElapsedMilliseconds;
        if(left<=0||!Connected||!SnapshotRecent||generation!=consentGeneration||owner.IsDisposed||
           !owner.Visible||owner.WindowState==FormWindowState.Minimized){
          accept.Enabled=false;
          question.DialogResult=DialogResult.No;
          return;
        }
        remaining.Text="Review time left · "+((left+999)/1000)+" s";
        accept.Enabled=elapsed.ElapsedMilliseconds>=1000;
      };
      question.Shown+=update;
      clock.Tick+=update;
      owner.DrawApprovalAttention();
      try{
        clock.Start();
        return question.ShowDialog(owner)==DialogResult.Yes;
      }finally{
        clock.Stop();
        owner.ClearApprovalAttention();
      }
    }
  }

  void ReviewOperation(string[] fields){
    // Fixed machine vocabulary only. Do not show publisher text, HTML, paths
    // or URLs received from a site. A read approval never authorizes a pin.
    if(fields.Length!=12||!Token(fields[3],64)||!Token(fields[5],64)||reviewingOperation||
       !Regex.IsMatch(fields[6],@"\A(-|[a-zA-Z0-9]{32,160})\z")||
       !Regex.IsMatch(fields[7],@"\A(-|0x[0-9a-fA-F]{40})\z")||
       !Regex.IsMatch(fields[8],@"\A(-|0x[0-9a-f]{64})\z")||
       (fields[9]!="cache"&&fields[9]!="retrieve")||
       !Regex.IsMatch(fields[10],@"\A[0-9]{1,9}\z")||!Regex.IsMatch(fields[11],@"\A[0-9]{1,4}\z")){
      Fail();return;
    }
    string title;
    switch(fields[4]){
      case "view-cache":title="Inspect cached content only";break;
      case "view-retrieve":title="Retrieve and inspect content without pinning";break;
      case "voluntary-check":title="Verify this contribution against the local record";break;
      case "verify-record":title="Verify local pin and saved evidence";break;
      case "personal-reconcile":case "voluntary-reconcile":
        title="Check the existing pin again and close its uncertain record without retry or credit";break;
      case "publication-readback":title="Verify a signed publication on this node";break;
      case "traffic-sample":title="Share one traffic sample";break;
      case "monitor-session":title="Sample traffic every minute for this verification session and save accounting history on this PC";break;
      case "personal-review":case "voluntary-review":title="Retrieve and check content before a separate pin decision";break;
      case "personal-recursive":title="Pin this content recursively on your node";break;
      case "contribute-recursive":title="Contribute storage by pinning this request recursively";break;
      default:Fail();return;
    }
    bool write=fields[4].EndsWith("-recursive",StringComparison.Ordinal);
    bool traffic=fields[4]=="traffic-sample"||fields[4]=="monitor-session";
    // Refuse content prompts unless the owner independently admits this transition.
    if(access==null||(traffic?(!access.CanSample||fields[4]=="monitor-session"&&!access.Continuous):
       !CanReviewPreservation(fields,write))){
      Fail();return;
    }
    bool retrieving=write||fields[4]=="view-retrieve"||fields[4]=="personal-review"||fields[4]=="voluntary-review";
    int bytes=int.Parse(fields[10],CultureInfo.InvariantCulture),blocks=int.Parse(fields[11],CultureInfo.InvariantCulture);
    if((traffic!=(fields[6]=="-"))||(traffic!=(bytes==0))||(retrieving!=(fields[9]=="retrieve"))||
       (write!=(blocks>0))||(write&&(bytes>1048576||blocks>256))||
       (fields[4].StartsWith("voluntary-",StringComparison.Ordinal)||fields[4]=="contribute-recursive")!=(fields[8]!="-")||
       (fields[8]=="-")!=(fields[7]!="-")){Fail();return;}
    bool yes=false;
    // Only a validated, user-requested operation may restore its paired window.
    if(Connected&&SnapshotRecent&&owner.Visible&&owner.WindowState==FormWindowState.Minimized&&
       owner.Current==null&&detailCheck==null&&OwnerMatches()&&owner.MatchesOperationNode(this,fields[5])){
      owner.WindowState=FormWindowState.Normal;
    }
    if(Connected&&SnapshotRecent&&OwnerMatches()&&owner.MatchesOperationNode(this,fields[5])&&owner.Visible&&
        owner.WindowState!=FormWindowState.Minimized&&owner.Current==null&&detailCheck==null){
      var elapsed=Stopwatch.StartNew();
      var generation=consentGeneration;
      reviewingOperation=true;
      try{
        string detail=title+"?\n\n"+(traffic?"":("CID  "+fields[6]+"\n"+
          (write?"Encoded bytes  ":"Read limit or publication bytes  ")+fields[10]+"\n"+
          (write?"Verified CAR SHA-256  "+stageHash+"\n":"")))+
          (fields[7]=="-"?"Request  "+fields[8]:fields[4]=="publication-readback"?"Publisher  "+fields[7]:
            "Account  "+fields[7]+"\nPublicNode and dRPC will see this address and your IP for MOOP checks.")+
          "\nNode  "+fields[5]+"\n\n"+
          (write?"The full encoded size counts toward PinHive storage, including shared blocks. No automatic retry.":
          fields[9]=="retrieve"?"Connect checks the local repository layout and counts retrieved CAR bytes. IPFS may use more network traffic and disk space. No pin.":
          ReadbackMode(fields[4])?"Only a cached recursive pin will be checked. No retrieval, new pin, publication or credit.":
          fields[4]=="view-cache"?"Only cached data is requested. No network retrieval or pinning.":
          "Overall IPFS activity is informational. It does not consume PinHive allowances.");
        yes=AskOperation(detail,elapsed,generation);
      }finally{reviewingOperation=false;}
      yes=yes&&generation==consentGeneration&&elapsed.ElapsedMilliseconds>=1000&&elapsed.ElapsedMilliseconds<30000&&
        SnapshotRecent&&OwnerMatches()&&owner.MatchesOperationNode(this,fields[5])&&
        owner.Visible&&owner.WindowState!=FormWindowState.Minimized&&owner.Current==null&&detailCheck==null;
    }
    if(Connected){
      bool reconcile=fields[4].EndsWith("-reconcile",StringComparison.Ordinal);
      yes=yes&&access!=null&&access.Current&&access.Node==fields[5]&&
        (traffic||CanReviewPreservation(fields,write))&&(!write||ContinuesReview(fields))&&(!reconcile||ContinuesVerification(fields));
      if(yes)SetScope(fields);else ClearScope();
      Send("decision "+(yes?"yes ":"no ")+fields[3]);
    }
  }

  void Tick(){
    if((phase==Phase.Starting||phase==Phase.Launching)&&lifetime.ElapsedMilliseconds>=7000){Fail();return;}
    if(phase==Phase.Ending&&lifetime.ElapsedMilliseconds>=3000){Fail();return;}
    if(Active&&phase!=Phase.Ending&&ownerAge.ElapsedMilliseconds>=2000){
      ownerAge.Restart();
      if(!OwnerMatches()||BuildIdentity.Operational&&(access==null||!access.Current)){
        Revoke("IPFS Desktop or its authorization changed. Verify and authorize again.",true);return;
      }
    }
    if(phase==Phase.Review)RefreshApproval();
    if(phase==Phase.Connected&&BuildIdentity.Operational)ExpirePreservation();
    if(phase==Phase.Connected&&lastSnapshotRecent!=SnapshotRecent){
      lastSnapshotRecent=SnapshotRecent;
      owner.RefreshWebsiteStatus(this);
    }
  }

  void ResetDecision(){
    owner.ClearApprovalAttention();
    detailCheck?.Dispose();
    detailCheck=null;
    pending=displayedCode=null;
    matched.Checked=false;
    matched.Visible=allow.Visible=reject.Visible=false;
    shareCids.Visible=shareTraffic.Visible=false;
    shareCids.Checked=shareTraffic.Checked=false;
    ClearCode();
    includeCids=includeTraffic=false;
  }

  internal void Revoke(string message,bool nodeChanged=false){
    guestWhenReady=false;
    bool cancelledBeforeLaunch=phase==Phase.Starting&&connectWhenReady;
    connectWhenReady=false;
    if(cancelledBeforeLaunch)owner.WebsiteEnded(this,message);
    if(!Active||phase==Phase.Ending)return;
    phase=Phase.Ending;endingMessage=message;lifetime.Restart();
    EndOwner();
    ResetDecision();
    Send(nodeChanged?"revoke node-changed":"revoke");
  }

  void ReturnToGuest(string message){
    EndOwner();
    phase=Phase.Idle;endingMessage=null;ResetDecision();
    timer.Stop();
    owner.WebsiteEnded(this,message);
  }

  void ClearCode(){
    code.Visible=false;
    code.Text=countdown.Text="";
    code.AccessibleName="Verification code";
  }

  void RefreshApproval(){
    if(phase!=Phase.Review)return;
    int remaining=Math.Max(0,seconds-(int)requestAge.Elapsed.TotalSeconds);
    if(code.Text!=displayedCode)code.AccessibleName="Verification code "+displayedCode;
    code.Text=displayedCode;
    countdown.Text=remaining.ToString(CultureInfo.InvariantCulture)+" seconds left";
    countdown.ForeColor=remaining<=10?owner.amber:owner.historical;
    allow.Enabled=matched.Checked&&remaining>0&&requestAge.ElapsedMilliseconds>=1000;
  }

  void Approve(){
    RefreshApproval();
    if(phase!=Phase.Review||!allow.Enabled||!View.Visible||!owner.CanApproveWebsite(this)||!OwnerMatches())return;
    var decision=pending;
    owner.ClearApprovalAttention();
    includeCids=shareCids.Checked;includeTraffic=shareTraffic.Checked;
    pending=displayedCode=null;
    phase=Phase.Deciding;
    matched.Checked=false;
    allow.Visible=reject.Visible=matched.Visible=false;
    ClearCode();
    shareCids.Visible=shareTraffic.Visible=false;
    status.Text="Reading your node for this tab…";
    ReadAndShare(decision,true);
  }

  async void ReadAndShare(string decision,bool initial){
    if(detailCheck!=null||owner.Current!=null){
      if(initial)Revoke("A node check is already running. Connect again when it finishes.");
      else Send("skip "+decision);
      return;
    }
    if(!owner.HasVerifiedIdentity){Revoke("Verify your node again before connecting.");return;}
    var check=detailCheck=new Observation();
    Reading details=null;
    try{details=await owner.ReadWebsiteDetails(check,includeCids);}
    catch(Unavailable error){
      if(error.Message.StartsWith("rpc-",StringComparison.Ordinal)){
        if(ReferenceEquals(detailCheck,check))Revoke(LocalWindow.DiscoveryMessage(error.Message),true);
        return;
      }
      if(error.Message=="key-expired"){
        if(ReferenceEquals(detailCheck,check))Revoke("Read access expired. Verify your node again.");
        return;
      }
      if(error.Message=="offline"||error.Message=="identity"||error.Message=="changed"||
          error.Message=="image"||error.Message=="access"||
          error.Message=="mismatch"||error.Message.StartsWith("version|",StringComparison.Ordinal)){
        if(ReferenceEquals(detailCheck,check))Revoke(error.Message=="access"?
          "Kubo refused the read. Check Kubo access in Settings.":"The verified node changed. Verify it again in Settings.",true);
        return;
      }
    }
    catch{ /* A failed metadata check leaves inventory and storage unavailable. */ }
    finally{check.Dispose();}
    if(!ReferenceEquals(detailCheck,check)||phase!=(initial?Phase.Deciding:Phase.Connected))return;
    detailCheck=null;
    if(!owner.HasVerifiedIdentity){Revoke("Verify your node again before connecting.");return;}
    if(!OwnerMatches()||(initial&&!owner.CanApproveWebsite(this))||
        (details!=null&&(details.OwnerStamp!=ownerStamp||details.Version!=kuboVersion))){
      Revoke("The verified node changed. Verify it again in Settings.",true);return;
    }
    if(details!=null){
      owner.AcceptIdentity(details);
      if(!ApplyObservation(details)){
        if(initial)Revoke("Node verification could not be renewed.");
        else Send("skip "+decision);
        return;
      }
      SendObservation("refresh");
    }else if(!initial){
      Send("skip "+decision);return;
    }else if(!SnapshotRecent){
      Revoke("The node could not be verified. Verify and connect again.");return;
    }
    var previous=includeTraffic?owner.ShareableActivity:null;
    string sample=previous!=null&&previous.OwnerStamp==ownerStamp&&previous.Version==kuboVersion
      ? FormattableString.Invariant($" {new DateTimeOffset(previous.Checked).ToUnixTimeMilliseconds()} {previous.Elapsed} {previous.Incoming} {previous.Outgoing}"):"";
    if(initial)status.Text="Authorizing read-only website access…";
    Send((initial?"allow ":"reading ")+decision+" "+(includeCids?"D":"S")+" "+(includeTraffic?"A":"N")+" "+(details?.Details??"-")+sample);
    if(!initial)owner.RefreshWebsiteStatus(this);
  }

  void Reject(){
    if(phase!=Phase.Review)return;
    owner.ClearApprovalAttention();
    var decision=pending;
    pending=displayedCode=null;
    phase=Phase.Ending;endingMessage="Connection rejected.";lifetime.Restart();
    matched.Checked=false;
    allow.Visible=reject.Visible=matched.Visible=false;
    ClearCode();
    status.Text="Rejecting the connection…";
    Send("reject "+decision);
  }

  void OpenAuthorizationTab(string point,string ticket){
    try{
      using(var browser=Process.Start(new ProcessStartInfo(Origin+"/#connect="+point+"."+ticket){UseShellExecute=true})){}
    }catch{Revoke("PinHive could not open your default browser. Check its settings and try again.");}
  }
  void Send(string command){
    try{worker.StandardInput.WriteLine(channel+"|"+(++sent).ToString(CultureInfo.InvariantCulture)+"|"+command);}
    catch(IOException){Fail();}
    catch(InvalidOperationException){Fail();}
  }
  void Fail(){owner.WebsiteFailed(this,"Could not start or reach local PinHive. Check for an older local server or a security alert.");}

  public void Dispose(){
    if(phase==Phase.Stopped)return;
    phase=Phase.Stopped;
    EndOwner();
    detailCheck?.Dispose();
    detailCheck=null;
    timer.Dispose();
    try{
      if(worker!=null){
        try{
          if(!worker.HasExited){
            try{worker.StandardInput.Close();}catch(IOException){}
            if(!worker.WaitForExit(1200)){worker.Kill();worker.WaitForExit(1500);}
          }
        }catch(InvalidOperationException){}
        finally{worker.Dispose();}
      }
    }finally{
      if(bundle!=null)bundle.Dispose();
      View.Dispose();
    }
  }
}
/* END: Website authorization */
