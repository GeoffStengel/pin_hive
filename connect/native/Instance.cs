using System;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Threading;
using System.Windows.Forms;

/* START: Per-logon desktop session. No window messages, network listeners or command payloads. */
sealed class Instance:IDisposable {
  readonly Mutex gate;
  readonly string name;
  readonly SecurityIdentifier sid;
  EventWaitHandle wake;
  RegisteredWaitHandle watch;
  bool primary;
  volatile bool stopping;
  int queued;
  readonly System.Diagnostics.Stopwatch lastReveal=new System.Diagnostics.Stopwatch();
  internal Instance(string product){
    using(var user=WindowsIdentity.GetCurrent())sid=user.User;
    name=@"Local\"+product+"."+sid.Value;
    bool created;
    var security=new MutexSecurity();
    security.SetAccessRuleProtection(true,false);
    security.AddAccessRule(new MutexAccessRule(sid,MutexRights.FullControl,AccessControlType.Allow));
    gate=new Mutex(false,name+".owner",out created,security);
    if(!sid.Equals(gate.GetAccessControl().GetOwner(typeof(SecurityIdentifier)))){
      gate.Dispose();throw new UnauthorizedAccessException();
    }
  }
  internal bool Acquire(){
    for(int attempt=0;attempt<70;attempt++){
      try{primary=gate.WaitOne(0);}catch(AbandonedMutexException){primary=true;}
      if(primary){
        bool fresh;
        var acl=new EventWaitHandleSecurity();
        acl.SetAccessRuleProtection(true,false);
        acl.AddAccessRule(new EventWaitHandleAccessRule(sid,EventWaitHandleRights.FullControl,AccessControlType.Allow));
        wake=new EventWaitHandle(false,EventResetMode.AutoReset,name+".show",out fresh,acl);
        if(!fresh)throw new UnauthorizedAccessException();
        return true;
      }
      try{
        using(var signal=EventWaitHandle.OpenExisting(name+".show",EventWaitHandleRights.Modify|EventWaitHandleRights.ReadPermissions)){
          if(!sid.Equals(signal.GetAccessControl().GetOwner(typeof(SecurityIdentifier))))throw new UnauthorizedAccessException();
          signal.Set();return false;
        }
      }catch(WaitHandleCannotBeOpenedException){Thread.Sleep(25);}
    }
    throw new TimeoutException();
  }
  internal void Listen(LocalWindow form){
    if(!primary||watch!=null)throw new InvalidOperationException();
    var ready=form.Handle;
    watch=ThreadPool.RegisterWaitForSingleObject(wake,(obj,timeout)=>{
      if(stopping||Interlocked.Exchange(ref queued,1)!=0)return;
      try{
        form.BeginInvoke((Action)(()=>{
          try{if(!stopping&&!form.IsDisposed&&!form.Disposing&&(!lastReveal.IsRunning||lastReveal.ElapsedMilliseconds>=500)){lastReveal.Restart();form.Reveal();}}
          finally{Interlocked.Exchange(ref queued,0);}
        }));
      }catch(InvalidOperationException){}
    },null,Timeout.Infinite,false);
  }
  public void Dispose(){
    stopping=true;
    if(watch!=null)watch.Unregister(null);
    if(wake!=null)wake.Dispose();
    if(primary)gate.ReleaseMutex();
    gate.Dispose();
  }
}
/* END: Session activation */
