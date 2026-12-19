using System;
using System.IO;
using System.Threading.Tasks;
using System.Drawing;
using System.Windows.Forms;
using System.Reflection;
using System.Diagnostics;
using System.Runtime.InteropServices;

public sealed partial class LocalWindow:Form {

  internal static readonly string BuildVersion=Assembly.GetExecutingAssembly().GetName().Version.ToString(4);
  internal readonly CheckBox Inventory;
  internal readonly Button StartCheck,CancelCheck;
  internal Reading Last;
  internal string Failure;
  internal Observation Current;
  internal readonly Label State,Note,Version,Roots,Incoming,Outgoing,Total,Stamp,Clock;
  readonly ToolTip exact=new ToolTip();
  readonly NotifyIcon tray=new NotifyIcon();
  readonly ContextMenuStrip menu=new ContextMenuStrip();
  readonly Timer heartbeat=new Timer {Interval=400};
  readonly Stopwatch elapsed=new Stopwatch(), sample=new Stopwatch(), cooldown=new Stopwatch();
  readonly Stopwatch sampleAge=new Stopwatch();
  readonly Bitmap Logo;
  readonly Icon appIcon;
  bool closing,sampleHistorical;
  static Color ColorOf(string value) { return ColorTranslator.FromHtml("#"+value); }
  readonly Label sectionTitle;
  internal readonly Color historical=ColorOf("79bdb8"),amber=ColorOf("ffc778"),inactive=ColorOf("82999c"),error=ColorOf("ef7373"),
    paper=ColorOf("edf6f2"), muted=ColorOf("aec5bf"), lime=ColorOf("a8e578"),
    surface=ColorOf("112023"), raised=ColorOf("18292c"), dark=ColorOf("0b1517");
  [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr icon);
#if WEBSITE_TRIAL
  [StructLayout(LayoutKind.Sequential)]
  struct FlashInfo { public uint Size; public IntPtr Window; public uint Flags,Count,Timeout; }
  [DllImport("user32.dll")] static extern bool FlashWindowEx(ref FlashInfo info);
  internal void DrawApprovalAttention(){
    if(closing||!IsHandleCreated)return;
    var notice=new FlashInfo{Size=(uint)Marshal.SizeOf(typeof(FlashInfo)),Window=Handle,Flags=2,Count=3};
    FlashWindowEx(ref notice);
    tray.Text="PinHive Connect | Approval waiting";
  }
  internal void ClearApprovalAttention(){
    if(!IsHandleCreated)return;
    var notice=new FlashInfo{Size=(uint)Marshal.SizeOf(typeof(FlashInfo)),Window=Handle};
    FlashWindowEx(ref notice);
    tray.Text="PinHive Connect · Double-click to open";
  }
#endif
  internal Label TextAt(Control container,string text,int x,int y,int width,int height,float size,Color color,bool bold=false) {
    var label=new Label {Text=text,Location=new Point(x,y),Size=new Size(width,height),AutoSize=false,
      TextAlign=ContentAlignment.MiddleLeft,ForeColor=color,BackColor=Color.Transparent,
      Font=new Font("Segoe UI",size,bold?FontStyle.Bold:FontStyle.Regular),UseMnemonic=false};
    container.Controls.Add(label);
    return label;
  }
  internal Panel Block(int y,int height) {
    var p=new Panel {Location=new Point(20,y),Size=new Size(448,height),BackColor=surface};
    workspace.Controls.Add(p);return p;
  }
  internal Button ActionButton(Control container,string text,int x,int y,int width,bool primary=false) {
    var b=new PilotButton {Text=text,AccessibleName=text,Location=new Point(x,y),Size=new Size(width,36),
      FlatStyle=FlatStyle.Flat,BackColor=primary?lime:raised,ForeColor=primary?dark:paper,
      Font=new Font("Segoe UI",9.75f,FontStyle.Bold),UseVisualStyleBackColor=false,Cursor=Cursors.Hand};
    b.FlatAppearance.BorderSize=1;b.FlatAppearance.BorderColor=primary?lime:ColorOf("365556");
    container.Controls.Add(b);return b;
  }
  /* START: In-window reviews. Keep the underlying workspace alive but inaccessible. */
  static readonly Size LayoutSize=new Size(488,548);
  readonly Panel workspace=new Panel{Dock=DockStyle.Fill};
  ReviewPage activeReview;

  internal sealed class ReviewPage:Panel {
    internal ReviewPage Previous;
    internal readonly TaskCompletionSource<DialogResult> Decision=new TaskCompletionSource<DialogResult>();
    internal void Finish(DialogResult result){Decision.TrySetResult(result);}
  }

  void AddVersionLabel(Control container){
    TextAt(container,"v"+BuildVersion,180,495,128,36,9.5f,muted).TextAlign=ContentAlignment.MiddleCenter;
  }

  internal Button ReviewDecision(ReviewPage page,string text,bool primary=false){
    return ActionButton(page,text,primary?318:20,495,150,primary);
  }

  internal ReviewPage Review(string title){
    var page=new ReviewPage{Size=LayoutSize,BackColor=surface,ForeColor=paper,AccessibleName=title};
    page.Controls.Add(new PictureBox{Image=Logo,SizeMode=PictureBoxSizeMode.Zoom,Bounds=new Rectangle(20,10,36,36)});
    TextAt(page,title,66,8,402,40,12,historical,true);
    AddVersionLabel(page);
    return page;
  }

  // Controls built after the form first appears miss its initial DPI scaling.
  internal void ScaleToWindow(Control content){
    float scale=(float)ClientSize.Width/LayoutSize.Width;
    if(scale!=1f)content.Scale(new SizeF(scale,scale));
  }

  internal async Task<DialogResult> ShowReview(ReviewPage page,Button cancel,Button accept,
      ReviewPage parent=null,Button alternative=null){
    if(closing||!Visible||activeReview!=parent)return DialogResult.Cancel;
    var previous=ActiveControl;
    var background=(Panel)parent??workspace;
    page.Previous=parent;
    activeReview=page;
    try{
      cancel.Click+=(s,e)=>page.Finish(DialogResult.Cancel);
      accept.Click+=(s,e)=>page.Finish(DialogResult.OK);
      if(alternative!=null)alternative.Click+=(s,e)=>page.Finish(DialogResult.Yes);
      ScaleToWindow(page);
      page.Dock=DockStyle.Fill;
      Controls.Add(page);
      page.BringToFront();
      background.Enabled=false;
      cancel.Focus();
      var result=await page.Decision.Task;
      return closing||!Visible||WindowState==FormWindowState.Minimized?DialogResult.Cancel:result;
    }finally{
      activeReview=parent;
      Controls.Remove(page);
      background.Enabled=true;
      if(!closing&&previous!=null&&previous.CanFocus)previous.Focus();
    }
  }

  protected override bool ProcessDialogKey(Keys key){
    if(activeReview!=null&&key==Keys.Escape){
      activeReview.Finish(DialogResult.Cancel);
      return true;
    }
    return base.ProcessDialogKey(key);
  }

#if WEBSITE_TRIAL
  async Task<bool> ConfirmNodeSetup(string title,string question,string summary,string node,
      string detailTitle,string detail,string action,bool warning=false){
    if(!Observation.IsFingerprint(node))return false;
    using(var page=Review(title)){
      page.BackColor=dark;
      var panel=new Panel{Bounds=new Rectangle(20,56,448,426),BackColor=surface};
      page.Controls.Add(panel);
      TextAt(panel,question,19,15,412,42,16,paper,true);
      TextAt(panel,summary,20,62,408,65,10.5f,muted).TextAlign=ContentAlignment.TopLeft;

      var fingerprint=new Panel{Bounds=new Rectangle(20,135,406,87),BackColor=raised};
      panel.Controls.Add(fingerprint);
      TextAt(fingerprint,"Node fingerprint",14,6,370,25,10,historical,true);
      var value=TextAt(fingerprint,node.Substring(0,32)+"\r\n"+node.Substring(32),14,32,376,46,10,paper);
      value.Font=new Font("Consolas",11);
      value.AccessibleName="Node fingerprint "+node;

      TextAt(panel,detailTitle,20,236,408,28,10,warning?amber:paper,true);
      TextAt(panel,detail,20,268,408,96,10,muted).TextAlign=ContentAlignment.TopLeft;
      var decline=ActionButton(panel,"No",20,374,190);
      var approve=ActionButton(panel,action,224,374,202,true);
      decline.TabIndex=0;approve.TabIndex=1;
      var exit=ActionButton(page,"Exit",385,495,83);
      exit.Click+=(s,e)=>Close();
      return await ShowReview(page,decline,approve)==DialogResult.OK;
    }
  }
#endif

  internal async Task<bool> ConfirmReview(string title,string text,ReviewPage parent=null,bool notice=false){
    using(var page=Review(title)){
      TextAt(page,text,20,78,448,380,10.5f,paper).TextAlign=ContentAlignment.TopLeft;
      var decline=ReviewDecision(page,notice?"Back":"No");
      var accept=ReviewDecision(page,"Yes",true);
      accept.Visible=!notice;
      return await ShowReview(page,decline,accept,parent)==DialogResult.OK;
    }
  }
  /* END: In-window reviews */

  public LocalWindow() {
#if PIN_LAB && QUALIFICATION
    SyntheticDetection=()=>false;
#endif
    Text="PinHive Connect";BackColor=dark;ForeColor=paper;
    AutoScaleDimensions=new SizeF(96,96);AutoScaleMode=AutoScaleMode.Dpi;
    ClientSize=LayoutSize;FormBorderStyle=FormBorderStyle.FixedDialog;
    StartPosition=FormStartPosition.CenterScreen;MaximizeBox=false;
    Controls.Add(workspace);
    using(var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("logo.png"))
    using(var img=Image.FromStream(stream)) {
      Logo=new Bitmap(img);
      IntPtr raw=Logo.GetHicon();
      try{using(var ico=Icon.FromHandle(raw))appIcon=(Icon)ico.Clone();}finally{DestroyIcon(raw);}
      Icon=appIcon;
      workspace.Controls.Add(new PictureBox {Image=Logo,SizeMode=PictureBoxSizeMode.Zoom,Bounds=new Rectangle(20,10,36,36)});
    }
    sectionTitle=TextAt(workspace,"Getting started",66,8,344,40,12,historical,true);

    card=Block(56,188);
    TextAt(card,"Node activity",16,8,193,32,13,paper,true);
    State=TextAt(card,"Not checked",191,9,239,30,10,muted,true);
    State.TextAlign=ContentAlignment.MiddleRight;
    Binding=TextAt(card,"Count the content roots pinned on this node. A pinned folder counts as one root.",16,77,418,52,9.5f,muted);
    ChangeNode=BackHome=ActionButton(workspace,"Back to My node",20,495,150);
    BackHome.Click+=(s,e)=>Dashboard();
    Inventory=new CheckBox{Bounds=new Rectangle(16,44,418,30),Font=new Font("Segoe UI",10),Text="Include pinned content count",TabIndex=1};
    card.Controls.Add(Inventory);
    StartCheck=ActionButton(card,"Check for 60 seconds",16,138,218,true);StartCheck.TabIndex=2;
    CancelCheck=ActionButton(card,"Cancel",247,138,102);CancelCheck.TabIndex=3;
    Clock=TextAt(card,"",355,139,80,34,11,paper,true);Clock.TextAlign=ContentAlignment.MiddleCenter;
    stats=Block(254,174);
    TextAt(stats,"Local activity",16,6,190,32,12,paper,true);
    Stamp=TextAt(stats,"No sample",188,6,244,32,9.5f,muted);
    Stamp.TextAlign=ContentAlignment.MiddleRight;
    Version=Metric(stats,"Kubo version",38);Roots=Metric(stats,"Pinned roots",63);
    Incoming=Metric(stats,"Received",88);Outgoing=Metric(stats,"Sent",113);Total=Metric(stats,"Combined traffic",138);
    Total.ForeColor=lime;
    Note=TextAt(workspace,"",22,430,448,58,10,muted);
    AddVersionLabel(workspace);
    var quit=ActionButton(workspace,"Exit",385,495,83);
    card.TabIndex=0;quit.TabIndex=2;
    ChangeNode.TabIndex=0;
    StartCheck.Click+=(s,e)=>BeginCheck();
    CancelCheck.Click+=(s,e)=>Cancel("cancelled");
    CancelButton=CancelCheck;
    SetupPages();
    tray.Icon=Icon;tray.Text="PinHive Connect · Double-click to open";tray.ContextMenuStrip=menu;
    menu.Items.Add("Open PinHive Connect",null,(s,e)=>RestoreWindow());
    menu.Items.Add("Exit and stop",null,(s,e)=>Close());
    tray.DoubleClick+=(s,e)=>RestoreWindow();
    quit.Click+=(s,e)=>Close();
    heartbeat.Tick+=(s,e)=>PaintState();
    FormClosing+=(s,e)=>{
      closing=true;
      for(var page=activeReview;page!=null;page=page.Previous)page.Finish(DialogResult.Cancel);
      heartbeat.Stop();ageTimer.Stop();
#if WEBSITE_TRIAL
      EndWebsite();
#endif
      if(Current!=null)Current.Dispose();
    };
    FormClosed+=(s,e)=>{heartbeat.Dispose();exact.Dispose();tray.Visible=false;tray.Dispose();menu.Dispose();appIcon.Dispose();Logo.Dispose();};
#if WEBSITE_TRIAL && !PIN_LAB
    Shown+=(s,e)=>EnsureWebsite();
    menu.Items.Add("Copy guest address",null,(s,e)=>CopyGuestAddress());
#endif
    Shown+=(s,e)=>{tray.Visible=true;};
    ShowSetup(false);
  }
  Label Metric(Control panel,string name,int y){
    TextAt(panel,name,16,y,169,25,10,muted);
    var value=TextAt(panel,"Unknown",180,y,252,25,10,paper,true);
    value.TextAlign=ContentAlignment.MiddleRight;
    return value;
  }
  void RestoreWindow(){
    Show();WindowState=FormWindowState.Normal;
    if(!activity&&!selecting&&Home.Visible)RenderHome();
    PaintState();
    if(ShowInTaskbar)Activate();
  }
  void ClearMetrics(){
    sampleAge.Reset();sampleHistorical=false;
    exact.RemoveAll();Incoming.AccessibleDescription=Outgoing.AccessibleDescription=Total.AccessibleDescription="";Last=null;Version.Text=Roots.Text=Incoming.Text=Outgoing.Text=Total.Text="Unknown";Stamp.Text="No sample";
  }
  // Re-verifying the same daemon must not revive a retired measurement.
  internal Reading ShareableActivity {
    get{return HasVerifiedIdentity&&!sampleHistorical&&sampleAge.IsRunning&&sampleAge.ElapsedMilliseconds<90000&&
      Last!=null&&!Last.Stale(DateTime.UtcNow)?Last:null;}
  }
  void MarkSampleHistorical(){
    if(Last==null||sampleHistorical)return;
    sampleHistorical=true;
    Stamp.Text="Earlier · "+Stamp.Text;
    Total.ForeColor=historical;
  }
  internal static string Bytes(long n){
    decimal unit=n>=1000000000?1000000000:n>=1000000?1000000:n>=1000?1000:1;
    string label=unit==1000000000?"GB":unit==1000000?"MB":unit==1000?"KB":"B";
    return (n/unit).ToString("0.##",System.Globalization.CultureInfo.InvariantCulture)+" "+label;
  }
  void Traffic(Label label,long value){
    label.Text=Bytes(value);
    label.AccessibleDescription=value.ToString("N0")+(value==1?" byte":" bytes");
    exact.SetToolTip(label,label.AccessibleDescription);
  }
  internal void Display(Reading m){
    AcceptIdentity(m);Last=m;State.Text="Check complete";State.ForeColor=lime;
    sampleHistorical=false;sampleAge.Restart();Total.ForeColor=lime;
    Version.Text=m.Version;Roots.Text=m.Roots=="-"?"Not requested":m.Roots;
    Traffic(Incoming,m.Incoming);Traffic(Outgoing,m.Outgoing);Traffic(Total,m.Incoming+m.Outgoing);
    Stamp.Text=m.Checked.ToLocalTime().ToString("MMM d, HH:mm:ss")+"  /  "+(m.Elapsed/1000.0).ToString("0.0")+" s";
    Note.Text="Node ID matched before and after the check. Traffic is provisional and stays in this session.";
    SaveActivity(m);
  }
  internal static string DiscoveryMessage(string reason){
    switch(reason){
      case "offline":return "Open IPFS Desktop, wait for startup and check again. You can also browse as a guest.";
      case "rpc-address":return "The Kubo API address is invalid or unsupported. Only IPv4 loopback RPC on 127.0.0.1 is supported.";
      case "rpc-path":return "The local Kubo API file could not be read safely. Check the repository location and access.";
      case "rpc-missing":return "Desktop is open but its loopback RPC is not listening. Wait for the daemon to start and check again.";
      case "rpc-bind":return "The RPC listener is not exclusively on 127.0.0.1. Connect stopped before sending a request.";
      case "rpc-owner":return "Another process owns the RPC port. Check IPFS Desktop before retrying.";
      case "rpc-response":return "The RPC response was incomplete, invalid or too large. Check the Kubo service and retry.";
      case "rpc-connect":return "The verified RPC listener refused or lost the connection. Check Desktop and retry.";
      case "rpc-scope":return "This observer requires the operational Connect build for custom RPC ports.";
      default:return "Could not confirm the RPC listener and its owner. Check IPFS Desktop and retry.";
    }
  }
  internal void Fail(string reason){
    Failure=reason;MarkSampleHistorical();IdentityResult=null;ageTimer.Stop();age.Reset();
    if(reason.StartsWith("rpc-",StringComparison.Ordinal)){
      detectedAt=DateTime.UtcNow;detected=false;ClearAccess();
#if WEBSITE_TRIAL
      RevokeWebsite();
#endif
      State.Text="RPC unavailable";State.ForeColor=amber;Note.Text=DiscoveryMessage(reason);return;
    }
    if(System.Text.RegularExpressions.Regex.IsMatch(reason,@"\Aversion\|[0-9]{1,3}(?:\.[0-9]{1,3}){2}\z")){
      detectedAt=DateTime.UtcNow;detected=true;
      var reported=reason.Substring(8);
      State.Text="Unsupported version";State.ForeColor=amber;
      Note.Text="Kubo "+reported+" has no approved profile. Check for a supported IPFS Desktop update.";
#if WEBSITE_TRIAL
      RevokeWebsite();
#endif
      return;
    }
    if(reason!="cancelled"&&reason!="integrity"){
      detectedAt=DateTime.UtcNow;
      if(reason=="offline")detected=false;
      else if(reason=="mismatch"||reason=="version")detected=true;
      else detected=null;
    }
    if(reason=="changed"||reason=="mismatch"||reason=="image"){blocked=true;history=null;ClearAccess();}
#if WEBSITE_TRIAL
    if(reason=="offline"||reason=="changed"||reason=="mismatch"||reason=="image"||reason=="access"||reason=="key-expired"||reason=="unscoped"||reason=="read-declined")RevokeWebsite();
#endif
    State.Text="Check stopped";State.ForeColor=reason=="offline"?inactive:error;
    switch(reason){
      case "key-expired":State.Text="Access expired";Note.Text="Verify your node again from My node.";break;
      case "read-declined":State.Text="No access granted";Note.Text="Browse as a guest or verify again. Approve within 90 seconds while IPFS Desktop is running.";break;
      case "unscoped":State.Text="Access changed";Note.Text="Check Desktop and verify again. Connect will ask before changing access. Guest browsing remains available.";break;
      case "access":State.Text="Access denied";
#if WEBSITE_TRIAL
        if(BuildIdentity.Operational){Note.Text="An enrolled read grant is required. Verify the approved Desktop setup or use guest browsing.";break;}
#endif
        Note.Text=deniedOwner!=0?"Kubo refused this read. If you have a separate read-only Kubo key, enter it in Settings.":"Kubo refused this read. Verify the node again. Keep access restrictions enabled.";break;
      case "version":Note.Text="No valid Kubo version response. Check the Desktop RPC endpoint and access.";break;
      case "identity":Note.Text="Kubo did not return a usable offline identity. Verify again after Desktop starts.";break;
      case "image":State.Text="Kubo unverified";Note.Text="Connect requires the reviewed Kubo 0.43.1 bundled with IPFS Desktop. The location or file could not be verified.";break;
      case "offline":State.Text="Unavailable";Note.Text="Open IPFS Desktop and let it finish starting. Return to My node to verify again.";break;
      case "mismatch":case "changed":State.Text="Node changed";Note.Text="Compare the node ID in IPFS Desktop. Use Settings to forget this session before setting up a different node.";break;
      case "roots":Note.Text="The pin list could not be counted. Verify from My node, then try again with the pinned count turned off.";break;
      case "interval":Note.Text="The clock or traffic counters changed. Verify from My node and try again when the node is stable.";break;
      case "timeout":State.Text="Check timed out";Note.Text="Give IPFS Desktop time to respond, then verify again from My node.";break;
      case "cancelled":State.Text="Cancelled";State.ForeColor=muted;Note.Text="Check cancelled. No new measurements were recorded.";break;
      case "integrity":State.Text="App files unverified";Note.Text="PinHive Connect could not verify its runtime or observer. Close it and use a verified copy.";break;
      default:Note.Text="The local check could not be verified. Check IPFS Desktop before trying again from My node.";break;
    }
  }
  void Cancel(string reason){
    if(Current==null)return;
    Failure=reason;CancelCheck.Enabled=false;Current.Dispose();
  }
  void PaintState(){
    bool busy=Current!=null;
    if(busy&&elapsed.Elapsed.TotalSeconds>=(checking?12:85)&&Failure==null){Cancel("timeout");return;}
    bool waiting=cooldown.IsRunning&&cooldown.Elapsed.TotalSeconds<60;
    Settings.Enabled=!busy&&!selecting;
    Settings.Visible=!selecting;
#if WEBSITE_TRIAL
    if(website!=null&&website.Active&&!website.Connected)Settings.Visible=Settings.Enabled=false;
#endif
    ChangeNode.Enabled=!busy;
    Inventory.Enabled=activity&&!busy&&VerifiedSession;
    StartCheck.Enabled=activity&&!busy&&!waiting&&VerifiedSession;
    CancelCheck.Enabled=busy&&Failure==null;
    Clock.Text=busy?(sample.IsRunning?Math.Max(0,60-(int)sample.Elapsed.TotalSeconds)+" s":"..."):waiting?(60-(int)cooldown.Elapsed.TotalSeconds)+" s":"";
    if(waiting&&!busy)StartCheck.Text="Check again in";
    else StartCheck.Text=busy?"Checking...":"Check for 60 seconds";
    if(Last!=null&&(Last.Stale(DateTime.UtcNow)||sampleAge.Elapsed.TotalSeconds>=90))MarkSampleHistorical();
    if(sampleHistorical&&!busy&&Failure==null&&State.Text!="Past sample"){
      State.Text="Past sample";State.ForeColor=historical;
      Note.Text="Earlier activity is shown below. Start a new check for a fresh sample.";
    }
    heartbeat.Enabled=busy||(activity&&(waiting||(Last!=null&&!sampleHistorical)));
  }
  async void BeginCheck(){
#if WEBSITE_TRIAL
    if(website?.CheckingDetails==true)return;
#endif
    if(closing||!activity||!VerifiedSession||Current!=null||!StartCheck.Enabled||cooldown.IsRunning&&cooldown.Elapsed.TotalSeconds<60)return;
    var check=Current=new Observation();
    MarkSampleHistorical();Failure=null;sample.Reset();elapsed.Restart();cooldown.Restart();
    State.Text="Checking identity";State.ForeColor=paper;
    Note.Text="Checking IPFS Desktop locally. You can cancel at any time.";PaintState();
    try{
      var reading=await Observe(check,Inventory.Checked,()=>{
        if(!closing&&Failure==null){
          sample.Restart();State.Text="Measuring traffic";
          Note.Text="Measuring IPFS activity. Keep IPFS Desktop running. No further action is required.";PaintState();
        }
      });
      if(!closing&&Failure==null)Display(reading);
    }catch(Unavailable ex){if(Failure==null)Failure=ex.Message;}
    catch(IOException){if(Failure==null)Failure="integrity";}
    catch{if(Failure==null)Failure="invalid";}
    finally{
      check.Dispose();Current=null;
      if(!closing){if(Failure!=null)Fail(Failure);PaintState();}
    }
  }
}

// Match the approved controls while preserving the system high-contrast rendering.
sealed class PilotButton : Button {
  protected override void OnPaint(PaintEventArgs e){
    if(Enabled||SystemInformation.HighContrast){base.OnPaint(e);return;}
    e.Graphics.Clear(Color.FromArgb(28,44,48));
    using(var border=new Pen(Color.FromArgb(53,77,80)))
      e.Graphics.DrawRectangle(border,0,0,Width-1,Height-1);
    TextRenderer.DrawText(e.Graphics,Text.Replace("&&","&"),Font,ClientRectangle,
      Color.FromArgb(172,190,188),TextFormatFlags.NoPrefix|TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter);
  }
}
