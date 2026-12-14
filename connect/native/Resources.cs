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
      TextAt(dialog,"Activity history",20,12,420,36,14,paper,true);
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
      TextAt(dialog,"0 turns warnings off. This covers saved checks only. It cannot limit network traffic or count unsampled time.",20,248,422,52,10,muted);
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
}
/* END: Opt-in local history */
