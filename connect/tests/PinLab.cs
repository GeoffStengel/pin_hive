#if PIN_LAB && QUALIFICATION && WEBSITE_TRIAL
using System;
using System.Drawing;
using System.Threading.Tasks;
using System.Windows.Forms;

/* START: Offline-only WinForms coordination host. No launcher or worker binaries. */
static class BuildIdentity {
  internal const string Version="isolated test";
  internal const int ApprovalMs=120000;
  internal static bool QualifiedKubo(string value){return value=="0.43.1";}
  internal static bool LegacyKubo(string value){return false;}
}

sealed class Bundles:IDisposable {
  internal Bundles(bool website=false){throw new InvalidOperationException("Live workers disabled");}
  internal System.Diagnostics.ProcessStartInfo Info {get{throw new InvalidOperationException();}}
  public void Dispose(){}
}

// Only the inherited lab pipe can supply a request. The production worker
// and Desktop owner probe are unavailable in this disposable configuration.
sealed partial class WebsiteConnection {
  readonly TaskCompletionSource<bool> choice=new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
  void BindOfflineReview(){
    allow.Click+=(s,e)=>{
      RefreshApproval();
      if(phase==Phase.Review&&View.Visible&&owner.Visible&&owner.WindowState!=FormWindowState.Minimized&&
         allow.Enabled&&matched.Checked&&!shareCids.Checked&&!shareTraffic.Checked)choice.TrySetResult(true);
    };
    reject.Click+=(s,e)=>choice.TrySetResult(false);
    Cancel.Click+=(s,e)=>choice.TrySetResult(false);
    timer.Tick+=(s,e)=>{
      RefreshApproval();
      if(requestAge.ElapsedMilliseconds>=seconds*1000)choice.TrySetResult(false);
    };
  }
  internal async Task<bool> OfflineReview(string line){
    if(line==null||!System.Text.RegularExpressions.Regex.IsMatch(line,@"\Aapproval\|[0-9a-f]{64}\|[0-9A-F]{8}\|[1-9][0-9]{0,2}\z"))
      throw new InvalidOperationException();
    phase=Phase.Waiting;channel="offline";
    View.Visible=true;View.BringToFront();owner.CancelButton=Cancel;
    Receive("offline|1|"+line);
    if(phase!=Phase.Review)throw new InvalidOperationException();
    shareCids.Visible=shareTraffic.Visible=false;
    status.Text="Offline test only. Compare the address and code in Edge. Share read-only test status. Pinning needs separate approval.";
    matched.Focus();timer.Start();
    bool approved=await choice.Task;
    timer.Stop();owner.ClearApprovalAttention();View.Visible=false;
    return approved&&requestAge.ElapsedMilliseconds<seconds*1000;
  }
}

public sealed partial class LocalWindow {
  bool browser, browserDirectory;
  Button labCancel;
  Label labStatus;
  bool cancelled,completed;
  Observation labOperation;

  [STAThread] static int Main(string[] args){
    if(args.Length!=1||(args[0]!="--offline-directory"&&args[0]!="--offline-browser"&&
        args[0]!="--offline-application-directory"))return 64;
    try{
      Application.EnableVisualStyles();
      using(var form=new LocalWindow()){
        form.browserDirectory=args[0]=="--offline-application-directory";
        form.browser=form.browserDirectory||args[0]=="--offline-browser";
        form.StartLab();
        Application.Run(form);
        return form.completed?0:1;
      }
    }catch{return 1;}
  }

  void StartLab(){
    Text="PinHive Connect · Offline test";
    foreach(Control control in Controls)if(!(control is PictureBox))control.Visible=false;
    sectionTitle.Text="Disposable Kubo repository";sectionTitle.Visible=true;
    var panel=Block(56,265);
    TextAt(panel,browser?"Offline browser pin test":"Directory pin test",18,12,408,40,15,paper,true);
    TextAt(panel,browser&&!browserDirectory?"One block · 64 encoded bytes":"Two files · Five blocks · 317 encoded bytes",18,54,408,32,10,muted);
    labStatus=TextAt(panel,"Waiting for individual approval…",18,92,408,95,11,paper);
    labStatus.AccessibleName="Offline test progress";
    labCancel=ActionButton(panel,"Cancel test",18,205,162);
    labCancel.Click+=(s,e)=>CancelLab();
    CancelButton=labCancel;
    if(!browser)ClientSize=new Size(488,342);
    Shown+=(s,e)=>RunLab();
  }

  void CancelLab(){
    if(cancelled||completed)return;
    cancelled=true;labCancel.Enabled=false;
    labStatus.Text="Cancelling. Waiting for the offline command to stop…";
    Console.WriteLine("cancel");
  }

  async void RunLab(){
    try{
      if(Current!=null||checking||closing||website?.CheckingDetails==true)throw new InvalidOperationException();
      labOperation=Current=new Observation();
      // Exercise the same setup and identity admission checks as the shell.
      expected=new string('a',64);selecting=false;
      int attempts=0;
      SyntheticIdentity=()=>{attempts++;return Task.FromResult(new Reading());};
      ShowSetup(true);CheckIdentity();
      if(selecting||attempts!=0||Current!=labOperation)throw new InvalidOperationException();
      Console.WriteLine("ready");
      if(browser){
        labCancel.Parent.Visible=false;
        var request=await Task.Run(()=>Console.ReadLine());
        if(cancelled||closing)return;
        website=new WebsiteConnection(this);
        if(!await website.OfflineReview(request)||cancelled||closing){CancelLab();return;}
        labCancel.Parent.Visible=true;
        CancelButton=labCancel;
        Console.WriteLine("approved "+request.Split('|')[1]);
      }
      int step=0;
      while(!closing){
        var line=await Task.Run(()=>Console.ReadLine());
        if(closing)return;
        if(line==null||Current!=labOperation)throw new InvalidOperationException();
        if(browser){
          if(line!="verified"||cancelled)throw new InvalidOperationException();
          labOperation.Dispose();Current=null;completed=true;labCancel.Enabled=false;
          labStatus.Text="Preservation verified. One recorded contribution · "+(browserDirectory?"317":"64")+" encoded bytes.";
          Console.WriteLine("released");
          await Task.Delay(1800);
          break;
        }else if(line=="staged"&&step==0){
          step=1;
          labStatus.Text="2 of 5 blocks staged. The directory is not pinned.";
          Console.WriteLine("staged");
        }else if(line=="exercise-cancel"&&step==1){
          labCancel.PerformClick();
        }else if(line=="recover"&&step==1){
          step=2;labCancel.Enabled=false;
          labStatus.Text="Staging stopped. Checking the journal and local blocks…";
          Console.WriteLine("recovering");
        }else if(line=="unresolved"&&step==2){
          labOperation.Dispose();Current=null;
          completed=true;
          labStatus.Text="Directory not pinned. The journal blocks another write. No credit was assigned.";
          Console.WriteLine("released");
          await Task.Delay(1800);
          break;
        }else throw new InvalidOperationException();
      }
    }catch{Environment.ExitCode=1;}
    finally{if(!IsDisposed)Close();}
  }
}
/* END: Offline-only WinForms coordination host */
#endif
