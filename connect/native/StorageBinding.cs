using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Win32.SafeHandles;

// One private session, stock Kubo v18 layout. RepoPath alone can describe
// IPFS_PATH even when the actual daemon was started with --repo-dir.
sealed class StorageBinding : IDisposable {
  const string Spec="cb1f1e3c29472474de76bb5210dcd3f2500e91c8d88e3a709d519a754ee2eb6e";
  const string Hint=@"\A\{""RepoSize"":[0-9]{1,20},""StorageMax"":[0-9]{1,20},""NumObjects"":[0-9]{1,20},""RepoPath"":""([a-zA-Z]:(?:\\\\[^""\\/:*?<>|\x00-\x1f]+)+)"",""Version"":""fs-repo@18""\}\n?\z";
  [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)]
  struct Holder {
    public int pid;
    public uint low,high;
    [MarshalAs(UnmanagedType.ByValTStr,SizeConst=256)]public string application;
    [MarshalAs(UnmanagedType.ByValTStr,SizeConst=64)]public string service;
    public uint type,status,session;
    public int restartable;
  }
  [DllImport("rstrtmgr.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
  static extern int RmStartSession(out uint session,uint flags,StringBuilder key);
  [DllImport("rstrtmgr.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
  static extern int RmRegisterResources(uint session,uint count,string[] files,uint apps,IntPtr processes,uint services,IntPtr names);
  [DllImport("rstrtmgr.dll")]
  static extern int RmGetList(uint session,out uint needed,ref uint count,[Out]Holder[] data,ref uint reasons);
  [DllImport("rstrtmgr.dll")]
  static extern int RmEndSession(uint session);
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
  static extern SafeFileHandle CreateFileW(string path,uint access,uint share,IntPtr security,uint open,uint flags,IntPtr template);
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
  static extern uint GetFinalPathNameByHandleW(SafeFileHandle file,StringBuilder path,uint size,uint flags);
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
  static extern bool GetVolumeNameForVolumeMountPointW(string root,StringBuilder name,uint length);
  [DllImport("kernel32.dll")]
  static extern bool DeviceIoControl(SafeFileHandle device,uint code,IntPtr input,uint size,
    [Out]byte[] output,uint capacity,out uint used,IntPtr overlapped);
  [DllImport("kernel32.dll")]
  static extern bool GetFileInformationByHandle(SafeFileHandle file,[Out]uint[] info);

  readonly Dictionary<string,string> volumes=new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
  readonly Dictionary<SafeFileHandle,string> paths=new Dictionary<SafeFileHandle,string>();
  FileStream spec;
  static void Require(bool ok){if(!ok)throw new InvalidDataException();}
  void CheckLock(string path){
    using(var file=CreateFileW(path,128,7,IntPtr.Zero,3,0x00200000,IntPtr.Zero))
      Verify(file,volumes[path.Substring(0,3)]+path.Substring(3),false);
  }
  void RequireHolder(string path,int pid,long started){
    CheckLock(path);
    uint session;
    Require(RmStartSession(out session,0,new StringBuilder(33))==0);
    try{
      Require(RmRegisterResources(session,1,new[]{path},0,IntPtr.Zero,0,IntPtr.Zero)==0);
      uint count=1,needed,reasons=0;
      var data=new Holder[1];
      Require(RmGetList(session,out needed,ref count,data,ref reasons)==0&&count==1&&reasons==0&&
        data[0].pid==pid&&(((long)data[0].high<<32)|data[0].low)==started);
    }finally{RmEndSession(session);}
    CheckLock(path);
  }
  static string Volume(string root){
    var value=new StringBuilder(64);
    Require(new DriveInfo(root).DriveType==DriveType.Fixed&&
      GetVolumeNameForVolumeMountPointW(root,value,64));
    string name=value.ToString();
    Require(Regex.IsMatch(name,@"\A\\\\\?\\Volume\{[a-fA-F0-9-]{36}\}\\\z"));
    // IOCTL_STORAGE_GET_HOTPLUG_INFO. No data access to the raw volume.
    using(var device=CreateFileW(name.TrimEnd('\\'),0,7,IntPtr.Zero,3,0,IntPtr.Zero)){
      uint used;
      var info=new byte[8];
      Require(!device.IsInvalid&&DeviceIoControl(device,0x2d0c14,IntPtr.Zero,0,info,8,out used,IntPtr.Zero)&&
        used==8&&BitConverter.ToUInt32(info,0)==8&&info[4]==0&&info[5]==0&&info[6]==0);
    }
    return name;
  }
  static void Verify(SafeFileHandle handle,string expected,bool folder){
    var info=new uint[13];
    var name=new StringBuilder(512);
    Require(!handle.IsInvalid&&GetFileInformationByHandle(handle,info)&&
      (info[0]&0x410)==(folder?16:0)&&(folder||info[10]==1)&&
      GetFinalPathNameByHandleW(handle,name,512,1)==expected.Length&&
      String.Equals(name.ToString(),expected,StringComparison.OrdinalIgnoreCase));
  }
  void Hold(string path){
    Require(Regex.IsMatch(path,@"\A[A-Za-z]:\\")&&path.Length>3&&path.Length<240&&Path.GetFullPath(path)==path);
    var root=path.Substring(0,3);
    if(!volumes.ContainsKey(root))volumes.Add(root,Volume(root));
    string current=root;
    foreach(string segment in path.Substring(3).Split('\\')){
      Require(segment.Length>0&&!segment.EndsWith(".")&&!segment.EndsWith(" ")&&
        !Regex.IsMatch(segment,@"\A(?:CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9])(?:\.|\z)",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant));
      current=Path.Combine(current,segment);
      var file=CreateFileW(current,128,3,IntPtr.Zero,3,0x02200000,IntPtr.Zero);
      string expected=volumes[root]+current.Substring(3);
      paths.Add(file,expected);
      Verify(file,expected,true);
    }
  }
  readonly string blocks;
  // The stock layout has at most 32^2 flatfs shard directories. Reject a
  // redirected shard without reading block names, files or private config.
  void CheckShards(){
    int count=0;
    foreach(string dir in Directory.EnumerateDirectories(blocks)){
      Require(++count<=1025&&Regex.IsMatch(Path.GetFileName(dir),@"\A(?:[A-Z2-7]{2}|\.temp)\z")&&
        (File.GetAttributes(dir)&FileAttributes.ReparsePoint)==0);
    }
  }
  internal StorageBinding(byte[] reply,int pid,long started){
    try{
      var match=Regex.Match(new UTF8Encoding(false,true).GetString(reply),Hint);
      Require(match.Success);
      string repo=match.Groups[1].Value.Replace(@"\\",@"\");
      Hold(repo);
      RequireHolder(Path.Combine(repo,"repo.lock"),pid,started);
      blocks=Path.Combine(repo,"blocks");
      Hold(blocks);
      Hold(Path.Combine(repo,"datastore"));
      RequireHolder(Path.Combine(repo,"datastore","LOCK"),pid,started);
      string layout=Path.Combine(repo,"datastore_spec");
      var file=CreateFileW(layout,0x80000000,1,IntPtr.Zero,3,0x00200000,IntPtr.Zero);
      try{
        Verify(file,volumes[repo.Substring(0,3)]+layout.Substring(3),false);
        spec=new FileStream(file,FileAccess.Read);
      }catch{file.Dispose();throw;}
      Require(spec.Length>0&&spec.Length<=512);
      var bytes=new BinaryReader(spec).ReadBytes((int)spec.Length);
      Require(bytes.Length==spec.Length&&PrivateStorage.Digest(bytes)==Spec);
      CheckShards();
      Hold(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData));
    }catch{Dispose();throw;}
  }
  internal bool Capacity(long bytes,bool dispatch){
    try{
      Require(spec!=null&&bytes>0&&bytes<=8388608);
      foreach(var pair in paths)Verify(pair.Key,pair.Value,true);
      foreach(var pair in volumes)
        Require(Volume(pair.Key)==pair.Value&&new DriveInfo(pair.Key).AvailableFreeSpace>=1073741824L+3*bytes);
      if(dispatch)CheckShards();
      return true;
    }catch{return false;}
  }
  public void Dispose(){
    spec?.Dispose();spec=null;
    foreach(var file in paths.Keys)file.Dispose();
    paths.Clear();
  }
}
