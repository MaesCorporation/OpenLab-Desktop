# Starts one program inside a Windows AppContainer, held by a job object. Written and read by OpenLab only.
# Usage: powershell -File windows-box.ps1 <job.json>
# The program gets the output of this script as its own; what happened to it is written in job.status.
param([Parameter(Mandatory = $true)][string]$JobFile)
$ErrorActionPreference = 'Stop'
$job = Get-Content -LiteralPath $JobFile -Raw -Encoding UTF8 | ConvertFrom-Json
function Write-Status($o) { [IO.File]::WriteAllText($job.status, ($o | ConvertTo-Json -Compress), (New-Object Text.UTF8Encoding $false)) }
try {
  Add-Type -TypeDefinition @'
using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.IO.Pipes;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Threading;

public static class Box {
  [DllImport("userenv.dll", CharSet = CharSet.Unicode)] static extern int CreateAppContainerProfile(string name, string display, string description, IntPtr caps, int count, out IntPtr sid);
  [DllImport("userenv.dll", CharSet = CharSet.Unicode)] static extern int DeriveAppContainerSidFromAppContainerName(string name, out IntPtr sid);
  [DllImport("userenv.dll", CharSet = CharSet.Unicode)] static extern int DeleteAppContainerProfile(string name);
  [DllImport("kernelbase.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool DeriveCapabilitySidsFromName(string name, out IntPtr groups, out int groupCount, out IntPtr sids, out int sidCount);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CreateProcessW(string app, StringBuilder cmd, IntPtr pa, IntPtr ta, bool inherit, uint flags, IntPtr env, string cwd, ref STARTUPINFOEX si, out PROCESS_INFORMATION pi);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, int flags, ref IntPtr size);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool UpdateProcThreadAttribute(IntPtr list, uint flags, IntPtr attribute, IntPtr value, IntPtr size, IntPtr prev, IntPtr ret);
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr CreateJobObjectW(IntPtr sa, string name);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool SetInformationJobObject(IntPtr job, int cls, IntPtr info, int len);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool QueryInformationJobObject(IntPtr job, int cls, IntPtr info, int len, IntPtr ret);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool TerminateJobObject(IntPtr job, uint code);
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr CreateIoCompletionPort(IntPtr file, IntPtr port, IntPtr key, uint threads);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetQueuedCompletionStatus(IntPtr port, out uint msg, out IntPtr key, out IntPtr overlapped, uint ms);
  [DllImport("kernel32.dll")] static extern uint ResumeThread(IntPtr t);
  [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
  [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr h, out uint code);
  [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr h, uint code);
  [DllImport("kernel32.dll")] static extern IntPtr GetStdHandle(int n);
  [DllImport("kernel32.dll")] static extern bool SetHandleInformation(IntPtr h, uint mask, uint flags);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateFileW(string name, uint access, uint share, ref SECURITY_ATTRIBUTES sa, uint mode, uint flags, IntPtr template);

  [StructLayout(LayoutKind.Sequential)] struct SECURITY_ATTRIBUTES { public int len; public IntPtr sd; public bool inherit; }
  [StructLayout(LayoutKind.Sequential)] struct SECURITY_CAPABILITIES { public IntPtr sid; public IntPtr caps; public int count; public int reserved; }
  [StructLayout(LayoutKind.Sequential)] struct SID_AND_ATTRIBUTES { public IntPtr sid; public uint attributes; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct STARTUPINFO { public int cb; public string r1, desktop, title; public int x, y, xs, ys, xc, yc, fill, flags; public short show, r2; public IntPtr r3, stdin, stdout, stderr; }
  [StructLayout(LayoutKind.Sequential)] struct STARTUPINFOEX { public STARTUPINFO si; public IntPtr attributes; }
  [StructLayout(LayoutKind.Sequential)] struct PROCESS_INFORMATION { public IntPtr process, thread; public int pid, tid; }
  [StructLayout(LayoutKind.Sequential)] struct BASIC { public long pu, ju; public uint flags; public UIntPtr min, max; public uint active; public UIntPtr affinity; public uint prio, sched; }
  [StructLayout(LayoutKind.Sequential)] struct IO { public ulong a, b, c, d, e, f; }
  [StructLayout(LayoutKind.Sequential)] struct EXTENDED { public BASIC basic; public IO io; public UIntPtr procMem, jobMem, peakProc, peakJob; }
  [StructLayout(LayoutKind.Sequential)] struct PORT { public IntPtr key, port; }

  static Exception Fail(string what) { return new Exception(what + " (" + Marshal.GetLastWin32Error() + ")"); }

  static SecurityIdentifier Sid(string name) {
    IntPtr p;
    int hr = CreateAppContainerProfile(name, name, "OpenLab", IntPtr.Zero, 0, out p);
    if (hr != 0 && DeriveAppContainerSidFromAppContainerName(name, out p) != 0) throw new Exception("AppContainer " + hr.ToString("x"));
    return new SecurityIdentifier(p);
  }
  public static void Remove(string name, string[] folders) {
    var sid = Sid(name);
    foreach (var f in folders)
      try {
        var acl = Directory.GetAccessControl(f, AccessControlSections.Access);
        acl.PurgeAccessRules(sid);
        Directory.SetAccessControl(f, acl);
      } catch { }
    DeleteAppContainerProfile(name);
  }

  static IntPtr Capability(string name) {
    IntPtr g, s; int gc, sc;
    if (!DeriveCapabilitySidsFromName(name, out g, out gc, out s, out sc) || sc < 1) throw Fail("capability");
    return Marshal.ReadIntPtr(s);
  }
  static void Grant(string path, SecurityIdentifier sid, FileSystemRights rights) {
    bool dir = Directory.Exists(path);
    var inherit = dir ? InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit : InheritanceFlags.None;
    FileSystemSecurity acl = dir ? (FileSystemSecurity)Directory.GetAccessControl(path, AccessControlSections.Access) : File.GetAccessControl(path, AccessControlSections.Access);
    foreach (FileSystemAccessRule r in acl.GetAccessRules(true, true, typeof(SecurityIdentifier)))
      if ((r.IdentityReference.Equals(sid) || (r.IdentityReference.Value == "S-1-15-2-1" && rights == FileSystemRights.ReadAndExecute)) && r.AccessControlType == AccessControlType.Allow && (r.FileSystemRights & rights) == rights) return;
    acl.AddAccessRule(new FileSystemAccessRule(sid, rights, inherit, PropagationFlags.None, AccessControlType.Allow));
    if (dir) Directory.SetAccessControl(path, (DirectorySecurity)acl); else File.SetAccessControl(path, (FileSecurity)acl);
  }

  /** The only way out of the box: a pipe it can open, that leads to the proxy of OpenLab and nowhere else. */
  static void Bridge(string name, int port, SecurityIdentifier sid) {
    var acl = new PipeSecurity();
    acl.AddAccessRule(new PipeAccessRule(sid, PipeAccessRights.ReadWrite, AccessControlType.Allow));
    acl.AddAccessRule(new PipeAccessRule(WindowsIdentity.GetCurrent().User, PipeAccessRights.FullControl, AccessControlType.Allow));
    var t = new Thread(() => {
      while (true) {
        var pipe = new NamedPipeServerStream(name, PipeDirection.InOut, 64, PipeTransmissionMode.Byte, PipeOptions.Asynchronous, 65536, 65536, acl);
        pipe.WaitForConnection();
        var up = new Thread(() => {
          try {
            using (pipe) using (var tcp = new TcpClient("127.0.0.1", port)) {
              var net = tcp.GetStream();
              var back = new Thread(() => { try { net.CopyTo(pipe); } catch { } finally { try { pipe.Disconnect(); } catch { } } });
              back.IsBackground = true; back.Start();
              try { pipe.CopyTo(net); } catch { }
              try { tcp.Client.Shutdown(SocketShutdown.Send); } catch { }
              back.Join();
            }
          } catch { }
        });
        up.IsBackground = true; up.Start();
      }
    });
    t.IsBackground = true; t.Start();
  }

  public static Hashtable Run(string begun, string name, string app, string commandLine, string cwd, string[] env, string[] writable, string[] readable, string[] runtimes, long memory, int processes, int cpu, string pipe, int port, bool input) {
    var result = new Hashtable();
    var sid = Sid(name);
    foreach (var p in writable) Grant(p, sid, FileSystemRights.Modify | FileSystemRights.DeleteSubdirectoriesAndFiles);
    foreach (var p in readable) Grant(p, sid, FileSystemRights.ReadAndExecute);
    // The programs (Python, Node…) are opened once to the boxes of OpenLab, to read and start them.
    var cap = Capability("openlabBoxRuntime");
    // Installed for the whole computer, and closed to the boxes: OpenLab makes its own copy (platform.mjs).
    foreach (var p in runtimes) try { Grant(p, new SecurityIdentifier(cap), FileSystemRights.ReadAndExecute); } catch (UnauthorizedAccessException) { throw new Exception("unreadable:" + p); }
    if (port > 0) Bridge(pipe, port, sid);

    var job = CreateJobObjectW(IntPtr.Zero, null);
    var ext = new EXTENDED();
    ext.basic.flags = 0x2000 | 0x400 | 0x200 | 0x8; // kill on close, no error box, memory, processes
    ext.basic.active = (uint)processes;
    ext.jobMem = (UIntPtr)(ulong)memory;
    int size = Marshal.SizeOf(typeof(EXTENDED));
    var mem = Marshal.AllocHGlobal(size);
    Marshal.StructureToPtr(ext, mem, false);
    if (!SetInformationJobObject(job, 9, mem, size)) throw Fail("job");
    var rate = Marshal.AllocHGlobal(8);
    Marshal.WriteInt32(rate, 0, 0x1 | 0x4); Marshal.WriteInt32(rate, 4, cpu * 100);
    if (!SetInformationJobObject(job, 15, rate, 8)) throw Fail("cpu");
    var ui = Marshal.AllocHGlobal(4); Marshal.WriteInt32(ui, 0xff); // no clipboard, no other window, no log off
    if (!SetInformationJobObject(job, 4, ui, 4)) throw Fail("ui");
    var iocp = CreateIoCompletionPort(new IntPtr(-1), IntPtr.Zero, IntPtr.Zero, 1);
    var assoc = new PORT { key = job, port = iocp };
    var pa = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(PORT))); Marshal.StructureToPtr(assoc, pa, false);
    SetInformationJobObject(job, 7, pa, Marshal.SizeOf(typeof(PORT)));

    var caps = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(SID_AND_ATTRIBUTES)));
    Marshal.StructureToPtr(new SID_AND_ATTRIBUTES { sid = cap, attributes = 4 }, caps, false);
    var raw = new byte[sid.BinaryLength]; sid.GetBinaryForm(raw, 0);
    var sidPtr = Marshal.AllocHGlobal(raw.Length); Marshal.Copy(raw, 0, sidPtr, raw.Length);
    var sec = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(SECURITY_CAPABILITIES)));
    Marshal.StructureToPtr(new SECURITY_CAPABILITIES { sid = sidPtr, caps = caps, count = 1 }, sec, false);

    var sa = new SECURITY_ATTRIBUTES { len = Marshal.SizeOf(typeof(SECURITY_ATTRIBUTES)), inherit = true };
    var nul = CreateFileW("NUL", 0x80000000, 3, ref sa, 3, 0, IntPtr.Zero);
    IntPtr o = GetStdHandle(-11), e = GetStdHandle(-12);
    // A server is spoken to: it hears what OpenLab writes to this program.
    if (input) { nul = GetStdHandle(-10); SetHandleInformation(nul, 1, 1); }
    SetHandleInformation(o, 1, 1); SetHandleInformation(e, 1, 1);
    var handles = Marshal.AllocHGlobal(IntPtr.Size * 3);
    Marshal.WriteIntPtr(handles, 0, nul); Marshal.WriteIntPtr(handles, IntPtr.Size, o); Marshal.WriteIntPtr(handles, IntPtr.Size * 2, e);

    IntPtr len = IntPtr.Zero;
    InitializeProcThreadAttributeList(IntPtr.Zero, 2, 0, ref len);
    var list = Marshal.AllocHGlobal(len);
    if (!InitializeProcThreadAttributeList(list, 2, 0, ref len)) throw Fail("attributes");
    if (!UpdateProcThreadAttribute(list, 0, (IntPtr)0x20009, sec, (IntPtr)Marshal.SizeOf(typeof(SECURITY_CAPABILITIES)), IntPtr.Zero, IntPtr.Zero)) throw Fail("container");
    if (!UpdateProcThreadAttribute(list, 0, (IntPtr)0x20002, handles, (IntPtr)(IntPtr.Size * (o == e ? 2 : 3)), IntPtr.Zero, IntPtr.Zero)) throw Fail("handles");
    var si = new STARTUPINFOEX(); si.si.cb = Marshal.SizeOf(typeof(STARTUPINFOEX)); si.attributes = list;
    si.si.flags = 0x100 | 0x1; si.si.show = 0; si.si.stdin = nul; si.si.stdout = o; si.si.stderr = e;
    var block = Marshal.StringToHGlobalUni(string.Join("\0", env) + "\0\0");
    PROCESS_INFORMATION pi;
    // suspended, without a window, with its own environment
    if (!CreateProcessW(app, new StringBuilder(commandLine), IntPtr.Zero, IntPtr.Zero, true, 0x4 | 0x400 | 0x80000 | 0x8000000, block, cwd, ref si, out pi)) throw Fail("start");
    if (!AssignProcessToJobObject(job, pi.process)) { TerminateProcess(pi.process, 1); throw Fail("assign"); }
    ResumeThread(pi.thread);
    if (input) File.WriteAllText(begun, ""); // it can be spoken to
    string hit = "";
    while (WaitForSingleObject(pi.process, 0) != 0) {
      uint msg; IntPtr k, ov;
      if (!GetQueuedCompletionStatus(iocp, out msg, out k, out ov, 100)) continue;
      if (msg == 10 || msg == 9) hit = "memory";
      if (msg == 3) hit = "processes";
      // Too many processes is never an accident: all of it stops.
      if (msg == 3) TerminateJobObject(job, 137);
    }
    uint m2; IntPtr k2, o2;
    while (GetQueuedCompletionStatus(iocp, out m2, out k2, out o2, 0)) { if (m2 == 10 || m2 == 9) hit = "memory"; if (m2 == 3) hit = "processes"; }
    uint code; GetExitCodeProcess(pi.process, out code);
    if (QueryInformationJobObject(job, 9, mem, size, IntPtr.Zero)) result["peakMemory"] = (long)(ulong)((EXTENDED)Marshal.PtrToStructure(mem, typeof(EXTENDED))).peakJob;
    TerminateJobObject(job, 1); // nothing it started stays
    result["exitCode"] = (long)code; result["hit"] = hit;
    return result;
  }
}
'@
  if ($job.remove) { [Box]::Remove($job.name, [string[]]@($job.folders)); Write-Status @{ ok = $true }; exit 0 }
  $r = [Box]::Run([string]$job.begun, $job.name, $job.app, $job.commandLine, $job.cwd, [string[]]@($job.env), [string[]]@($job.writable), [string[]]@($job.readable), [string[]]@($job.runtimes), [long]$job.memory, [int]$job.processes, [int]$job.cpu, [string]$job.pipe, [int]$job.port, [bool]$job.input)
  $r['ok'] = $true
  Write-Status $r
  exit 0
} catch {
  $e = $_.Exception; while ($e.InnerException) { $e = $e.InnerException }
  Write-Status @{ ok = $false; error = [string]$e.Message }
  exit 97
}
