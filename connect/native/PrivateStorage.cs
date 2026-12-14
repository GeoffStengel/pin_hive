using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using Microsoft.Win32.SafeHandles;

// No profile path, filenames, ACL or drive selection comes from the page.
// retains the second floor. Recover a prepared payload only after BOTH
// sealed witnesses committed its exact digest. Any ambiguity blocks use.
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
    if(!Observation.IsFingerprint(fingerprint))throw new InvalidDataException();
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
  void Folder(string path){
    if(!Path.IsPathRooted(path)||path.StartsWith(@"\\")||new DriveInfo(Path.GetPathRoot(path)).DriveType!=DriveType.Fixed)
      throw new InvalidDataException();
    for(string p=Path.GetDirectoryName(Path.GetDirectoryName(path));p!=null;p=Path.GetDirectoryName(p))
      if((File.GetAttributes(p)&FileAttributes.ReparsePoint)!=0)throw new InvalidDataException();
    foreach(var folder in new[]{Path.GetDirectoryName(path),path}){
      if(!Directory.Exists(folder)){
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
  internal byte[] Exchange(string name,string expected,byte[] value){
    if(name!="journal"&&name!="traffic")throw new InvalidDataException();
    lock(gate){
      Folder(local);Folder(retained);
      var data=Path.Combine(local,name+".dat");
      var witness=Path.Combine(local,name+".proof");
      var floor=Path.Combine(retained,name+".floor");
      var exists=Present(data);
      // A terminated writer may have installed the two new witnesses but
      // not completed the last rename. No RPC or dispatch occurs here.
      if(Present(data+".pending")&&!Present(witness+".pending")&&!Present(floor+".pending")&&
         Present(witness)&&Present(floor)){
        var prepared=Read(data+".pending",data);
        string next=Digest(prepared);
        if(prepared.Length==0||prepared.Length>Maximum||
           Encoding.ASCII.GetString(Read(witness))!=next||Encoding.ASCII.GetString(Read(floor))!=next)
          throw new InvalidDataException();
        if(name=="journal")RequireAppend(exists?Read(data):new byte[0],prepared);
        Publish(data,next,exists);
        exists=true;
      }
      foreach(var path in new[]{data,witness,floor})
        if(Present(path)!=exists||Present(path+".pending"))throw new InvalidDataException();
      byte[] prior=exists?Read(data):new byte[0];
      string head=Digest(prior);
      if(exists&&(Encoding.ASCII.GetString(Read(witness))!=head||Encoding.ASCII.GetString(Read(floor))!=head))
        throw new InvalidDataException();
      if(value==null)return prior;
      if(head!=expected||value.Length==0||value.Length>Maximum)throw new InvalidDataException();
      if(name=="journal")RequireAppend(prior,value);
      var proof=Encoding.ASCII.GetBytes(Digest(value));
      Prepare(data,value);
      WriteProof(floor,proof,exists);
      WriteProof(witness,proof,exists);
      Publish(data,Digest(value),exists);
      return proof;
    }
  }
  static void RequireAppend(byte[] prior,byte[] value){
    if(value.Length<=prior.Length||value.Length>32768||value.Length-prior.Length>2049||
      value[value.Length-1]!=10)throw new InvalidDataException();
    for(int i=0;i<prior.Length;i++)if(prior[i]!=value[i])throw new InvalidDataException();
    for(int i=prior.Length;i<value.Length-1;i++)if(value[i]<32||value[i]>126)throw new InvalidDataException();
  }
}
