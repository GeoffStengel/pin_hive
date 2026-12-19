using System;
using System.Drawing;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows.Forms;

/* START: The operator supplies an independent expectation. No discovery response can enroll itself. */
public sealed partial class LocalWindow {
  internal Panel card,stats,setup;
  internal Label Binding,Hint,Preview,Heading,Intro;
  internal TextBox Fingerprint;
  internal Button ChangeNode,Next,Skip,Detect;
  internal CheckBox Confirm;
  internal static string EngineDirectory {
    get {
#if QUALIFICATION
      if(QualificationDirectory!=null)return QualificationDirectory;
#endif
      return AppDomain.CurrentDomain.BaseDirectory;
    }
  }
  string expected="",candidate="",publicPeerId="";
  Label nodeDetails,websiteDetails,settingFeedback,welcomeIdentity;
  Button copyPeerId,copyFingerprint,disconnectInSettings;
  CheckBox countInSettings;
  bool blocked,selecting,identity,resetting;
  bool HasNode {get{return !blocked&&Observation.IsFingerprint(expected);}}
  internal bool Enrolled {get{return !selecting&&HasNode;}}
  internal static string Digest(string text){
    text=text.Trim();
    if(Observation.IsFingerprint(text))return text.ToLowerInvariant();
    if(!IsPublicPeerId(text))return "";
    using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(Encoding.ASCII.GetBytes(text))).Replace("-","").ToLowerInvariant();
  }
  internal static bool IsPublicPeerId(string text){
    bool hashed=Regex.IsMatch(text,@"\AQm[1-9A-HJ-NP-Za-km-z]{44}\z");
    bool ed25519=Regex.IsMatch(text,@"\A12D3Koo[1-9A-HJ-NP-Za-km-z]{45}\z");
    if(!hashed&&!ed25519)return false;
    // Decode supported base58 forms into a little-endian buffer and check their multihash headers.
    const string alphabet="123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
    byte[] bytes=new byte[38];
    int used=0;
    foreach(char digit in text){
      int carry=alphabet.IndexOf(digit);
      for(int i=0;i<used;i++){
        carry+=bytes[i]*58;
        bytes[i]=(byte)(carry&255);
        carry>>=8;
      }
      while(carry!=0){
        if(used==bytes.Length)return false;
        bytes[used++]=(byte)(carry&255);
        carry>>=8;
      }
    }
    return hashed?used==34&&bytes[33]==0x12&&bytes[32]==0x20:
      used==37&&bytes[36]==36&&bytes[35]==8&&bytes[34]==1&&bytes[33]==18&&bytes[32]==32;
  }
  void SetupPages(){
    BuildHome();
    setup=Block(56,426);setup.TabIndex=0;
    Heading=TextAt(setup,"",19,15,417,42,16,paper,true);
    Intro=TextAt(setup,"",20,58,410,81,10.5f,muted);
    Hint=TextAt(setup,"",20,140,410,48,10,paper,true);
    welcomeIdentity=TextAt(setup,"○   Node identity · Not verified",20,175,408,32,10,inactive,true);
    Detect=ActionButton(setup,"Check IPFS Desktop",20,218,202);
    Detect.Click+=(s,e)=>DetectDesktop();
    Fingerprint=new TextBox{UseSystemPasswordChar=false,Multiline=true,AcceptsReturn=false,MaxLength=96,ShortcutsEnabled=true,Bounds=new Rectangle(20,193,405,47),Font=new Font("Consolas",10.5f),
      BackColor=raised,ForeColor=paper,BorderStyle=BorderStyle.FixedSingle,AccessibleName="Public node ID or verified SHA-256 fingerprint",TabIndex=0};
    setup.Controls.Add(Fingerprint);
    Preview=TextAt(setup,"",20,243,412,48,9.5f,muted);
    Confirm=new CheckBox{Bounds=new Rectangle(20,290,408,54),Font=new Font("Segoe UI",10),ForeColor=paper,TabIndex=1};
    setup.Controls.Add(Confirm);
    Next=ActionButton(setup,"Continue",224,374,202,true);
    Skip=ActionButton(setup,"Open as guest",20,374,190);
    nodeDetails=TextAt(setup,"",20,101,408,33,10,paper,true);
    copyPeerId=ActionButton(setup,"Copy Peer ID",20,136,128);
    copyFingerprint=ActionButton(setup,"Copy fingerprint",157,136,171);
    SetupAccess();
    websiteDetails=TextAt(setup,"",20,183,257,34,10,paper,true);
    disconnectInSettings=ActionButton(setup,"Disconnect",286,182,142);
    countInSettings=new CheckBox{Bounds=new Rectangle(20,224,412,34),Font=new Font("Segoe UI",10),
      ForeColor=paper,Text="Count recursive pins during activity checks"};
    setup.Controls.Add(countInSettings);
    resourceSettings=ActionButton(setup,"Resources",224,329,202);
    resourceSettings.Click+=(s,e)=>ReviewResources();
#if WEBSITE_TRIAL
    if(BuildIdentity.Operational){
      recoveryButton=ActionButton(setup,"Recovery",246,58,180);
      recoveryButton.Click+=(s,e)=>ReviewRecovery();
    }
#endif
    settingFeedback=TextAt(setup,"",20,260,408,28,9,muted);
    copyPeerId.Click+=(s,e)=>CopyNodeDetail(publicPeerId,"Peer ID copied.");
    copyFingerprint.Click+=(s,e)=>CopyNodeDetail(expected,"Fingerprint copied.");
    countInSettings.CheckedChanged+=(s,e)=>{if(resetting)Inventory.Checked=countInSettings.Checked;};
    disconnectInSettings.Click+=(s,e)=>{
#if WEBSITE_TRIAL
      RevokeWebsite();
#endif
    };
    Fingerprint.TextChanged+=(s,e)=>{
      candidate=Digest(Fingerprint.Text);Confirm.Checked=false;
      Preview.Text=candidate.Length==0?(String.IsNullOrWhiteSpace(Fingerprint.Text)?"Paste the public Peer ID shown in IPFS Desktop.":
        "Check for missing characters. Copy the full Peer ID or a verified SHA-256 fingerprint."):
        "Fingerprint  "+candidate.Substring(0,12)+" … "+candidate.Substring(52,12)+"\r\nConfirm the source before verifying.";
      Preview.ForeColor=candidate.Length==0&&!String.IsNullOrWhiteSpace(Fingerprint.Text)?error:muted;
      UpdateConsent();
    };
    Confirm.CheckedChanged+=(s,e)=>UpdateConsent();
    Next.Click+=(s,e)=>{
      if(!selecting||Current!=null)return;
      if(!identity){ShowSetup(true);return;}
      if(!Confirm.Checked)return;
      if(resetting){ResetSession();Dashboard();return;}
      if(!Observation.IsFingerprint(candidate)||candidate!=Digest(Fingerprint.Text))return;
      publicPeerId=IsPublicPeerId(Fingerprint.Text.Trim())?Fingerprint.Text.Trim():"";
      expected=candidate;blocked=false;retry.Reset();Dashboard();CheckIdentity();
    };
    Skip.Click+=(s,e)=>{
      if(!selecting||closing||Current!=null)return;
      if(resetting){Dashboard();return;}
      if(identity){ShowSetup(false);return;}
      Dashboard();
#if WEBSITE_TRIAL
      EnsureWebsite();
      if(website!=null)website.OpenGuest();
#endif
    };
  }
  void UpdateConsent(){
    if(resetting)VerifyAgain.Enabled=!blocked&&!Confirm.Checked;
    Next.Enabled=!identity||Confirm.Checked&&(resetting||Observation.IsFingerprint(candidate));
  }
  void CopyNodeDetail(string text,string feedback){
    if(!resetting||String.IsNullOrEmpty(text))return;
    try{Clipboard.SetText(text);settingFeedback.Text=feedback;}
    catch(System.Runtime.InteropServices.ExternalException){settingFeedback.Text="Clipboard unavailable. Try again.";}
  }
  void UpdateWebsiteSettings(){
#if WEBSITE_TRIAL
    bool connected=website!=null&&website.Connected;
#else
    const bool connected=false;
#endif
    websiteDetails.Text=connected?"Website access · Authorized":"Website access · Disconnected";
    websiteDetails.ForeColor=connected?lime:inactive;
    disconnectInSettings.Visible=resetting&&connected;
  }
  void DetectDesktop(){
    bool ready=false;
    string reason="rpc-inspect";
    int pid,port;
    try{
#if QUALIFICATION
      if(SyntheticDetection!=null){ready=SyntheticDetection();if(!ready)reason="offline";}
      else
#endif
      ready=Desktop.RequireOwner(out pid,out port)!=0;
    }catch(Unavailable error){reason=error.Message;}
    detected=ready;detectedAt=DateTime.UtcNow;
    Hint.Text=ready?"IPFS Desktop found · Verify your node":
      reason=="offline"?"○   IPFS Desktop · Not detected":"○   Desktop RPC · Unavailable";
    Hint.ForeColor=ready?lime:inactive;
    Preview.Text=ready?"Check the Peer ID in IPFS Desktop before approving access. Guest browsing shares no node data.":
      DiscoveryMessage(reason);
    Detect.Text=Detect.AccessibleName=ready?"Check again":"Check IPFS Desktop";
  }
  internal void ShowSetup(bool choose){
    if(Current!=null)return;
#if WEBSITE_TRIAL
    if(website!=null&&!website.Connected)RevokeWebsite();
#endif
    Home.Visible=BackHome.Visible=false;activity=false;selecting=true;identity=choose;resetting=choose&&expected.Length!=0;
    ClearInput();setup.Visible=true;setup.BringToFront();card.Visible=stats.Visible=card.Enabled=stats.Enabled=false;
    sectionTitle.Text=!choose?"Getting started":resetting?"Settings":"Node setup";
    Heading.Text=!choose?"Welcome":resetting?"My node":"Check your node ID";
    Intro.Text=!choose?"Check your IPFS node without a wallet. You decide what a PinHive tab can read.":
      resetting?(blocked?"Node changed. Check its ID before forgetting this node.":
        "Last verified · "+(MatchedAt.HasValue?LocalStamp(MatchedAt):"unavailable")):
      "Your public ID stays in memory until you forget the node or exit. Website access needs separate approval.";
    Intro.ForeColor=resetting&&blocked?error:muted;
    welcomeIdentity.Visible=!choose;
    Hint.Height=choose?48:32;
    Hint.Text="In IPFS Desktop, open Status. Copy the full Peer ID and paste it below. Never enter a private key.";
    Hint.ForeColor=paper;
    VerifyAgain.Parent=setup;VerifyAgain.Location=new Point(20,192);
    if(resetting)VerifyAgain.Location=new Point(20,329);
    VerifyAgain.Visible=resetting&&!blocked;VerifyAgain.Enabled=!blocked;
    VerifyAgain.Text=VerifyAgain.AccessibleName="Verify again";
    Detect.Visible=!choose;Fingerprint.Visible=choose&&!resetting;
    Confirm.Visible=choose;Confirm.Checked=false;
    Confirm.Text=resetting?"Disconnect and clear this session’s node data.":"I checked this ID against my own IPFS Desktop.";
    Next.Text=!choose?"Set up my node":resetting?"Forget node":"Verify my node";
    Skip.Text=resetting?"Back to My node":choose?"Back":"Open as guest";
#if !WEBSITE_TRIAL
    if(!choose)Skip.Text="My node";
#endif
    Next.BackColor=resetting?raised:lime;
    Next.ForeColor=resetting?error:dark;
    Next.FlatAppearance.BorderColor=resetting?error:lime;
    Next.AccessibleName=Next.Text;Skip.AccessibleName=Skip.Text;
    Preview.Text=choose&&!resetting?"A separately verified SHA-256 fingerprint also works.":"";
    Preview.ForeColor=muted;
    Preview.Top=choose?243:283;
    Intro.Height=resetting?39:81;
#if WEBSITE_TRIAL
    if(recoveryButton!=null){
      recoveryButton.Visible=resetting&&!blocked;
      Intro.Width=recoveryButton.Visible?221:410;
    }
#endif
    Confirm.Height=resetting?30:54;
    Detect.TabIndex=0;
    if(resetting){
      copyPeerId.TabIndex=0;copyFingerprint.TabIndex=1;accessButton.TabIndex=2;disconnectInSettings.TabIndex=3;
      countInSettings.TabIndex=4;Confirm.TabIndex=5;VerifyAgain.TabIndex=6;resourceSettings.TabIndex=7;
    }else Confirm.TabIndex=1;
    Next.TabIndex=resetting?9:2;Skip.TabIndex=resetting?8:3;
    ShowAccess();
    resourceSettings.Visible=resetting;
    resourceSettings.Enabled=CanReviewResources;
    foreach(Control detail in new Control[]{nodeDetails,copyPeerId,copyFingerprint,websiteDetails,countInSettings,settingFeedback})detail.Visible=resetting;
    Hint.Visible=!resetting;
    Preview.Visible=!resetting;
    Confirm.Top=resetting?296:290;
    if(resetting){
      nodeDetails.Text="Node fingerprint  "+expected.Substring(0,12)+" … "+expected.Substring(52,12);
      copyPeerId.Enabled=publicPeerId.Length!=0;
      countInSettings.Checked=Inventory.Checked;
      settingFeedback.Text=copyPeerId.Enabled?"":"Setup used a fingerprint, so no Peer ID was retained.";
    }
    UpdateWebsiteSettings();
    if(!choose)DetectDesktop();
    UpdateConsent();PaintState();
    if(choose&&!resetting)Fingerprint.Focus();
    else if(resetting)Skip.Focus();
    else if(detected==true)Next.Focus();
    else Detect.Focus();
  }
  void ChangeIdentity(){ShowSetup(true);}
  void ClearInput(){Fingerprint.Clear();Fingerprint.ClearUndo();candidate="";Confirm.Checked=false;}
  void ResetSession(){
    ClearAccess();
    history=null;
#if WEBSITE_TRIAL
    RevokeWebsite();
#endif
    expected=publicPeerId="";IdentityResult=null;MatchedAt=null;ageTimer.Stop();age.Reset();retry.Reset();blocked=false;Inventory.Checked=false;ClearMetrics();Failure=null;
    State.Text="Not checked";State.ForeColor=muted;
  }

  /* START: Session home. No network activity on navigation or age changes. */
  internal Panel Home;
  internal Button Activity,BackHome,VerifyAgain,Settings;
#if WEBSITE_TRIAL
  Button connectWebsite,disconnectWebsite,copyGuestAddress;
  WebsiteConnection website;
  string websiteFeedback;

  void OpenPinHive(){
    if(!Recent||Current!=null||closing||!Visible||WindowState==FormWindowState.Minimized)return;
    EnsureWebsite();
    if(website==null||website.Active)return;
    websiteFeedback=null;
    sectionTitle.Text="Website access";
    Home.Visible=false;
    website.View.Visible=true;
    website.View.BringToFront();
    CancelButton=website.Cancel;
    website.Launch();
    PaintState();
  }

  void EnsureWebsite(){
    if(website!=null||closing)return;
    website=new WebsiteConnection(this);
    website.Start();
  }

  void CopyGuestAddress(){
    if(closing||website!=null&&website.Active)return;
    EnsureWebsite();
    if(website==null)return;
    try{
      Clipboard.SetText(WebsiteConnection.Origin+"/");
      websiteFeedback="Guest address copied. Paste it into a browser to browse without sharing node status.";
    }catch(System.Runtime.InteropServices.ExternalException){
      websiteFeedback="Clipboard unavailable. Guest address: "+WebsiteConnection.Origin;
    }
    if(Home.Visible)PaintWebsite();
  }
  void RevokeWebsite(){website?.Revoke("Website access ended. Local browsing is still available.");}

  internal bool CanApproveWebsite(WebsiteConnection connection){
    return ReferenceEquals(website,connection)&&VerifiedSession&&Visible&&WindowState!=FormWindowState.Minimized&&
      !closing&&!selecting&&!activity;
  }
  internal System.Threading.Tasks.Task<Reading> ReadWebsiteDetails(Observation check,bool shareCids){
    return Observe(check,false,null,false,shareCids?'D':'S');
  }
  internal bool MatchesOperationNode(WebsiteConnection connection,string hash){
    return ReferenceEquals(website,connection)&&VerifiedSession&&!closing&&!activity&&Home.Visible&&
      String.Equals(expected,hash,StringComparison.OrdinalIgnoreCase);
  }
  internal void WebsiteAuthorized(WebsiteConnection connection){
    if(!CanApproveWebsite(connection)){connection.Revoke("Website authorization expired.");return;}
    connection.View.Visible=false;
    Dashboard(false);
  }
  internal void RefreshWebsiteStatus(WebsiteConnection connection){
    if(ReferenceEquals(website,connection)&&!activity&&!selecting&&Home.Visible)RenderHome();
    else if(ReferenceEquals(website,connection)&&resetting)UpdateWebsiteSettings();
  }
  internal void WebsiteEnded(WebsiteConnection connection,string reason){
    if(!ReferenceEquals(website,connection))return;
    connection.View.Visible=false;
    if(CancelButton==connection.Cancel)CancelButton=null;
    websiteFeedback=reason;
    if(resetting)UpdateWebsiteSettings();
    if(!closing&&!activity&&!selecting)Dashboard(false);
  }
  internal void WebsiteFailed(WebsiteConnection connection,string reason){
    if(!ReferenceEquals(website,connection))return;
    WebsiteEnded(connection,reason);
    EndWebsite();
  }
  void EndWebsite(){
    var previous=website;
    website=null;
    if(previous!=null){
      if(CancelButton==previous.Cancel)CancelButton=null;
      previous.Dispose();
    }
  }
  void PaintWebsite(){
    bool connected=website!=null&&website.Connected;
    ResourceMode.Text=connected?"✓  Authorized":"Not authorized";
    ResourceMode.ForeColor=connected?lime:inactive;
    if(connected){
      Guide.Text=website.SnapshotRecent?"Keep Connect open. Your approved tab refreshes readings automatically.":
        "Use Refresh readings in your PinHive tab to update the historical measurements.";
    }else if(websiteFeedback!=null&&!checking&&Failure==null)Guide.Text=websiteFeedback;
    connectWebsite.Text=connected?"Website connected":!Enrolled?"Set up my node":!Recent?"Verify and connect":"Connect to PinHive";
    connectWebsite.AccessibleName=connectWebsite.Text;
    connectWebsite.Enabled=!checking&&!(website?.Active??false);
    copyGuestAddress.Enabled=!(website?.Active??false);
    disconnectWebsite.Visible=connected&&!checking;
    connectWebsite.Width=connected?226:406;
  }

  internal bool TryWebsiteStatus(out long observedAt,out long remaining){
    observedAt=remaining=0;
    if(!Recent||Current!=null||closing)return false;
    var utc=DateTime.UtcNow;
    var verified=MatchedAt.Value;
    if(utc<verified)return false;
    observedAt=new DateTimeOffset(verified).ToUnixTimeMilliseconds();
    remaining=Math.Min(90000-age.ElapsedMilliseconds,90000-(long)(utc-verified).TotalMilliseconds);
    return remaining>0;
  }
#endif
  internal Label ReadyMark,Title,Availability,Verified,ResourceMode,Guide,When;
  internal Reading IdentityResult;
  internal DateTime? MatchedAt;
  readonly System.Diagnostics.Stopwatch age=new System.Diagnostics.Stopwatch();
  readonly System.Diagnostics.Stopwatch retry=new System.Diagnostics.Stopwatch();
  readonly Timer ageTimer=new Timer{Interval=90000};
  bool activity,checking;
  bool? detected;
  DateTime? detectedAt;
  // Settings is a selection screen. Opening it must not discard an identity
  // match or enable dashboard actions while the user reviews local history.
  internal bool HasVerifiedIdentity{get{return HasNode&&IdentityResult!=null&&(readAccess==null||!readAccess.Expired);}}
  internal bool VerifiedSession{get{return !selecting&&HasVerifiedIdentity;}}
  internal bool Recent{get{return VerifiedSession&&MatchedAt.HasValue&&DateTime.UtcNow>=MatchedAt.Value&&
    (DateTime.UtcNow-MatchedAt.Value).TotalSeconds<90&&age.Elapsed.TotalSeconds<90;}}
#if QUALIFICATION
  internal static string QualificationDirectory;
  internal Func<bool> SyntheticDetection {get;set;}
  internal Func<System.Threading.Tasks.Task<Reading>> SyntheticIdentity {get;set;}
#endif
  Button toggleDetails;
  Label verifiedDetails;
  bool expanded;
  internal string VerifiedPeerId {get{return Recent&&publicPeerId.Length>0&&Digest(publicPeerId)==expected?publicPeerId:"";}}
  void PaintDetails(){
    var peer=VerifiedPeerId;
    bool available=!checking&&peer.Length>0&&IdentityResult.RpcPort>0;
    if(!available)expanded=false;
    toggleDetails.Visible=available;
    toggleDetails.Text=expanded?"Node details −":"Node details +";
    toggleDetails.AccessibleName=expanded?"Collapse node details":"Expand node details";
    Title.Width=available?224:(Title.Left==54?374:408);
    Guide.Visible=!expanded;
    verifiedDetails.Visible=expanded;
    verifiedDetails.Text=expanded?"Peer ID\r\n"+peer+"\r\nKubo "+IdentityResult.Version+
      "    RPC 127.0.0.1:"+IdentityResult.RpcPort.ToString(System.Globalization.CultureInfo.InvariantCulture):"";
  }
  void BuildHome(){
    Home=Block(56,426);
    Title=TextAt(Home,"My node",20,15,412,42,16,paper,true);
    ReadyMark=TextAt(Home,"✓",18,16,33,40,17,lime,true);
    ReadyMark.Font=new Font("Segoe UI Symbol",17,FontStyle.Bold);
    ReadyMark.AccessibleName="Recently verified";
    Guide=TextAt(Home,"",20,62,405,66,10.5f,muted);
    toggleDetails=ActionButton(Home,"Node details +",282,18,144);
    verifiedDetails=TextAt(Home,"",20,58,410,78,9.25f,paper);
    verifiedDetails.Font=new Font("Consolas",9.25f);
    verifiedDetails.Visible=toggleDetails.Visible=false;
    toggleDetails.Click+=(s,e)=>{
      expanded=!expanded;
      if(expanded&&Recent&&Desktop.Owner()!=IdentityResult.OwnerStamp)Fail("changed");
      RenderHome();
    };
    var detailTimer=new Timer{Interval=2000};
    verifiedDetails.VisibleChanged+=(s,e)=>detailTimer.Enabled=verifiedDetails.Visible;
    detailTimer.Tick+=(s,e)=>{
      if(Recent&&Desktop.Owner()!=IdentityResult.OwnerStamp)Fail("changed");
      if(!Recent)RenderHome();
    };
    FormClosed+=(s,e)=>detailTimer.Dispose();
    Availability=Metric(Home,"IPFS Desktop",143);
    Verified=Metric(Home,"Node identity",182);
    ResourceMode=Metric(Home,"Website access",221);
    When=TextAt(Home,"",17,259,412,50,9.5f,muted);
    Activity=ActionButton(Home,"View node activity",20,371,204);
    VerifyAgain=ActionButton(Home,"Verify again",236,320,190);
#if WEBSITE_TRIAL
    connectWebsite=ActionButton(Home,"Connect to PinHive",20,315,406,true);
    copyGuestAddress=ActionButton(Home,"Copy guest address",236,371,190);
    copyGuestAddress.Click+=(s,e)=>CopyGuestAddress();
    disconnectWebsite=ActionButton(Home,"Disconnect website",258,315,168);
    disconnectWebsite.Click+=(s,e)=>RevokeWebsite();
    connectWebsite.Click+=(s,e)=>{
      if(Current!=null||closing||checking||website!=null&&website.Active)return;
      if(Recent)OpenPinHive();
      else if(Enrolled)CheckIdentity(true);
      else ShowSetup(true);
    };
#endif
    Settings=ActionButton(workspace,"⚙",426,8,42);
    Settings.Height=40;
    Settings.ForeColor=historical;
    Settings.BackColor=surface;
    Settings.FlatAppearance.MouseOverBackColor=raised;
    Settings.Font=new Font("Segoe UI Symbol",15,FontStyle.Regular);
    Settings.AccessibleName="Settings";
    Settings.AccessibleDescription="Set up, recheck, or forget your node.";
    exact.SetToolTip(Settings,"Settings");
    Activity.Click+=(s,e)=>{
      if(Current!=null||selecting)return;
      if(VerifiedSession)ShowActivity();
      else if(expected=="")ShowSetup(true);
      else if(blocked)ShowSetup(true);
      else CheckIdentity();
    };
    VerifyAgain.Click+=(s,e)=>{if(checking)Cancel("cancelled");else if(resetting&&!blocked&&!Confirm.Checked){Dashboard();CheckIdentity();}};
    Settings.Click+=(s,e)=>ShowSetup(true);
    ageTimer.Tick+=(s,e)=>{ageTimer.Stop();if(!activity&&!selecting&&!closing)RenderHome();};
    FormClosed+=(s,e)=>ageTimer.Dispose();
  }
  static string LocalStamp(DateTime? when){return when.HasValue?when.Value.ToLocalTime().ToString("MMM d, HH:mm:ss"):"";}
  void RenderHome(){
    sectionTitle.Text="My node";
    bool recent=Recent,known=expected.Length!=0;
    ReadyMark.Visible=recent&&!checking;
    Title.Left=recent&&!checking?54:20;
    Title.Text=checking?"Checking your node…":blocked?"Check your node ID":recent?"Your node is ready":
      Failure=="offline"?"IPFS Desktop unavailable":VerifiedSession?"Previously verified":known?"Verification needed":"Guest access";
    Guide.Text=checking?"Comparing your public ID with IPFS Desktop. No activity measurement is running.":
      Failure=="image"?Note.Text:blocked?"The node or its process changed. Check the ID in IPFS Desktop before resetting this session.":
      Failure!=null?Note.Text:
      recent?(BuildIdentity.LegacyKubo(IdentityResult.Version)?"This older Kubo version has a security advisory. Update IPFS Desktop before production use.":
        "Compare the new tab’s address and code here before sharing. Node activity works without a browser."):
      VerifiedSession?"Your earlier check is shown below. Verify again in Settings, or choose Verify and connect to open a new tab.":
      known?"Open IPFS Desktop and verify again. Your expected ID stays in memory for this session only.":
      "Browse without sharing. Set up your node here when you want local readings.";
    Guide.ForeColor=Failure!=null?State.ForeColor:blocked?error:
      recent&&BuildIdentity.LegacyKubo(IdentityResult.Version)?amber:muted;
    Availability.Text=checking?"Checking…":detectedAt==null?"Not checked":
      !detected.HasValue?"Could not confirm":detected.Value?"✓  Detected at check":"○  Unavailable at check";
    Availability.ForeColor=detected==true&&!checking?(recent?lime:historical):inactive;
    Verified.Text=checking?"Checking…":blocked?"Review needed":recent?
      ("✓  Kubo "+IdentityResult.Version+(BuildIdentity.LegacyKubo(IdentityResult.Version)?" · Legacy":" · Verified")):
      VerifiedSession?"✓  Earlier match":MatchedAt.HasValue?"Earlier match":"○  Not verified";
    Verified.ForeColor=checking?historical:blocked?error:recent?lime:MatchedAt.HasValue?historical:inactive;
    ResourceMode.Text="Disconnected";ResourceMode.ForeColor=muted;
    When.Text=checking?"Checking your node ID locally…":MatchedAt.HasValue?
      "Last identity match: "+LocalStamp(MatchedAt)+"\r\n"+(recent?"Session only. Readiness expires after 90 seconds.":"Historical. Verify again to update readiness."):
      detectedAt.HasValue?"Desktop checked: "+LocalStamp(detectedAt)+"\r\nDetection alone does not verify your node.":"No identity check yet.";
    Activity.Text=VerifiedSession?"View node activity":blocked?"Review node settings":known?"Verify my node":"Set up my node";
    Activity.Enabled=!checking&&Current==null;
    VerifyAgain.Parent=Home;
    VerifyAgain.Visible=checking;
#if WEBSITE_TRIAL
    connectWebsite.Visible=!checking;
    connectWebsite.AccessibleDescription="Open local PinHive and approve sharing the latest read-only node status.";
    PaintWebsite();
#endif
    PaintDetails();
    Activity.TabIndex=2;Settings.TabIndex=1;
    Activity.Top=371;
    Activity.Width=406;
#if WEBSITE_TRIAL
    Activity.Width=204;
    connectWebsite.TabIndex=0;disconnectWebsite.TabIndex=1;copyGuestAddress.TabIndex=3;
    copyGuestAddress.Visible=!checking;
#endif

    Activity.BackColor=raised;
    Activity.ForeColor=paper;
    Activity.FlatAppearance.BorderColor=ColorOf("365556");
    VerifyAgain.Text=checking?"Cancel":"Verify again";
    VerifyAgain.Enabled=checking;
    Settings.Visible=true;
    foreach(var b in new[]{Activity,VerifyAgain})b.AccessibleName=b.Text;
    Activity.Visible=!checking;
#if WEBSITE_TRIAL
    if(!known)Activity.Visible=false;
#endif
    if(checking)VerifyAgain.Location=new Point(20,320);
    else VerifyAgain.Location=new Point(236,320);
  }
  void Dashboard(bool focus=true){
    if(Current!=null)return;
    selecting=identity=resetting=activity=false;ClearInput();
    setup.Visible=card.Visible=stats.Visible=BackHome.Visible=Note.Visible=false;
    Home.Visible=true;Home.BringToFront();CancelButton=null;
    RenderHome();PaintState();
    if(focus&&!checking){
#if WEBSITE_TRIAL
      if(connectWebsite.Enabled&&connectWebsite.Visible){connectWebsite.Focus();return;}
#endif
      Activity.Focus();
    }
  }
  void ShowActivity(){
    if(!VerifiedSession||Current!=null)return;
    sectionTitle.Text="My node";
    activity=true;Home.Visible=false;
    card.Enabled=stats.Enabled=card.Visible=stats.Visible=Note.Visible=BackHome.Visible=true;
    if(Last==null){
      State.Text="Optional";State.ForeColor=muted;
      Note.Text=history==null?"Start a 60-second check whenever you like. This sample stays in memory and is separate from data accounting.":
        "A completed 60-second check will be saved on this PC. Change this in Settings under Resources.";
    }
    CancelButton=CancelCheck;PaintState();BackHome.Focus();
  }
  internal void AcceptIdentity(Reading result){
    if(result.PeerId!=null&&Digest(result.PeerId)==expected)publicPeerId=result.PeerId;
    IdentityResult=result;MatchedAt=result.Checked;age.Restart();ageTimer.Stop();ageTimer.Start();
    detectedAt=result.Checked;detected=true;
  }
  async void CheckIdentity(bool connect=false){
    if(!Enrolled||activity||checking||closing||Current!=null)return;
#if WEBSITE_TRIAL
    if(website?.CheckingDetails==true)return;
#endif
    if(retry.IsRunning&&retry.ElapsedMilliseconds<2500){Guide.Text="Please wait a moment before checking again.";return;}
    retry.Restart();checking=true;IdentityResult=null;Failure=null;
#if WEBSITE_TRIAL
    if(connect)RevokeWebsite();
    websiteFeedback=null;
#endif
    MarkSampleHistorical();Dashboard();
    var check=Current=new Observation();elapsed.Restart();PaintState();CancelButton=VerifyAgain;
    try{
      Reading result;
#if QUALIFICATION
      if(SyntheticIdentity!=null)result=await SyntheticIdentity();
      else
#endif
      {
#if WEBSITE_TRIAL
        if(BuildIdentity.Operational){
          // Probe identity only through the native socket. Never silently
          // change a session between stock and credential-protected access.
          var prior=readAccess;
          bool stock=true;
          try{
            int pid,rpc;
            long ownerStamp=Desktop.RequireOwner(out pid,out rpc);
            using(var probe=new ReadAccess(expected,ownerStamp))
              await check.Run(expected,false,null,true,'\0',probe);
          }catch(Unavailable error)when(error.Message=="access"&&check.OwnerStamp!=0){
            stock=false;
          }
          if(closing||Failure!=null||Current!=check||!ReferenceEquals(prior,readAccess))
            throw new OperationCanceledException();
          if(prior!=null&&prior.Stock!=stock){ClearAccess();throw new Unavailable("unscoped");}
          if(prior==null){
            deniedOwner=stock?0:check.OwnerStamp;
            // No socket is active while the owner considers the prompt.
            // Retain the cumulative observation deadline across both probes.
            elapsed.Stop();
            try{
              if(!await ApproveEnrolledRead(check,stock?check.OwnerStamp:0))throw new Unavailable(stock?"read-declined":"access");
            }finally{elapsed.Start();}
          }
          if(closing||Failure!=null||Current!=check){ClearAccess();throw new OperationCanceledException();}
          try{ApprovedRead(check.OwnerStamp);}
          catch{ClearAccess();throw;}
          check.Dispose();
          check=Current=new Observation();
          result=await Observe(check,false,null,true);
          if(!HasScopedRead)throw new Unavailable("unscoped");
          if(prior==null&&!closing&&Failure==null&&Current==check){
            var grant=ApprovedRead(result.OwnerStamp);
            var history=new PrivateStorage(expected);
            if(history.Blank()){
              bool initialize;
              var decision=System.Diagnostics.Stopwatch.StartNew();
              elapsed.Stop();
              try{
                initialize=await ConfirmNodeSetup("Protected history","Create protected history?",
                  "Connect can create protected records for this node’s allowances and recovery. Choose Yes only if this node has never used Connect storage.",expected,
                  "Used Connect storage before?",
                  "If records were lost or you’re unsure, choose No and open Settings → Recovery. You can continue without creating new records.",
                  "Yes, create records",true);
              }finally{elapsed.Start();}
              if(closing||!Visible||blocked||Failure!=null||Current!=check||decision.ElapsedMilliseconds>=90000||
                 Desktop.Owner()!=result.OwnerStamp||!ReferenceEquals(grant,ApprovedRead(result.OwnerStamp)))
                throw new OperationCanceledException();
              check.Dispose();
              check=Current=new Observation();
              result=await Observe(check,false,null,true);
              if(closing||!Visible||blocked||Failure!=null||Current!=check||
                 !ReferenceEquals(grant,ApprovedRead(result.OwnerStamp)))throw new OperationCanceledException();
              if(initialize)history.Initialize();
            }
          }
        }else result=await Observe(check,false,null,true);
#else
        result=await Observe(check,false,null,true);
#endif
      }
      if(!closing&&Failure==null)AcceptIdentity(result);
    }catch(Unavailable error){if(Failure==null)Failure=error.Message;}
    catch(IOException){if(Failure==null)Failure="integrity";}
    catch{if(Failure==null)Failure="invalid";}
    finally{
      check.Dispose();Current=null;checking=false;
      if(!closing){if(Failure!=null)Fail(Failure);Dashboard();}
    }
#if WEBSITE_TRIAL
    if(!connect&&Recent&&IdentityResult!=null)website?.RefreshObservation(IdentityResult);
    else if(!Recent)RevokeWebsite();
    if(connect&&Recent)OpenPinHive();
#endif
  }
  /* END: Session home */
  internal void Reveal(){
    if(closing)return;
    RestoreWindow();
  }
}
/* END: Native setup */
