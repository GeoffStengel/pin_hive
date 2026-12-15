using System;
using System.Drawing;
using System.Windows.Forms;

/* START: Opt-in local history of completed manual checks. */
public sealed partial class LocalWindow {
  Button resourceSettings;
  ActivityHistory history;

  void SaveActivity(Reading reading){
    if(history==null)return;
    try{
      history.Save(history.WarningMB,reading);
      Note.Text=history.Warning?"Traffic warning reached for saved checks. Review Resources in Settings.":
        "Activity saved on this PC. Settings shows the totals for your completed checks.";
      Note.ForeColor=history.Warning?amber:muted;
    }catch{
      history=null;
      Note.Text="The reading is available for this session. Saving paused because local history could not be verified.";
      Note.ForeColor=amber;
    }
  }

  bool CanReviewResources {
    get{return selecting&&resetting&&!closing&&Current==null&&HasVerifiedIdentity;}
  }
  void ReviewResources(){
    if(!CanReviewResources)return;
#if PIN_LAB
    return;
#else
    ActivityHistory stored;
    try{
      stored=new ActivityHistory(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),expected);
    }catch(PendingActivitySave){
      history=null;
      settingFeedback.Text="Unconfirmed activity save. Files retained. Saving paused.";
      return;
    }catch{
      history=null;
      settingFeedback.Text="Local activity history unavailable. Saving paused.";
      return;
    }
    using(var dialog=new Form{Text="PinHive Connect · Resources",StartPosition=FormStartPosition.CenterParent,
      ClientSize=new Size(462,364),FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,MinimizeBox=false,
      AutoScaleDimensions=new SizeF(96,96),AutoScaleMode=AutoScaleMode.Dpi,ShowInTaskbar=false,
      BackColor=surface,ForeColor=paper,Icon=Icon}){
      TextAt(dialog,"Overall IPFS activity",20,12,420,36,14,paper,true);
      string summary=stored.Count==0?"No saved checks for this node.":
        stored.Count+" checks · "+stored.Seconds+" s · "+Bytes(stored.Total)+" combined\r\nLast saved "+LocalStamp(stored.Latest)+
        (stored.Warning?" · Warning reached":"");
      var totals=TextAt(dialog,summary,20,51,422,52,10,stored.Warning?amber:historical,true);
      if(stored.Count>0){
        var detail="Saved samples only. Received "+stored.Incoming.ToString("N0")+
          " bytes. Sent "+stored.Outgoing.ToString("N0")+" bytes.";
        totals.AccessibleDescription=detail;
        exact.SetToolTip(totals,detail);
      }
      var optIn=new CheckBox{Bounds=new Rectangle(20,107,424,32),TabIndex=0,Checked=history!=null,
        Text="Save completed activity checks this session",Font=new Font("Segoe UI",10)};
      dialog.Controls.Add(optIn);
      TextAt(dialog,"Only the last 30 manual checks are kept, encrypted for your Windows account. Pausing or forgetting this node leaves saved history on this PC.",20,140,422,66,10,muted);
      TextAt(dialog,"Warn at combined MB",20,211,225,32,10,paper,true);
      var warning=new NumericUpDown{Bounds=new Rectangle(258,212,180,32),TabIndex=1,Minimum=0,Maximum=1000000,
        Value=stored.WarningMB,BackColor=raised,ForeColor=paper,Font=new Font("Segoe UI",11),AccessibleName="Warning in decimal megabytes"};
      dialog.Controls.Add(warning);
      TextAt(dialog,"0 turns warnings off. Saved checks include all IPFS activity. They never consume your PinHive allowance.",20,248,422,52,10,muted);
#if WEBSITE_TRIAL
      if(BuildIdentity.Operational){
        dialog.ClientSize=new Size(462,416);
        var limits=ActionButton(dialog,"PinHive usage and allowances",20,362,418);
        limits.TabIndex=4;
        limits.Click+=(s,e)=>ReviewAllowances(dialog);
      }
#endif
      var cancel=ActionButton(dialog,"Cancel",20,310,188);
      var apply=ActionButton(dialog,"Apply",240,310,198,true);
      cancel.TabIndex=2;apply.TabIndex=3;
      cancel.DialogResult=DialogResult.Cancel;apply.DialogResult=DialogResult.OK;
      dialog.CancelButton=cancel;
      DialogResult choice;
      try{choice=dialog.ShowDialog(this);}
      finally{exact.SetToolTip(totals,null);}
      if(choice!=DialogResult.OK||!CanReviewResources)return;
      history=null;
      try{
        if(optIn.Checked||warning.Value!=stored.WarningMB)stored.Save((int)warning.Value,null);
        if(optIn.Checked)history=stored;
        settingFeedback.Text=history==null?"Activity saving is off.":"Activity saving is on for this session.";
      }catch{settingFeedback.Text="History update unconfirmed. Saving paused.";}
    }
#endif
  }
#if WEBSITE_TRIAL
  void ReviewAllowances(Form parent){
    string node=expected;
    long stamp=IdentityResult==null?0:IdentityResult.OwnerStamp;
    try{
      if(!CanRecover(node,stamp))throw new InvalidOperationException();
      ApprovedRead(stamp);
      var store=new PrivateStorage(node);
      var a=store.Usage();
      using(var view=new Form{Text="PinHive Connect · Allowances",StartPosition=FormStartPosition.CenterParent,
        ClientSize=new Size(492,414),FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,MinimizeBox=false,
        AutoScaleDimensions=new SizeF(96,96),AutoScaleMode=AutoScaleMode.Dpi,ShowInTaskbar=false,
        BackColor=surface,ForeColor=paper,Icon=Icon}){
        TextAt(view,"PinHive usage on this node",20,12,452,34,14,paper,true);
        TextAt(view,"Retrieved CAR bytes · "+a.Measured.ToString("N0")+
          "\nUncertain bytes held · "+(a.Held+a.Reserved).ToString("N0")+
          "\nPreservation commitments · "+a.StorageUsed.ToString("N0")+" bytes",20,50,452,72,10,paper);
        TextAt(view,"Cumulative limits. Each preserved root counts its full encoded size, including shared blocks. These figures exclude other apps and do not measure network overhead or physical disk use.",20,124,452,86,10,muted);
        TextAt(view,"Retrieval allowance (MiB)",20,212,274,34,10,paper,true);
        TextAt(view,"Preservation allowance (KiB)",20,252,274,34,10,paper,true);
        var transfer=new NumericUpDown{Bounds=new Rectangle(306,215,162,32),TabIndex=0,Maximum=1024,
          Value=a.TransferMiB,BackColor=raised,ForeColor=paper,AccessibleName="Retrieval allowance in MiB"};
        var storage=new NumericUpDown{Bounds=new Rectangle(306,255,162,32),TabIndex=1,Maximum=1024,
          Value=a.StorageKiB,BackColor=raised,ForeColor=paper,AccessibleName="Preservation allowance in KiB"};
        view.Controls.Add(transfer);view.Controls.Add(storage);
        TextAt(view,a.Reserved>0?"Interrupted retrieval. Apply to retain the full reservation and clear the hold without retrying.":"Limits cannot be reduced below existing commitments. No automatic reset or unpinning.",20,294,452,56,10,a.Reserved>0?amber:muted);
        var cancel=ActionButton(view,"Cancel",20,360,206);
        var save=ActionButton(view,"Apply",246,360,222,true);
        cancel.TabIndex=2;save.TabIndex=3;
        cancel.DialogResult=DialogResult.Cancel;save.DialogResult=DialogResult.OK;
        view.CancelButton=cancel;
        if(view.ShowDialog(parent)!=DialogResult.OK)return;
        if(!CanRecover(node,stamp))throw new InvalidOperationException();
        ApprovedRead(stamp);
        store.Configure(a.Revision,(int)transfer.Value,(int)storage.Value,a.Reserved>0);
      }
    }catch{
      MessageBox.Show(parent,"Allowance check or save unavailable. Disconnect and verify the node again, check Recovery and keep limits above existing commitments.","PinHive Connect");
    }
  }
#endif
}
/* END: Opt-in local history */
