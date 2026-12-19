using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;

// Host-side check. Hold both process and image until
// the last request settles. The caller must independently bind node ID.
public sealed class ConnectedOwner : IDisposable {
  [DllImport("iphlpapi.dll", ExactSpelling=true)]
  static extern uint GetExtendedTcpTable(IntPtr table, ref int bytes, bool sort,
                                         int family, int kind, uint reserved);
  readonly Process process;
  readonly FileStream image;
  readonly int port;
  internal int RpcPort {get{return port;}}
  public readonly long EpochMilliseconds;
  internal int ProcessId {get{return process.Id;}}
  internal long Started {get{return process.StartTime.ToFileTimeUtc();}}

  public ConnectedOwner(int pid, int serverPort, string expectedPath, string expectedDigest)
    : this(pid, serverPort, expectedPath, expectedDigest, false) {}

  // Only the installed, reviewed Desktop image may own the production
  // endpoint. The disposable test constructor continues to reject 5001.
  internal static ConnectedOwner ForDesktop(int pid, int rpc) {
#if REVIEWED_DESKTOP
    string path = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
      BuildIdentity.DesktopImage);
    return new ConnectedOwner(pid, rpc, path, BuildIdentity.DesktopDigest, true);
#else
    throw new InvalidDataException();
#endif
  }

  ConnectedOwner(int pid, int serverPort, string expectedPath, string expectedDigest, bool desktop) {
    if (pid <= 0 || !(desktop ? serverPort > 1024 && serverPort <= 65535 : ValidPort(serverPort)) || !Path.IsPathRooted(expectedPath))
      throw new InvalidDataException();
    port = serverPort;
    process = Process.GetProcessById(pid);
    try {
      if (process.Handle == IntPtr.Zero || process.HasExited ||
          !String.Equals(process.MainModule.FileName, expectedPath, StringComparison.Ordinal))
        throw new InvalidDataException();
      for (var path = expectedPath; path != null; path = Path.GetDirectoryName(path))
        if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
          throw new InvalidDataException();
      image = new FileStream(expectedPath, FileMode.Open, FileAccess.Read, FileShare.Read,
                             65536, FileOptions.SequentialScan);
      using (var sha = SHA256.Create())
        if (!String.Equals(BitConverter.ToString(sha.ComputeHash(image)).Replace("-", ""),
                           expectedDigest, StringComparison.OrdinalIgnoreCase))
          throw new InvalidDataException();
      EpochMilliseconds = new DateTimeOffset(process.StartTime.ToUniversalTime()).ToUnixTimeMilliseconds();
      if (process.HasExited || EpochMilliseconds <= 0) throw new InvalidDataException();
    } catch { Dispose(); throw; }
  }

  static bool ValidPort(int p) { return p > 1024 && p <= 65535 && p != 5001; }
  static int Port(IntPtr table, int i) {
    return Marshal.ReadByte(table, i) * 256 + Marshal.ReadByte(table, i + 1);
  }

  public bool Matches(int client) {
    if (!ValidPort(client) || client == port || process.HasExited) return false;
    // AF_INET, TCP_TABLE_OWNER_PID_CONNECTIONS. Never fall back to a listener.
    int size = 0;
    if (GetExtendedTcpTable(IntPtr.Zero, ref size, false, 2, 4, 0) != 122 ||
        size < 4 || size > 1048576) return false;
    int capacity = size;
    var table = Marshal.AllocHGlobal(size);
    try {
      if (GetExtendedTcpTable(table, ref size, false, 2, 4, 0) != 0 ||
          size < 4 || size > capacity) return false;
      int count = Marshal.ReadInt32(table), matches = 0;
      if (count < 1 || count > (size - 4) / 24) return false;
      for (int row = 0; row < count; row++) {
        int offset = 4 + row * 24;
        if (Marshal.ReadInt32(table, offset) != 5 ||
            Marshal.ReadInt32(table, offset + 4) != 0x0100007f ||
            Port(table, offset + 8) != port ||
            Marshal.ReadInt32(table, offset + 12) != 0x0100007f ||
            Port(table, offset + 16) != client) continue;
        if (++matches != 1 || Marshal.ReadInt32(table, offset + 20) != process.Id) return false;
      }
      return matches == 1 && !process.HasExited;
    } finally { Marshal.FreeHGlobal(table); }
  }

  public void Dispose() {
    if (image != null) image.Dispose();
    process.Dispose();
  }
}
