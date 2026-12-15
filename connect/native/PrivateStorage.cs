using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Win32.SafeHandles;

// No profile path, filenames, ACL or drive selection comes from the page.
// Recover a prepared payload only after both sealed witnesses and the
// continuity head committed its exact digest. Any ambiguity blocks use.
sealed class PrivateStorage {
  const int Maximum=262144;
  readonly string local,retained,node;
  readonly SecurityIdentifier user=WindowsIdentity.GetCurrent().User;
  readonly SecurityIdentifier system=new SecurityIdentifier(WellKnownSidType.LocalSystemSid,null);
  // A cancelled owner may still be finishing a flush when the next binds.
  static readonly object gate=new object();
  [StructLayout(LayoutKind.Sequential)]
  struct FileInfoNative { public uint attributes,ca,cb,aa,ab,wa,wb,volume,hi,lo,links,indexHi,indexLo; }
  [DllImport("kernel32.dll",SetLastError=true)]
  static extern bool GetFileInformationByHandle(SafeFileHandle file,out FileInfoNative info);

  internal PrivateStorage(string fingerprint){
    if(!Observation.IsFingerprint(fingerprint)||fingerprint!=fingerprint.ToLowerInvariant())throw new InvalidDataException();
    node=fingerprint;
    local=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"PinHive.Connect.Private",node);
    retained=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"PinHive.Connect.Witness",node);
  }

  internal static string Digest(byte[] data){
    using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(data)).Replace("-","").ToLowerInvariant();
  }
  void RequireOwner(FileSystemSecurity acl,bool folder){
    if(!user.Equals(acl.GetOwner(typeof(SecurityIdentifier)))||folder&&!acl.AreAccessRulesProtected)
      throw new InvalidDataException();
    bool mine=false;
    foreach(FileSystemAccessRule rule in acl.GetAccessRules(true,true,typeof(SecurityIdentifier))){
      if(rule.AccessControlType!=AccessControlType.Allow||
        !user.Equals(rule.IdentityReference)&&!system.Equals(rule.IdentityReference))throw new InvalidDataException();
      if(user.Equals(rule.IdentityReference)&&rule.FileSystemRights==FileSystemRights.FullControl)mine=true;
    }
    if(!mine)throw new InvalidDataException();
  }
  void Folder(string path,bool create){
    if(!Path.IsPathRooted(path)||path.StartsWith(@"\\")||new DriveInfo(Path.GetPathRoot(path)).DriveType!=DriveType.Fixed)
      throw new InvalidDataException();
    for(string p=Path.GetDirectoryName(Path.GetDirectoryName(path));p!=null;p=Path.GetDirectoryName(p))
      if((File.GetAttributes(p)&FileAttributes.ReparsePoint)!=0)throw new InvalidDataException();
    foreach(var folder in new[]{Path.GetDirectoryName(path),path}){
      if(!Directory.Exists(folder)){
        if(!create)throw new InvalidDataException();
        var acl=new DirectorySecurity();
        acl.SetAccessRuleProtection(true,false);
        acl.SetOwner(user);
        foreach(var id in new[]{user,system})
          acl.AddAccessRule(new FileSystemAccessRule(id,FileSystemRights.FullControl,
            InheritanceFlags.ObjectInherit|InheritanceFlags.ContainerInherit,PropagationFlags.None,AccessControlType.Allow));
        Directory.CreateDirectory(folder,acl);
      }
      if((File.GetAttributes(folder)&FileAttributes.ReparsePoint)!=0)throw new InvalidDataException();
      RequireOwner(Directory.GetAccessControl(folder),true);
    }
  }
  byte[] Entropy(string path){return Encoding.UTF8.GetBytes("PinHive-v1|"+node+"|"+Path.GetFileName(path));}
  byte[] Read(string path,string target=null){
    if((File.GetAttributes(path)&(FileAttributes.Directory|FileAttributes.ReparsePoint))!=0)throw new InvalidDataException();
    using(var file=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read)){
      FileInfoNative info;
      if(!GetFileInformationByHandle(file.SafeFileHandle,out info)||info.links!=1||
        file.Length<1||file.Length>Maximum+8192)throw new InvalidDataException();
      RequireOwner(file.GetAccessControl(),false);
      byte[] data=new byte[(int)file.Length];
      int offset=0;
      while(offset<data.Length){
        int n=file.Read(data,offset,data.Length-offset);
        if(n<=0)throw new EndOfStreamException();
        offset+=n;
      }
      return ProtectedData.Unprotect(data,Entropy(target??path),DataProtectionScope.CurrentUser);
    }
  }
  void Prepare(string path,byte[] value){
    string tmp=path+".pending";
    byte[] sealedBytes=ProtectedData.Protect(value,Entropy(path),DataProtectionScope.CurrentUser);
    using(var file=new FileStream(tmp,FileMode.CreateNew,FileAccess.Write,FileShare.None,4096,FileOptions.WriteThrough)){
      RequireOwner(file.GetAccessControl(),false);
      file.Write(sealedBytes,0,sealedBytes.Length);
      file.Flush(true);
    }
  }
  void Publish(string path,string digest,bool replace){
    string tmp=path+".pending";
    if(Digest(Read(tmp,path))!=digest)throw new InvalidDataException();
    if(replace)File.Replace(tmp,path,null);
    else File.Move(tmp,path);
    if(Digest(Read(path))!=digest)throw new InvalidDataException();
  }
  void WriteProof(string path,byte[] proof,bool replace){
    Prepare(path,proof);
    Publish(path,Digest(proof),replace);
  }
  static bool Present(string path){
    try{File.GetAttributes(path);return true;}catch(FileNotFoundException){return false;}
  }
  // An enrolled, separately sealed head binds BOTH streams. An absent
  // stream is empty only when this node's head explicitly says so.
  string Anchor {get{return Path.Combine(Path.GetDirectoryName(Path.GetDirectoryName(local)),
    "PinHive.Connect.Continuity",node,"head.dat");}}
  // Keep an independent copy of the exact head outside all three old
  // trees. Never use roaming storage, daemon settings or a grant target.
  string Floor {get{return Path.Combine(Path.GetDirectoryName(Path.GetDirectoryName(local)),
    "PinHive.Connect.History",node,"floor.dat");}}
  void OpenFolders(bool create=false){
    Folder(local,create);Folder(retained,create);Folder(Path.GetDirectoryName(Anchor),create);
  }
  bool Absent(string folder){
    // An inaccessible or redirected ancestor is not proof of absence.
    string parent=Path.GetDirectoryName(folder);
    for(string p=Path.GetDirectoryName(parent);p!=null;p=Path.GetDirectoryName(p))
      if((File.GetAttributes(p)&FileAttributes.ReparsePoint)!=0)throw new InvalidDataException();
    if(!Present(parent))return true;
    if((File.GetAttributes(parent)&FileAttributes.ReparsePoint)!=0)throw new InvalidDataException();
    RequireOwner(Directory.GetAccessControl(parent),true);
    return !Present(folder);
  }
  void CheckFloor(byte[] head,bool restore){
    var folder=Path.GetDirectoryName(Floor);
    if(Absent(folder)){
      if(!restore)throw new InvalidDataException();
      return;
    }
    Folder(folder,false);
    if(Present(Floor+".pending")||(!Present(Floor)?!restore:Digest(Read(Floor))!=Digest(head)))
      throw new InvalidDataException();
  }
  string[] Paths(string name){
    return new[]{Path.Combine(local,name+".dat"),Path.Combine(local,name+".proof"),
      Path.Combine(retained,name+".floor")};
  }
  byte[] Head(byte[] journal,byte[] traffic){
    return Encoding.ASCII.GetBytes("v2|"+node+"|"+Digest(journal)+"|"+Digest(traffic));
  }
  // Validate framing and the node-bound append chain before installing a
  // restore or sealing a new head. The worker separately verifies CID aliases,
  // full accounting schema, current grants, wallet and actual pin state.
  static readonly Regex Intent=new Regex(
    @"\A\{""operation"":""pin-recursive"",""scope"":""reviewed-car-v1"",""id"":""([0-9a-f]{64})"",""nodeHash"":""([0-9a-f]{64})""," +
    @"""version"":""0\.43\.1"",""cid"":""([a-zA-Z0-9]{32,160})"",""bytes"":([1-9][0-9]{0,6}),""blocks"":([1-9][0-9]{0,2})," +
    @"""issued"":([1-9][0-9]{0,15}),""expires"":([1-9][0-9]{0,15}),(?:""carDigest"":""[0-9a-f]{64}"",)?""fingerprint"":(null|""0x[0-9a-f]{64}"")\}\z");
  static readonly Regex Receipt=new Regex(@"\A\{""verifiedAt"":([1-9][0-9]{0,15}),""digest"":""([0-9a-f]{64})""\}\z");
  // Native-only accounting shares the existing protected traffic stream and
  // its two witnesses, anchor and encrypted export. Monitor IPC sees only JSON.
  // Earlier standalone monitor profiles remain byte-identical until first use.
  internal sealed class Allowance {
    internal int TransferMiB=32,StorageKiB=1024,Measured,Held,Reserved,StorageUsed,LastBytes;
    internal string Request="-",Revision;
    internal int Remaining {get{return TransferMiB*1048576-Measured-Held-Reserved;}}
    internal string Record(){
      return String.Join("|",new[]{"PH1",TransferMiB.ToString(CultureInfo.InvariantCulture),
        StorageKiB.ToString(CultureInfo.InvariantCulture),Measured.ToString(CultureInfo.InvariantCulture),
        Held.ToString(CultureInfo.InvariantCulture),Reserved.ToString(CultureInfo.InvariantCulture),
        Request,LastBytes.ToString(CultureInfo.InvariantCulture)});
    }
    internal static Allowance Parse(string line){
      var p=line.Split('|');
      if(p.Length!=8||p[0]!="PH1"||line.Length>160)throw new InvalidDataException();
      var a=new Allowance{TransferMiB=(int)Reading.Number(p[1],1024),StorageKiB=(int)Reading.Number(p[2],1024),
        Measured=(int)Reading.Number(p[3],1073741824),Held=(int)Reading.Number(p[4],1073741824),
        Reserved=(int)Reading.Number(p[5],8388608),Request=p[6],LastBytes=(int)Reading.Number(p[7],8388608)};
      if(a.Record()!=line||(long)a.Measured+a.Held+a.Reserved>a.TransferMiB*1048576L||
         a.LastBytes>a.Measured||a.Reserved>0&&a.LastBytes>0||
         (a.Request=="-"?a.Reserved+a.LastBytes!=0:!Regex.IsMatch(a.Request,@"\A[0-9a-f]{64}\z")||a.Reserved+a.LastBytes==0))
        throw new InvalidDataException();
      return a;
    }
  }
  static byte[] MonitorData(byte[] value,out Allowance account){
    account=new Allowance();
    if(value.Length==0||value[0]!='P')return value;
    int end=Array.IndexOf(value,(byte)10);
    if(end<1||end>160)throw new InvalidDataException();
    account=Allowance.Parse(Encoding.ASCII.GetString(value,0,end));
    var data=new byte[value.Length-end-1];
    Buffer.BlockCopy(value,end+1,data,0,data.Length);
    return data;
  }
  static byte[] Envelope(Allowance a,byte[] data){
    var header=Encoding.ASCII.GetBytes(a.Record()+"\n");
    var result=new byte[header.Length+data.Length];
    header.CopyTo(result,0);data.CopyTo(result,header.Length);
    return result;
  }
  static Allowance Account(byte[][] state){
    Allowance a;
    MonitorData(state[1],out a);
    foreach(var line in Encoding.ASCII.GetString(state[0]).Split('\n')){
      var row=Intent.Match(line);
      if(row.Success)a.StorageUsed+=int.Parse(row.Groups[4].Value,CultureInfo.InvariantCulture);
    }
    if(a.StorageUsed>a.StorageKiB*1024)throw new InvalidDataException();
    a.Revision=Digest(Encoding.ASCII.GetBytes(Digest(state[0])+Digest(state[1])));
    return a;
  }
  internal Allowance Usage(){lock(gate){return Account(Snapshot());}}
  Allowance ChangeAllowance(string revision,Action<Allowance> change){
    lock(gate){
      var state=Snapshot();
      var a=Account(state);
      if(a.Revision!=revision)throw new InvalidDataException();
      change(a);
      Allowance prior;
      byte[] packed=Envelope(a,MonitorData(state[1],out prior));
      if(packed.Length>Maximum||a.StorageUsed>a.StorageKiB*1024)throw new InvalidDataException();
      CommitStream(state,1,"traffic",packed);
      return Account(Snapshot());
    }
  }
  internal void Configure(string revision,int transferMiB,int storageKiB,bool acknowledge){
    ChangeAllowance(revision,a=>{
      if(transferMiB<0||transferMiB>1024||storageKiB<0||storageKiB>1024||
         acknowledge!=(a.Reserved!=0))throw new InvalidDataException();
      a.TransferMiB=transferMiB;a.StorageKiB=storageKiB;
      // An interrupt never earns a refund. Explicit acknowledgment only
      // moves the full reservation into the separate uncertainty total.
      if(acknowledge){a.Held+=a.Reserved;a.Reserved=0;a.Request="-";}
    });
  }
  internal Allowance ReserveTransfer(string revision,string request,int cap,bool viewing){
    return ChangeAllowance(revision,a=>{
      if(a.Reserved!=0||a.Request==request||a.Remaining<=0||cap<1||cap>8388608||
         (!viewing&&a.StorageUsed>=a.StorageKiB*1024))throw new InvalidDataException();
      a.Reserved=Math.Min(cap,a.Remaining);a.Request=request;a.LastBytes=0;
    });
  }
  internal Allowance FinishTransfer(string revision,string request,int bytes){
    return ChangeAllowance(revision,a=>{
      if(a.Request!=request||bytes<1||bytes>a.Reserved)throw new InvalidDataException();
      a.Measured+=bytes;a.LastBytes=bytes;a.Reserved=0;
    });
  }
  void RequireStream(string name,byte[] bytes){
    if(bytes.Length==0)return;
    if(bytes.Length>(name=="journal"?32768:Maximum))throw new InvalidDataException();
    if(name=="traffic"){
      Allowance account;
      bytes=MonitorData(bytes,out account);
      if(bytes.Length==0)return;
    }
    foreach(byte b in bytes)if((b<32||b>126)&&!(name=="journal"&&b==10))throw new InvalidDataException();
    var text=Encoding.ASCII.GetString(bytes);
    if(name=="traffic"){
      if(!text.StartsWith("{\"version\":1,\"node\":\""+node+"\",\"policy\":{",StringComparison.Ordinal)||
         !text.Contains("},\"state\":{")||!text.EndsWith("}}",StringComparison.Ordinal))throw new InvalidDataException();
      return;
    }
    var rows=text.Split('\n');
    if(rows.Length>33||rows[rows.Length-1]!="")throw new InvalidDataException();
    var ids=new HashSet<string>();
    var roots=new HashSet<string>();
    int total=0,offset=0;
    for(int i=0;i<rows.Length-1;i+=2){
      var row=Intent.Match(rows[i]);
      if(!row.Success)throw new InvalidDataException();
      var g=row.Groups;
      long issued=long.Parse(g[6].Value,CultureInfo.InvariantCulture);
      long expires=long.Parse(g[7].Value,CultureInfo.InvariantCulture);
      if(!ids.Add(g[1].Value)||g[2].Value!=node||!roots.Add(g[3].Value)||
         (total+=int.Parse(g[4].Value,CultureInfo.InvariantCulture))>1048576||
         int.Parse(g[5].Value,CultureInfo.InvariantCulture)>256||expires!=issued+30000||expires>9007199254740991L)
        throw new InvalidDataException();
      offset+=rows[i].Length+1;
      if(i+1==rows.Length-1)break;
      string next=rows[i+1];
      var receipt=Receipt.Match(next);
      if(receipt.Success){
        string stamp=receipt.Groups[1].Value;
        long at=long.Parse(stamp,CultureInfo.InvariantCulture);
        if(at<issued||at>=expires||receipt.Groups[2].Value!=Digest(Encoding.ASCII.GetBytes(rows[i]+"\n"+stamp)))
          throw new InvalidDataException();
      }else{
        string head=Digest(Encoding.ASCII.GetBytes(text.Substring(0,offset)));
        if(next!="{\"observed\":\""+g[1].Value+"\",\"cid\":\""+g[3].Value+"\",\"head\":\""+head+"\"}")
          throw new InvalidDataException();
      }
      offset+=next.Length+1;
    }
  }
  void CheckStream(string name,byte[] bytes,bool restore){
    RequireStream(name,bytes);
    string digest=Digest(bytes);
    var paths=Paths(name);
    for(int i=0;i<3;i++){
      if(Present(paths[i]+".pending"))throw new InvalidDataException();
      if(Present(paths[i])){
        if(bytes.Length==0)throw new InvalidDataException();
        if(i==0&&!restore)continue; // LoadStream already read the exact data under the gate.
        var value=Read(paths[i]);
        if((i==0?Digest(value):Encoding.ASCII.GetString(value))!=digest)throw new InvalidDataException();
      }else if(!restore&&bytes.Length!=0)throw new InvalidDataException();
    }
  }
  // When both witnesses and the anchor reached the new head, finish only
  // that exact prepared rename. A torn proof or anchor is a manual hold.
  byte[] LoadStream(string name,string expected){
    var paths=Paths(name);
    string data=paths[0];
    bool exists=Present(data);
    if(Present(data+".pending")){
      var prepared=Read(data+".pending",data);
      if(prepared.Length==0||prepared.Length>Maximum||Digest(prepared)!=expected||
         Present(paths[1]+".pending")||Present(paths[2]+".pending")||
         Encoding.ASCII.GetString(Read(paths[1]))!=expected||
         Encoding.ASCII.GetString(Read(paths[2]))!=expected)throw new InvalidDataException();
      if(name=="journal")RequireAppend(exists?Read(data):new byte[0],prepared);
      RequireStream(name,prepared);
      Publish(data,expected,exists);
      exists=true;
    }
    var prior=exists?Read(data):new byte[0];
    if(Digest(prior)!=expected)throw new InvalidDataException();
    CheckStream(name,prior,false);
    return prior;
  }
  internal byte[][] Snapshot(){
    lock(gate){
      OpenFolders();
      if(!Present(Anchor)||Present(Anchor+".pending"))throw new InvalidDataException();
      var head=Read(Anchor);
      var parts=Encoding.ASCII.GetString(head).Split('|');
      if(parts.Length!=4||parts[1]!=node)throw new InvalidDataException();
      if(parts[0]=="v2")CheckFloor(head,false);
      else if(parts[0]!="v1"||!Absent(Path.GetDirectoryName(Floor)))throw new InvalidDataException();
      var state=new[]{LoadStream("journal",parts[2]),LoadStream("traffic",parts[3])};
      Account(state);
      return state;
    }
  }
  internal bool Ready(){
    try{
      foreach(var bytes in Snapshot())Array.Clear(bytes,0,bytes.Length);
      return true;
    }catch{return false;}
  }
  internal bool Blank(){
    lock(gate){
      try{
        return Absent(local)&&Absent(retained)&&Absent(Path.GetDirectoryName(Anchor))&&
          Absent(Path.GetDirectoryName(Floor));
      }catch{return false;}
    }
  }
  internal void Initialize(){
    lock(gate){
      if(!Blank())throw new InvalidDataException();
      var traffic=Envelope(new Allowance(),new byte[0]);
      var head=Head(new byte[0],traffic);
      Folder(Path.GetDirectoryName(Floor),true);
      WriteProof(Floor,head,false);
      OpenFolders(true);
      var paths=Paths("traffic");
      var proof=Encoding.ASCII.GetBytes(Digest(traffic));
      WriteProof(paths[0],traffic,false);
      WriteProof(paths[1],proof,false);
      WriteProof(paths[2],proof,false);
      WriteProof(Anchor,head,false);
      Snapshot();
    }
  }
  // A restore can fill missing copies only. Never overwrite surviving,
  // contradictory or interrupted evidence. The anchor is installed last.
  internal void Restore(byte[] journal,byte[] traffic){
    lock(gate){
      byte[] head=Head(journal,traffic);
      CheckFloor(head,true);
      OpenFolders(true);
      if(Present(Anchor+".pending"))throw new InvalidDataException();
      bool legacy=false;
      if(Present(Anchor)){
        var prior=Read(Anchor);
        var old=(byte[])head.Clone();old[1]=(byte)'1';
        legacy=Digest(prior)==Digest(old)&&Absent(Path.GetDirectoryName(Floor));
        if(!legacy&&Digest(prior)!=Digest(head))throw new InvalidDataException();
      }
      CheckStream("journal",journal,true);
      CheckStream("traffic",traffic,true);
      Account(new[]{journal,traffic});
      foreach(string name in new[]{"journal","traffic"}){
        byte[] value=name=="journal"?journal:traffic;
        if(value.Length==0)continue;
        var paths=Paths(name);
        for(int i=0;i<3;i++)if(!Present(paths[i]))
          WriteProof(paths[i],i==0?value:Encoding.ASCII.GetBytes(Digest(value)),false);
      }
      if(!legacy){
        Folder(Path.GetDirectoryName(Floor),true);
        if(!Present(Floor))WriteProof(Floor,head,false);
        if(!Present(Anchor))WriteProof(Anchor,head,false);
      }
      Snapshot();
    }
  }
  internal byte[] Exchange(string name,string expected,byte[] value,string reviewedUsage=null,
      System.Threading.CancellationToken cancellation=default(System.Threading.CancellationToken)){
    if(name!="journal"&&name!="traffic")throw new InvalidDataException();
    lock(gate){
      var state=Snapshot();
      int index=name=="journal"?0:1;
      Allowance a=null;
      byte[] prior=index==0?state[index]:MonitorData(state[index],out a);
      // Check the same sealed snapshot under the writer lock, including
      // scans before and after a historical observation.
      if(reviewedUsage!=null&&(index!=0||expected!=Digest(prior)||Account(state).Record()!=reviewedUsage))
        throw new InvalidDataException();
      cancellation.ThrowIfCancellationRequested();
      if(value==null)return prior;
      if(Digest(prior)!=expected||value.Length==0||value.Length>Maximum)throw new InvalidDataException();
      if(index==0){
        RequireAppend(prior,value);
        RequireStream(name,value);
        Account(new[]{value,state[1]});
      }else{
        // The worker cannot inject, replace or clear the native prefix.
        if(value[0]!='{')throw new InvalidDataException();
        if(state[1].Length!=prior.Length)value=Envelope(a,value);
      }
      cancellation.ThrowIfCancellationRequested();
      CommitStream(state,index,name,value);
      return Encoding.ASCII.GetBytes(Digest(index==0?value:MonitorData(value,out a)));
    }
  }
  void CommitStream(byte[][] state,int index,string name,byte[] value){
      RequireStream(name,value);
      var paths=Paths(name);
      var proof=Encoding.ASCII.GetBytes(Digest(value));
      bool exists=state[index].Length>0;
      Prepare(paths[0],value);
      WriteProof(paths[2],proof,exists);
      WriteProof(paths[1],proof,exists);
      state[index]=value;
      var head=Head(state[0],state[1]);
      // Upgrade authenticated v1 on the first approved mutation. Any
      // interruption between heads holds both streams for explicit review.
      bool upgrade=Encoding.ASCII.GetString(Read(Anchor)).StartsWith("v1|",StringComparison.Ordinal);
      Folder(Path.GetDirectoryName(Floor),upgrade);
      WriteProof(Floor,head,!upgrade);
      WriteProof(Anchor,head,true);
      Publish(paths[0],Digest(value),exists);
  }
  internal static bool MatchesObservation(byte[] body,string cid,string head,string fingerprint){
    string[] rows=Encoding.ASCII.GetString(body).Split('\n');
    if(rows.Length<3||rows[rows.Length-1]!="")return false;
    string intent=rows[rows.Length-3],observation=rows[rows.Length-2];
    const string prefix="{\"operation\":\"pin-recursive\",\"scope\":\"reviewed-car-v1\",\"id\":\"";
    string subject=fingerprint=="-"?"null":"\""+fingerprint+"\"";
    if(!intent.StartsWith(prefix,StringComparison.Ordinal)||intent.Length<prefix.Length+65||
       !intent.Contains("\"cid\":\""+cid+"\"")||!intent.EndsWith("\"fingerprint\":"+subject+"}",StringComparison.Ordinal))
      return false;
    string id=intent.Substring(prefix.Length,64);
    return Observation.IsFingerprint(id)&&observation=="{\"observed\":\""+id+"\",\"cid\":\""+cid+"\",\"head\":\""+head+"\"}";
  }
  static void RequireAppend(byte[] prior,byte[] value){
    if(value.Length<=prior.Length||value.Length>32768||value.Length-prior.Length>2049||
      value[value.Length-1]!=10)throw new InvalidDataException();
    for(int i=0;i<prior.Length;i++)if(prior[i]!=value[i])throw new InvalidDataException();
    for(int i=prior.Length;i<value.Length-1;i++)if(value[i]<32||value[i]>126)throw new InvalidDataException();
  }
}

/* START: Optional offline recovery. No credentials, grants, wallets or node keys. */
static class RecoveryArchive {
  // A fresh machine-generated 256-bit secret per export, never a password.
  // .NET Framework has no AesGcm. Authenticate version, node, IV and
  // ciphertext with an independent key before attempting CBC decryption.
  const int Limit=300000;
  static byte[] Derive(byte[] key,string purpose){
    if(key.Length!=32)throw new InvalidDataException();
    using(var mac=new HMACSHA256(key))return mac.ComputeHash(Encoding.ASCII.GetBytes("PinHive recovery v1 "+purpose));
  }
  static byte[] Tag(byte[] key,byte[] packet,int count){
    byte[] secret=Derive(key,"authenticate");
    try{using(var mac=new HMACSHA256(secret))return mac.ComputeHash(packet,0,count);}
    finally{Array.Clear(secret,0,secret.Length);}
  }
  static byte[] Transform(byte[] key,byte[] iv,byte[] bytes,int start,int count,bool encrypt){
    byte[] secret=Derive(key,"encrypt");
    try{
      using(var aes=Aes.Create()){
        aes.Mode=CipherMode.CBC;aes.Padding=PaddingMode.PKCS7;
        using(var transform=encrypt?aes.CreateEncryptor(secret,iv):aes.CreateDecryptor(secret,iv))
          return transform.TransformFinalBlock(bytes,start,count);
      }
    }finally{Array.Clear(secret,0,secret.Length);}
  }
  internal static byte[] Random(int count){
    var bytes=new byte[count];
    using(var generator=RandomNumberGenerator.Create())generator.GetBytes(bytes);
    return bytes;
  }
  static byte[] Header(string node,byte[] key){
    if(!Observation.IsFingerprint(node))throw new InvalidDataException();
    var header=new byte[36];
    Encoding.ASCII.GetBytes("PHR1").CopyTo(header,0);
    Derive(key,"node "+node).CopyTo(header,4);
    return header;
  }
  internal static byte[] Seal(string node,byte[][] state,byte[] key){
    byte[] header=Header(node,key),iv=Random(16);
    byte[] plain=new byte[4+state[0].Length+state[1].Length];
    try{
      BitConverter.GetBytes(state[0].Length).CopyTo(plain,0);
      state[0].CopyTo(plain,4);state[1].CopyTo(plain,4+state[0].Length);
      byte[] cipher=Transform(key,iv,plain,0,plain.Length,true);
      byte[] packet=new byte[header.Length+16+cipher.Length+32];
      header.CopyTo(packet,0);iv.CopyTo(packet,header.Length);cipher.CopyTo(packet,header.Length+16);
      Tag(key,packet,packet.Length-32).CopyTo(packet,packet.Length-32);
      return packet;
    }finally{Array.Clear(plain,0,plain.Length);}
  }
  internal static void Open(PrivateStorage store,string node,byte[] packet,byte[] key){
    byte[] header=Header(node,key),iv=new byte[16];
    int start=header.Length+16,size=packet.Length-32-start;
    if(size<16||size%16!=0||packet.Length>Limit)throw new InvalidDataException();
    byte[] tag=Tag(key,packet,packet.Length-32);
    int diff=0;
    for(int i=0;i<tag.Length;i++)diff|=tag[i]^packet[packet.Length-32+i];
    for(int i=0;i<header.Length;i++)diff|=header[i]^packet[i];
    if(diff!=0)throw new InvalidDataException();
    Array.Copy(packet,header.Length,iv,0,16);
    byte[] plain=Transform(key,iv,packet,start,size,false);
    try{
      int length=BitConverter.ToInt32(plain,0);
      if(length<0||length>32768||length>plain.Length-4||plain.Length-4-length>262144)throw new InvalidDataException();
      byte[] journal=new byte[length],traffic=new byte[plain.Length-4-length];
      try{
        Array.Copy(plain,4,journal,0,length);Array.Copy(plain,4+length,traffic,0,traffic.Length);
        store.Restore(journal,traffic);
      }finally{Array.Clear(journal,0,journal.Length);Array.Clear(traffic,0,traffic.Length);}
    }finally{Array.Clear(plain,0,plain.Length);}
  }
  internal static void FileTransfer(string path,PrivateStorage store,string node,byte[] key,bool save){
    if(!path.EndsWith(".phrecovery",StringComparison.OrdinalIgnoreCase)||!Path.IsPathRooted(path)||
       path.StartsWith(@"\\")||path.IndexOf(':',2)>=0||Path.GetFullPath(path)!=path)
      throw new InvalidDataException();
    var drive=new DriveInfo(Path.GetPathRoot(path));
    if(drive.DriveType!=DriveType.Fixed&&drive.DriveType!=DriveType.Removable)throw new InvalidDataException();
    for(string p=save?Path.GetDirectoryName(path):path;p!=null;p=Path.GetDirectoryName(p))
      if((File.GetAttributes(p)&FileAttributes.ReparsePoint)!=0)throw new InvalidDataException();
    if(save){
      var state=store.Snapshot();
      byte[] packet;
      try{packet=Seal(node,state,key);}
      finally{foreach(var buffer in state)Array.Clear(buffer,0,buffer.Length);}
      using(var output=new FileStream(path,FileMode.CreateNew,FileAccess.ReadWrite,FileShare.None)){
        output.Write(packet,0,packet.Length);output.Flush(true);
        output.Position=0;
        using(var sha=SHA256.Create()){
          if(output.Length!=packet.Length||BitConverter.ToString(sha.ComputeHash(output))!=
             BitConverter.ToString(sha.ComputeHash(packet)))throw new InvalidDataException();
        }
      }
    }else{
      using(var input=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read)){
        if(input.Length<1||input.Length>Limit)throw new InvalidDataException();
        using(var reader=new BinaryReader(input)){
          byte[] packet=reader.ReadBytes((int)input.Length);
          if(packet.Length!=input.Length)throw new InvalidDataException();
          Open(store,node,packet,key);
        }
      }
    }
  }
}
/* END: Optional offline recovery */
