using System;
using System.IO;
using System.Text;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Collections.Generic;

/* START: Local advisory history. No pairing, wallet, pin or authorization state. */
internal sealed class PendingActivitySave : IOException {}

internal sealed class ActivityHistory {
  internal const int Maximum=30;
  const int Limit=8192;
  readonly string directory;
  readonly byte[] purpose;
  readonly SecurityIdentifier user;
  readonly List<long[]> samples=new List<long[]>();
  byte[] previous;
  internal int WarningMB {get;private set;}
  internal int Count {get{return samples.Count;}}
  long Sum(int index){
    long sum=0;foreach(var row in samples)sum=checked(sum+row[index]);return sum;
  }
  internal long Incoming {get{return Sum(2);}}
  internal long Outgoing {get{return Sum(3);}}
  internal long Total {get{return checked(Incoming+Outgoing);}}
  internal long Seconds {get{return Sum(1)/1000;}}
  internal bool Warning {get{return WarningMB>0&&Total>=WarningMB*1000000L;}}
  internal DateTime Latest {get{return new DateTime(samples[Count-1][0],DateTimeKind.Utc);}}

  // No file is created by opening settings. Bind protected records to the
  // selected node and current Windows user without storing a public ID.
  internal ActivityHistory(string parent,string node){
    if(!Observation.IsFingerprint(node)||!Path.IsPathRooted(parent))throw new InvalidDataException();
    using(var identity=WindowsIdentity.GetCurrent())user=identity.User;
    using(var sha=SHA256.Create())
      purpose=sha.ComputeHash(Encoding.UTF8.GetBytes("PinHive-activity-v1|"+node.ToLowerInvariant()));
    directory=Path.Combine(parent,"PinHive-activity-"+BitConverter.ToString(purpose,0,16).Replace("-",""));
    CheckParents(parent);
    if(!Exists(directory))return;
    RequirePrivate(new DirectoryInfo(directory));
    previous=Snapshot();
    if(previous==null)throw new InvalidDataException();
    var bytes=ProtectedData.Unprotect(previous,purpose,DataProtectionScope.CurrentUser);
    using(var input=new BinaryReader(new MemoryStream(bytes,false))){
      if(input.ReadInt32()!=1)throw new InvalidDataException();
      WarningMB=input.ReadInt32();
      int count=input.ReadInt32();
      if(WarningMB<0||WarningMB>1000000||count<0||count>Maximum||bytes.Length!=12+32*count)
        throw new InvalidDataException();
      for(int i=0;i<count;i++)Append(input.ReadInt64(),input.ReadInt64(),input.ReadInt64(),input.ReadInt64());
    }
  }

  static bool Exists(string path){
    try{File.GetAttributes(path);return true;}
    catch(FileNotFoundException){return false;}
  }
  static void CheckParents(string path){
    for(var current=new DirectoryInfo(path);current!=null;current=current.Parent)
      if((current.Attributes&FileAttributes.ReparsePoint)!=0)throw new InvalidDataException();
  }
  void RequirePrivate(FileSystemInfo item){
    if((item.Attributes&FileAttributes.ReparsePoint)!=0)throw new InvalidDataException();
    var folder=item as DirectoryInfo;
    FileSystemSecurity security=folder!=null?(FileSystemSecurity)folder.GetAccessControl():((FileInfo)item).GetAccessControl();
    var rules=security.GetAccessRules(true,true,typeof(SecurityIdentifier));
    if(!user.Equals(security.GetOwner(typeof(SecurityIdentifier)))||rules.Count!=1)throw new InvalidDataException();
    var rule=(FileSystemAccessRule)rules[0];
    if(!user.Equals(rule.IdentityReference)||rule.AccessControlType!=AccessControlType.Allow||
        rule.FileSystemRights!=FileSystemRights.FullControl||(folder!=null&&(!security.AreAccessRulesProtected||
        rule.InheritanceFlags!=(InheritanceFlags.ObjectInherit|InheritanceFlags.ContainerInherit)||
        rule.PropagationFlags!=PropagationFlags.None)))throw new InvalidDataException();
  }
  string FileName {get{return Path.Combine(directory,"samples.bin");}}
  byte[] Snapshot(){
    RequirePrivate(new DirectoryInfo(directory));
    if(Exists(Path.Combine(directory,"pending")))throw new PendingActivitySave();
    if(!Exists(FileName))return null;
    RequirePrivate(new FileInfo(FileName));
    using(var file=new FileStream(FileName,FileMode.Open,FileAccess.Read,FileShare.Read)){
      if(file.Length<1||file.Length>Limit)throw new InvalidDataException();
      var bytes=new byte[(int)file.Length];
      int n=0;
      while(n<bytes.Length){
        int read=file.Read(bytes,n,bytes.Length-n);
        if(read==0)throw new EndOfStreamException();
        n+=read;
      }
      return bytes;
    }
  }
  static bool Same(byte[] a,byte[] b){
    if(a==null||b==null)return a==b;
    if(a.Length!=b.Length)return false;
    for(int i=0;i<a.Length;i++)if(a[i]!=b[i])return false;
    return true;
  }
  void Append(long at,long elapsed,long incoming,long outgoing){
    if(at<=0||at>DateTime.UtcNow.Ticks||elapsed<59950||elapsed>63000||incoming<0||outgoing<0||
       checked(incoming+outgoing)>9007199254740991L||
       (Count>0&&at<=Latest.Ticks))throw new InvalidDataException();
    if(Count==Maximum)samples.RemoveAt(0);
    samples.Add(new[]{at,elapsed,incoming,outgoing});
  }
  // One exclusive owner. Refuse stale handles and incomplete commits.
  // Callers discard the session reference on any failed save.
  internal void Save(int warningMB,Reading sample){
    if(warningMB<0||warningMB>1000000)throw new InvalidDataException();
    if(sample!=null)Append(sample.Checked.Ticks,sample.Elapsed,sample.Incoming,sample.Outgoing);
    byte[] encrypted;
    using(var data=new MemoryStream()){
      using(var output=new BinaryWriter(data,Encoding.UTF8,true)){
        output.Write(1);output.Write(warningMB);output.Write(Count);
        foreach(var row in samples)foreach(long number in row)output.Write(number);
      }
      encrypted=ProtectedData.Protect(data.ToArray(),purpose,DataProtectionScope.CurrentUser);
    }
    if(encrypted.Length>Limit)throw new InvalidDataException();
    CheckParents(Path.GetDirectoryName(directory));
    if(previous==null){
      var acl=new DirectorySecurity();
      acl.SetOwner(user);
      acl.SetAccessRuleProtection(true,false);
      acl.AddAccessRule(new FileSystemAccessRule(user,FileSystemRights.FullControl,
        InheritanceFlags.ContainerInherit|InheritanceFlags.ObjectInherit,PropagationFlags.None,AccessControlType.Allow));
      Directory.CreateDirectory(directory,acl);
    }
    RequirePrivate(new DirectoryInfo(directory));
    using(var gate=new FileStream(Path.Combine(directory,"writing"),FileMode.CreateNew,FileAccess.Write,
      FileShare.None,4096,FileOptions.DeleteOnClose)){
      if(!Same(previous,Snapshot()))throw new InvalidDataException();
      var pending=Path.Combine(directory,"pending");
      using(var output=new FileStream(pending,FileMode.CreateNew,FileAccess.Write,FileShare.None,4096,FileOptions.WriteThrough)){
        output.Write(encrypted,0,encrypted.Length);output.Flush(true);
      }
      RequirePrivate(new FileInfo(pending));
      if(previous==null)File.Move(pending,FileName);
      else File.Replace(pending,FileName,null);
      if(!Same(encrypted,Snapshot()))throw new InvalidDataException();
      previous=encrypted;
      WarningMB=warningMB;
    }
  }
}
/* END: Local advisory history */
