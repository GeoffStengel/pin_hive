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
  readonly Func<bool> stillEnrolled;
  internal readonly string EnrollmentDigest;
  readonly string node;
  readonly long owner;
  readonly Stopwatch age=Stopwatch.StartNew();
  readonly DateTime issued=DateTime.UtcNow;
  bool disposed;
  internal bool Stock {get{return value==null;}}
#if WEBSITE_TRIAL
  // Anonymous at Kubo, still bound to one verified Desktop lifetime in Connect.
  internal ReadAccess(string fingerprint,long stamp){
    if(!BuildIdentity.Operational||!Observation.IsFingerprint(fingerprint)||stamp==0)
      throw new InvalidDataException();
    node=fingerprint;owner=stamp;
  }
#endif

  internal ReadAccess(SecureString secret,string fingerprint,long stamp,Func<bool> valid=null,string digest=null){
    if(secret==null||secret.Length!=64||!Observation.IsFingerprint(fingerprint)||stamp==0)
      throw new InvalidDataException();
    value=secret.Copy();
    value.MakeReadOnly();
    node=fingerprint;owner=stamp;stillEnrolled=valid;EnrollmentDigest=digest;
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
    if(stillEnrolled!=null&&!stillEnrolled())throw new Unavailable("access");
  }
  // The native owner both verifies and uses the exact connected socket.
  // No worker-provided path, header, socket descriptor or credential response.
  static string Route(string name){
    switch(name){
      case "version":return "version";
      case "identity":return "id?offline=true&timeout=2s";
      case "traffic":return "stats/bw?poll=false&timeout=2s";
      case "roots":return "pin/ls?type=recursive&offline=true&stream=false&timeout=2s";
      case "direct":return "pin/ls?type=direct&offline=true&stream=false&timeout=2s";
      case "repository":return "repo/stat?size-only=true&timeout=2s";
      default:throw new InvalidDataException();
    }
  }
  static string Line(byte[] wire,ref int at,int end){
    int start=at;
    while(at<end&&wire[at]!=13){
      if(wire[at]<32||wire[at]>126||at-start>=8192)throw new InvalidDataException();
      at++;
    }
    if(at+2>end||wire[at+1]!=10)throw new InvalidDataException();
    at+=2;
    return Encoding.ASCII.GetString(wire,start,at-start-2);
  }
  // One close-delimited connection per request. Only unambiguous JSON with
  // explicit size or canonical chunk framing can enter the private pipe.
  static byte[] Body(byte[] wire,int end,int limit,int sent,bool car,bool counts){
    int at=0;
    var status=Line(wire,ref at,end);
    if(status.StartsWith("HTTP/1.1 403 ",StringComparison.Ordinal)||
       status.StartsWith("HTTP/1.1 401 ",StringComparison.Ordinal))throw new Unavailable("access");
    if(status!="HTTP/1.1 200 OK")throw new InvalidDataException();
    var headers=new System.Collections.Generic.Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
    while(true){
      var line=Line(wire,ref at,end);
      if(at>8192||headers.Count>64)throw new InvalidDataException();
      if(line=="")break;
      int colon=line.IndexOf(':');
      if(colon<1)throw new InvalidDataException();
      var key=line.Substring(0,colon);
      if(!System.Text.RegularExpressions.Regex.IsMatch(key,@"\A[A-Za-z0-9-]+\z"))throw new InvalidDataException();
      // Repeated CORS metadata has no bearing on this non-browser client.
      if(!key.StartsWith("Access-Control-",StringComparison.OrdinalIgnoreCase)&&
         !key.Equals("Vary",StringComparison.OrdinalIgnoreCase))
        headers.Add(key,line.Substring(colon+1).Trim().ToLowerInvariant());
    }
    string type,size,transfer;
    if(!headers.TryGetValue("content-type",out type)||
       (car?type!="application/octet-stream"&&type!="application/vnd.ipld.car":
         !System.Text.RegularExpressions.Regex.IsMatch(type,@"\Aapplication/json(?:; *charset=utf-8)?\z"))||
       headers.ContainsKey("content-encoding")||headers.ContainsKey("content-range")||
       headers.ContainsKey("location")||headers.ContainsKey("www-authenticate")||headers.ContainsKey("x-stream-error")||
       headers.TryGetValue("content-length",out size)==headers.TryGetValue("transfer-encoding",out transfer))
      throw new InvalidDataException();
    var info=counts?Encoding.ASCII.GetBytes(sent.ToString(System.Globalization.CultureInfo.InvariantCulture)+" "+
      end.ToString(System.Globalization.CultureInfo.InvariantCulture)+"\n"):new byte[0];
    using(var output=new MemoryStream()){
      output.Write(info,0,info.Length);
      if(size!=null){
        if(size!=(end-at).ToString(System.Globalization.CultureInfo.InvariantCulture)||end-at>limit)throw new InvalidDataException();
        output.Write(wire,at,end-at);
      }else{
        if(transfer!="chunked")throw new InvalidDataException();
        while(true){
          var line=Line(wire,ref at,end);
          if(!System.Text.RegularExpressions.Regex.IsMatch(line,@"\A(?:0|[1-9a-fA-F][0-9a-fA-F]{0,4})\z"))throw new InvalidDataException();
          int count=Convert.ToInt32(line,16);
          if(count>end-at||output.Length-info.Length+count>limit)throw new InvalidDataException();
          output.Write(wire,at,count);
          at+=count;
          if(Line(wire,ref at,end)!="")throw new InvalidDataException();
          if(count==0)break;
        }
        if(at!=end)throw new InvalidDataException();
      }
      if(output.Length==info.Length||end-(output.Length-info.Length)>16384)throw new InvalidDataException();
      return output.ToArray();
    }
  }
  internal async Task<byte[]> Read(string name,string fingerprint,long stamp,ConnectedOwner held,
      System.Threading.CancellationToken cancel){
    try{
      return await Exchange(Route(name),fingerprint,stamp,held,cancel,
        name=="roots"||name=="direct"?262144:32768,null,null,false,null);
    }catch(InvalidDataException){throw new Unavailable("rpc-response");}
    catch(IOException){cancel.ThrowIfCancellationRequested();throw new Unavailable("rpc-connect");}
    catch(ObjectDisposedException){cancel.ThrowIfCancellationRequested();throw new Unavailable("timeout");}
  }
#if WEBSITE_TRIAL
  internal Task<byte[]> Export(string root,bool local,int limit,string fingerprint,long stamp,ConnectedOwner held,
      System.Threading.CancellationToken cancel,Action guard,OperationalAccess session){
    if(!BuildIdentity.Operational||(!BuildIdentity.OwnerLocalExportQualified&&!session.TestGrant(fingerprint,stamp,held))||
       guard==null||
       !System.Text.RegularExpressions.Regex.IsMatch(root,@"\A[a-zA-Z0-9]{32,160}\z")||limit<1||limit>8388608)
      throw new InvalidDataException();
    // Kubo's local-only export can omit missing descendants. The caller
    // must still validate the complete DAG against the requested root.
    return Exchange("dag/export?arg="+root+(local?"&local-only=true&offline=true":"")+"&timeout=25s",
      fingerprint,stamp,held,cancel,limit,null,null,true,guard);
  }
  internal async Task Import(byte[] car,string digest,string root,string fingerprint,long stamp,ConnectedOwner held,
      System.Threading.CancellationToken cancel,Action guard,OperationalAccess session){
    if(!BuildIdentity.Operational||((!BuildIdentity.OwnerLocalExportQualified||!BuildIdentity.OwnerImportQualified)&&
       !session.TestGrant(fingerprint,stamp,held))||guard==null||
       !System.Text.RegularExpressions.Regex.IsMatch(root,@"\A[a-zA-Z0-9]{32,160}\z")||
       car.Length<1||car.Length>8388608||PrivateStorage.Digest(car)!=digest)throw new InvalidDataException();
    string boundary="ph"+Guid.NewGuid().ToString("N");
    // Never let a delimiter inside a block form a second file.
    var marker=Encoding.ASCII.GetBytes("--"+boundary);
    for(int i=0;i<=car.Length-marker.Length;i++){
      if(car[i]!=45)continue;
      int j=1;
      while(j<marker.Length&&car[i+j]==marker[j])j++;
      if(j==marker.Length)throw new InvalidDataException();
    }
    var first=Encoding.ASCII.GetBytes("--"+boundary+"\r\nContent-Disposition: form-data; name=\"file\"; filename=\"verified.car\"\r\nContent-Type: application/octet-stream\r\n\r\n");
    var last=Encoding.ASCII.GetBytes("\r\n--"+boundary+"--\r\n");
    var body=new byte[first.Length+car.Length+last.Length];
    try{
      first.CopyTo(body,0);car.CopyTo(body,first.Length);last.CopyTo(body,first.Length+car.Length);
      // Bind the actual multipart payload, independently of the caller's buffer.
      using(var sha=System.Security.Cryptography.SHA256.Create()){
        var copied=BitConverter.ToString(sha.ComputeHash(body,first.Length,car.Length)).Replace("-","").ToLowerInvariant();
        if(copied!=digest)throw new InvalidDataException();
      }
      var reply=await Exchange("dag/import?pin-roots=true&offline=true&fast-provide-root=false&fast-provide-dag=false&timeout=20s",
        fingerprint,stamp,held,cancel,4096,body,boundary,false,guard);
      var expected="{\"Root\":{\"Cid\":{\"/\":\""+root+"\"},\"PinErrorMsg\":\"\"}}";
      var text=Encoding.ASCII.GetString(reply);
      if(text!=expected&&text!=expected+"\n")throw new InvalidDataException();
    }finally{Array.Clear(body,0,body.Length);}
  }
#endif
#if WEBSITE_TRIAL
  internal Task<byte[]> StorageHint(string fingerprint,long stamp,ConnectedOwner held,
      System.Threading.CancellationToken cancel,Action guard){
    return Exchange("repo/stat?offline=true&timeout=2s",fingerprint,stamp,held,cancel,4096,null,null,false,guard);
  }
#endif
  async Task<byte[]> Exchange(string route,string fingerprint,long stamp,ConnectedOwner held,
      System.Threading.CancellationToken cancel,int limit,byte[] body,string boundary,bool car,Action guard){
    Require(fingerprint,stamp);
    var prefix=Encoding.ASCII.GetBytes("POST /api/v0/"+route+" HTTP/1.1\r\nHost: 127.0.0.1:"+held.RpcPort.ToString(System.Globalization.CultureInfo.InvariantCulture)+"\r\n"+
      (car?"Accept: application/vnd.ipld.car, application/octet-stream\r\n":"Accept: application/json\r\n")+
      (body==null?"":"Content-Type: multipart/form-data; boundary="+boundary+"\r\n")+
      "Content-Length: "+(body==null?"0":body.Length.ToString(System.Globalization.CultureInfo.InvariantCulture))+
      "\r\nAccept-Encoding: identity\r\nConnection: close\r\n"+(Stock?"\r\n":"Authorization: Bearer "));
    var request=new byte[prefix.Length+(Stock?0:68)];
    using(var deadline=System.Threading.CancellationTokenSource.CreateLinkedTokenSource(cancel))
    using(var tcp=new System.Net.Sockets.TcpClient(System.Net.Sockets.AddressFamily.InterNetwork))
    using(deadline.Token.Register(tcp.Close)){
      deadline.CancelAfter(car?25000:body!=null?20000:2900);
      try{await tcp.ConnectAsync(System.Net.IPAddress.Loopback,held.RpcPort);}
      catch(System.Net.Sockets.SocketException){
        cancel.ThrowIfCancellationRequested();
        throw new Unavailable(deadline.IsCancellationRequested?"timeout":"rpc-connect");
      }
      var port=((System.Net.IPEndPoint)tcp.Client.LocalEndPoint).Port;
      var stream=tcp.GetStream();
      var pointer=Stock?IntPtr.Zero:Marshal.SecureStringToGlobalAllocUnicode(value);
      try{
        prefix.CopyTo(request,0);
        for(int i=0;!Stock&&i<64;i++){
          int c=Marshal.ReadInt16(pointer,i*2);
          if(!((c>=48&&c<=57)||(c>=97&&c<=102)))throw new InvalidDataException();
          request[prefix.Length+i]=(byte)c;
        }
        if(!Stock){
          request[request.Length-4]=request[request.Length-2]=13;
          request[request.Length-3]=request[request.Length-1]=10;
        }
        Require(fingerprint,stamp);
        guard?.Invoke();
        if(Desktop.Owner()!=stamp||!held.Matches(port)||tcp.Available!=0)throw new Unavailable("changed");
        deadline.Token.ThrowIfCancellationRequested();
        await stream.WriteAsync(request,0,request.Length,deadline.Token);
      }finally{
        Array.Clear(request,0,request.Length);
        if(pointer!=IntPtr.Zero)Marshal.ZeroFreeGlobalAllocUnicode(pointer);
      }
      if(body!=null){
        guard();
        // Header delivery awaited the socket. Recheck the grant, connection
        // and absence of an early response before releasing the CAR.
        Require(fingerprint,stamp);
        if(Desktop.Owner()!=stamp||!held.Matches(port)||tcp.Available!=0)throw new Unavailable("changed");
        deadline.Token.ThrowIfCancellationRequested();
        await stream.WriteAsync(body,0,body.Length,deadline.Token);
      }
      var wire=new byte[limit+16385];
      int used=0;
      while(true){
        int count=await stream.ReadAsync(wire,used,wire.Length-used,deadline.Token);
        if(count==0)break;
        used+=count;
        if(used==wire.Length)throw new InvalidDataException();
      }
      Require(fingerprint,stamp);
      if(Desktop.Owner()!=stamp)throw new Unavailable("changed");
      deadline.Token.ThrowIfCancellationRequested();
      return Body(wire,used,limit,request.Length,car,guard==null);
    }
  }
  public void Dispose(){
    if(!disposed){disposed=true;value?.Dispose();}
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
      if(resetting)settingFeedback.Text="Access expired. Choose Verify again.";
      else if(activity)Note.Text="Access expired. Verify your node again from My node.";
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
#if WEBSITE_TRIAL
    if(BuildIdentity.Operational){
      accessButton.Text=readAccess==null?"Approve":"End access";
      accessButton.AccessibleName=readAccess==null?"Approve enrolled read access":"End session read access";
    }
#endif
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
#if WEBSITE_TRIAL
    if(BuildIdentity.Operational&&!HasScopedRead)throw new Unavailable("access");
#endif
    try{
      var result=await check.Run(expected,roots,started,identityOnly,details,access);
      if(!ReferenceEquals(access,readAccess))throw new OperationCanceledException();
      // Recheck after the UI continuation, even if the expiry timer is delayed.
      access?.Require(expected,result.OwnerStamp);
      deniedOwner=0;
      return result;
    }catch(Unavailable error){
      if(ReferenceEquals(access,readAccess)&&(error.Message=="access"||error.Message=="key-expired"||error.Message=="changed"||
        error.Message.StartsWith("rpc-",StringComparison.Ordinal)||error.Message=="offline"||error.Message=="image"||error.Message=="mismatch"||
        error.Message.StartsWith("version|",StringComparison.Ordinal))){
        ClearAccess();
        if(!closing&&error.Message=="access"&&check.OwnerStamp!=0)deniedOwner=check.OwnerStamp;
        if(!closing)ShowAccess();
      }
      throw;
    }
  }

#if WEBSITE_TRIAL
  internal bool HasScopedRead {get{return readAccess!=null&&(readAccess.Stock||readAccess.EnrollmentDigest!=null)&&!readAccess.Expired;}}
  internal ReadAccess ApprovedRead(long stamp){
    if(!HasScopedRead)throw new InvalidDataException();
    readAccess.Require(expected,stamp);
    return readAccess;
  }
  bool ApproveEnrolledRead(Observation current,long stockOwner=0){
    bool stock=stockOwner!=0;
    long stamp=stock?stockOwner:deniedOwner;
    string node=expected;
    if(stamp==0||closing||blocked||!Visible||Current!=current||!Observation.IsFingerprint(node))return false;
    string question=stock?"Allow Connect to read this local IPFS Desktop node? Other local apps retain their own IPFS access. No Desktop settings will change.":
      "Use this node’s enrolled read grant for this session?";
    var promptAge=Stopwatch.StartNew();
    var promptedAt=DateTime.UtcNow;
    if(MessageBox.Show(this,question+"\n\n"+node+
      "\n\nConnect can check identity, traffic, pin lists and repository size for up to eight hours. Retrieval and pinning need separate approval. End access in Settings or exit to stop this session. This request expires in 90 seconds.",
      "PinHive Connect",MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.Yes||
      closing||!Visible||blocked||Current!=current||expected!=node||(!stock&&deniedOwner!=stamp)||readAccess!=null)return false;
    try{
      if(Desktop.Owner()!=stamp||current!=null&&Failure!=null)return false;
      var elapsed=DateTime.UtcNow-promptedAt;
      if(elapsed<TimeSpan.Zero||elapsed.TotalSeconds>=90||promptAge.ElapsedMilliseconds>=90000)return false;
      readAccess=stock?new ReadAccess(node,stamp):OperationalAccess.EnrolledRead(node,stamp);
      InvalidateReadiness();deniedOwner=0;accessTimer.Start();ShowAccess();
      return true;
    }catch{ClearAccess();return false;}
  }
#endif
  void EditAccess(){
    if(!resetting||blocked||closing||Current!=null||Confirm.Checked)return;
#if WEBSITE_TRIAL
    if(website?.CheckingDetails==true){settingFeedback.Text="Finish the current check first.";return;}
    RevokeWebsite();
#endif
    if(readAccess!=null){
      ClearAccess();
      settingFeedback.Text="Access ended. Choose Verify again to reconnect.";
      return;
    }
    long stamp=deniedOwner;
    if(stamp==0)return;
#if WEBSITE_TRIAL
    if(BuildIdentity.Operational){
      settingFeedback.Text=ApproveEnrolledRead(null)?"Session grant ready. Select Verify again.":"Read access unavailable.";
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
