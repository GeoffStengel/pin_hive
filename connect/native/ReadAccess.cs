using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Security;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;

/* START: Session-only read credential. Never serialize it into settings or command arguments. */
sealed class ReadAccess : IDisposable {
  readonly SecureString value;
  readonly string node;
  readonly long owner;
  readonly Stopwatch age=Stopwatch.StartNew();
  readonly DateTime issued=DateTime.UtcNow;
  bool disposed;

  internal ReadAccess(SecureString secret,string fingerprint,long stamp){
    if(secret==null||secret.Length!=64||!Observation.IsFingerprint(fingerprint)||stamp==0)
      throw new InvalidDataException();
    value=secret.Copy();
    value.MakeReadOnly();
    node=fingerprint;owner=stamp;
  }
  internal bool Expired {
    get{
      var now=DateTime.UtcNow;
      return disposed||now<issued||now-issued>=TimeSpan.FromHours(8)||age.Elapsed>=TimeSpan.FromHours(8);
    }
  }
  internal void Require(string fingerprint,long stamp){
    if(node!=fingerprint||owner!=stamp)throw new Unavailable("changed");
    if(Expired)throw new Unavailable("key-expired");
  }
  // Send exactly one short-lived proof to the locked private observer.
  // Bypass the text writer's reusable character buffer for secret bytes.
  internal void Release(StreamWriter writer,string proof,string fingerprint,long stamp){
    Require(fingerprint,stamp);
    var prefix=Encoding.ASCII.GetBytes(proof+"|");
    var bytes=new byte[prefix.Length+66];
    var pointer=Marshal.SecureStringToGlobalAllocUnicode(value);
    try{
      prefix.CopyTo(bytes,0);
      for(int i=0;i<64;i++){
        int c=Marshal.ReadInt16(pointer,i*2);
        if(!((c>=48&&c<=57)||(c>=97&&c<=102)))throw new InvalidDataException();
        bytes[prefix.Length+i]=(byte)c;
      }
      bytes[bytes.Length-2]=13;bytes[bytes.Length-1]=10;
      writer.Flush();
      Require(fingerprint,stamp);
      writer.BaseStream.Write(bytes,0,bytes.Length);
      writer.BaseStream.Flush();
    }finally{
      Array.Clear(bytes,0,bytes.Length);
      Marshal.ZeroFreeGlobalAllocUnicode(pointer);
    }
  }
  public void Dispose(){
    if(!disposed){disposed=true;value.Dispose();}
  }
}
/* END: Session-only read credential */

/* START: Native settings only. No automatic prompts, RPCs, clipboard or persisted credentials. */
public sealed partial class LocalWindow {
  ReadAccess readAccess;
  long deniedOwner;
  Button accessButton;
  readonly Timer accessTimer=new Timer{Interval=30000};

  void SetupAccess(){
    accessButton=ActionButton(setup,"Kubo key",336,136,92);
    accessButton.Font=new Font("Segoe UI",9,FontStyle.Bold);
    accessButton.Click+=(s,e)=>EditAccess();
    accessTimer.Tick+=(s,e)=>{
      if(readAccess==null||!readAccess.Expired)return;
      ClearAccess();
      if(Current!=null)Cancel("key-expired");
      if(closing)return;
      if(resetting)settingFeedback.Text="Read key expired. Choose Verify again.";
      else if(activity)Note.Text="Read key expired. Verify your node again from My node.";
      else if(!selecting&&Home.Visible)RenderHome();
      PaintState();
#if WEBSITE_TRIAL
      RevokeWebsite();
#endif
    };
    FormClosed+=(s,e)=>{ClearAccess();accessTimer.Dispose();};
  }
  void ShowAccess(){
    accessButton.Visible=resetting&&!blocked&&(deniedOwner!=0||readAccess!=null);
    accessButton.Text=readAccess==null?"Kubo key":"Clear key";
    accessButton.AccessibleName=readAccess==null?"Enter session Kubo read key":"Clear session Kubo read key";
  }
  void ClearAccess(){
    accessTimer.Stop();
    if(readAccess!=null&&!closing)InvalidateReadiness();
    readAccess?.Dispose();readAccess=null;deniedOwner=0;
    if(!closing)ShowAccess();
  }
  // A status read that succeeded with an earlier key can only be historical.
  void InvalidateReadiness(){
    IdentityResult=null;
    MarkSampleHistorical();
    ageTimer.Stop();age.Reset();
    resourceSettings.Enabled=false;
  }
  async Task<Reading> Observe(Observation check,bool roots,Action started,bool identityOnly=false,char details='\0'){
    var access=readAccess;
    try{
      var result=await check.Run(expected,roots,started,identityOnly,details,access);
      if(!ReferenceEquals(access,readAccess))throw new OperationCanceledException();
      // Recheck after the UI continuation, even if the expiry timer is delayed.
      access?.Require(expected,result.OwnerStamp);
      deniedOwner=0;
      return result;
    }catch(Unavailable error){
      if(ReferenceEquals(access,readAccess)&&(error.Message=="access"||error.Message=="key-expired"||error.Message=="changed"||
        error.Message=="offline"||error.Message=="image"||error.Message=="mismatch"||
        error.Message.StartsWith("version|",StringComparison.Ordinal))){
        ClearAccess();
        if(!closing&&error.Message=="access"&&check.OwnerStamp!=0)deniedOwner=check.OwnerStamp;
        if(!closing)ShowAccess();
      }
      throw;
    }
  }

  void EditAccess(){
    if(!resetting||blocked||closing||Current!=null||Confirm.Checked)return;
#if WEBSITE_TRIAL
    if(website?.CheckingDetails==true){settingFeedback.Text="Finish the current check first.";return;}
    RevokeWebsite();
#endif
    if(readAccess!=null){
      ClearAccess();
      settingFeedback.Text="Key cleared. Choose Verify again to reconnect.";
      return;
    }
    long stamp=deniedOwner;
    if(stamp==0)return;
#if WEBSITE_TRIAL
    if(BuildIdentity.Operational){
      var approved=MessageBox.Show(this,
        "Use the read-only Kubo key enrolled for node "+expected+" in Windows Credential Manager for this session?"+
        "\n\nThis permits node checks. Retrieval and pinning require separate decisions.",
        "PinHive Connect",MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2);
      if(approved!=DialogResult.Yes||closing||Current!=null||deniedOwner!=stamp||!resetting||blocked)return;
      try{
        readAccess=OperationalAccess.EnrolledRead(expected,stamp);
        InvalidateReadiness();
        deniedOwner=0;accessTimer.Start();ShowAccess();
        settingFeedback.Text="Session key ready. Select Verify again.";
      }catch{
        ClearAccess();
        settingFeedback.Text="Enrolled key unavailable. Check private setup and verify again.";
      }
      return;
    }
#endif
    using(var secret=new SecureString())
    using(var dialog=new Form{Text="PinHive Connect · Kubo access",StartPosition=FormStartPosition.CenterParent,
      ClientSize=new Size(460,386),FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,MinimizeBox=false,
      AutoScaleDimensions=new SizeF(96,96),AutoScaleMode=AutoScaleMode.Dpi,ShowInTaskbar=false,
      BackColor=surface,ForeColor=paper,Icon=Icon}){
      TextAt(dialog,"Session read access",20,12,420,36,14,paper,true);
      TextAt(dialog,"Use only a separate Kubo read key for version, id, stats/bw, pin/ls and repo/stat. Connect cannot check what other permissions a key has.",20,51,420,74,10,muted);
      TextAt(dialog,"Never enter a wallet key, seed phrase, admin or write key.",20,126,420,45,10,amber,true);
      var prompt=TextAt(dialog,"Type bearer: followed by 64 lowercase hex digits.",20,177,420,28,10,paper);
      const string prefix="bearer:";
      int position=0;
      var input=new TextBox{Bounds=new Rectangle(20,210,420,34),UseSystemPasswordChar=true,
        ReadOnly=true,ShortcutsEnabled=false,TabIndex=0,AccessibleName="Session read credential",
        BackColor=raised,ForeColor=paper,Font=new Font("Consolas",11)};
      dialog.Controls.Add(input);
      var consent=new CheckBox{Bounds=new Rectangle(20,250,420,65),TabIndex=1,Font=new Font("Segoe UI",10),
        Text="I verified this key is read-only. Use it for this node until cleared, exit or 8 hours, whichever comes first."};
      dialog.Controls.Add(consent);
      var cancel=ActionButton(dialog,"Cancel",20,330,186);
      var use=ActionButton(dialog,"Use this session",228,330,212,true);
      cancel.TabIndex=2;use.TabIndex=3;use.Enabled=false;
      dialog.CancelButton=cancel;
      cancel.DialogResult=DialogResult.Cancel;use.DialogResult=DialogResult.OK;
      consent.CheckedChanged+=(s,e)=>use.Enabled=consent.Checked&&secret.Length==64;
      input.KeyPress+=(s,e)=>{
        e.Handled=true;
        char c=e.KeyChar;
        if(c=='\b'&&position>0){
          if(position>prefix.Length)secret.RemoveAt(secret.Length-1);
          position--;
        }else if(position<prefix.Length){
          if(c!=prefix[position])return;
          position++;
        }else if(secret.Length<64&&((c>='a'&&c<='f')||(c>='0'&&c<='9'))){
          secret.AppendChar(c);position++;
        }else return;
        consent.Checked=false;
        prompt.Text=position<prefix.Length?"Type bearer: followed by 64 lowercase hex digits.":
          "Read key · "+secret.Length+" of 64 digits";
        input.Text=new string('*',position);
        input.SelectionStart=position;
      };
      if(dialog.ShowDialog(this)!=DialogResult.OK||!consent.Checked||secret.Length!=64||
          !resetting||closing||blocked||Current!=null||deniedOwner!=stamp)return;
      try{
        if(Desktop.Owner()!=stamp)throw new InvalidDataException();
        InvalidateReadiness();
        readAccess=new ReadAccess(secret,expected,stamp);
        deniedOwner=0;accessTimer.Start();ShowAccess();
        settingFeedback.Text="Session key ready. Select Verify again.";
      }catch{
        ClearAccess();
        settingFeedback.Text="Kubo changed. Select Verify again.";
      }
    }
  }
}
/* END: Native settings */
