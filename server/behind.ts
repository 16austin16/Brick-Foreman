import { spawn, type ChildProcess } from 'node:child_process';

/** Keeps the agents' own Studio windows behind the owner's other windows. Windows only hands this kind of news to a program
 *  with a message loop, so a small hidden PowerShell listens. It gets process numbers and never touches any other program's windows. */
const HELPER = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -ReferencedAssemblies System.Windows.Forms -TypeDefinition @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text; using System.Threading; using System.Windows.Forms;
public static class Behind {
  delegate void Heard(IntPtr hook, uint ev, IntPtr w, int obj, int child, uint thread, uint time);
  delegate bool Each(IntPtr w, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] struct Pt { public int x, y; }
  [DllImport("user32")] static extern IntPtr SetWinEventHook(uint a, uint b, IntPtr m, Heard f, uint pid, uint thread, uint flags);
  [DllImport("user32")] static extern bool EnumWindows(Each f, IntPtr l);
  [DllImport("user32")] static extern bool IsWindowVisible(IntPtr w);
  [DllImport("user32")] static extern bool IsIconic(IntPtr w);
  [DllImport("user32")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32")] static extern bool SetForegroundWindow(IntPtr w);
  [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr w, out uint pid);
  [StructLayout(LayoutKind.Sequential)] struct Input { public int type, pad; public int x, y; public uint data, flags, time; public IntPtr extra; }
  [DllImport("user32")] static extern uint SendInput(uint n, ref Input i, int size);
  [DllImport("user32")] static extern bool SetWindowPos(IntPtr w, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32")] static extern IntPtr GetAncestor(IntPtr w, uint how);
  [DllImport("user32")] static extern IntPtr WindowFromPoint(Pt p);
  [DllImport("user32")] static extern bool GetCursorPos(out Pt p);
  [DllImport("user32")] static extern IntPtr GetShellWindow();
  [DllImport("user32")] static extern short GetAsyncKeyState(int key);
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr w, StringBuilder s, int n);
  [DllImport("user32")] static extern IntPtr GetWindow(IntPtr w, uint how);
  [DllImport("user32")] static extern bool GetWindowRect(IntPtr w, out Rect r);
  [DllImport("user32", EntryPoint = "GetWindowLongW")] static extern int GetWindowLong(IntPtr w, int n);
  [DllImport("dwmapi")] static extern int DwmGetWindowAttribute(IntPtr w, int what, out int v, int size);
  [StructLayout(LayoutKind.Sequential)] struct Rect { public int l, t, r, b; }
  static readonly HashSet<uint> ours = new HashSet<uint>(), kept = new HashSet<uint>(); static readonly HashSet<IntPtr> seen = new HashSet<IntPtr>(); static readonly Dictionary<IntPtr, int> tries = new Dictionary<IntPtr, int>();
  static IntPtr before, front; static uint chosen, clicked; static int at, switched, turn; static bool switching; static System.Windows.Forms.Timer look; static Heard keep;
  static uint Of(IntPtr w) { uint p; GetWindowThreadProcessId(w, out p); return p; }
  static bool Ours(IntPtr w) { return w != IntPtr.Zero && ours.Contains(Of(w)); }
  static string Kind(IntPtr w) { var s = new StringBuilder(128); GetClassName(w, s, 128); return s.ToString(); }
  static bool Switcher(IntPtr w) { var k = Kind(w); return k.StartsWith("Shell_") || k.StartsWith("XamlExplorerHost") || k == "MultitaskingViewFrame" || k == "TaskListThumbnailWnd" || k == "ForegroundStaging"; }
  // The owner picked the window: a click on it or on the taskbar just now, or Alt+Tab. Anything else is Studio pushing itself forward.
  // The pointer merely being over it says nothing, so every click is noted with the window that was under it then.
  static void Clicks() { if (GetAsyncKeyState(1) < 0 || GetAsyncKeyState(2) < 0) Note(); }
  static void Note() {
    Pt p; GetCursorPos(out p); var under = GetAncestor(WindowFromPoint(p), 2); clicked = Switcher(under) ? 1 : Ours(under) ? Of(under) : 0; at = Environment.TickCount;
  }
  static bool Picked(IntPtr w) {
    if (GetAsyncKeyState(0x12) < 0 || GetAsyncKeyState(0x5B) < 0 || GetAsyncKeyState(0x5C) < 0) return true;
    if (switching && unchecked(Environment.TickCount - switched) < 1000) return true; // chosen in the Alt+Tab view, which stays after the keys are up
    return (clicked == 1 || clicked == Of(w)) && unchecked(Environment.TickCount - at) < 1000;
  }
  // Every press of a mouse button, however short, whichever window it is for.
  [StructLayout(LayoutKind.Sequential)] struct Dev { public ushort page, usage; public uint flags; public IntPtr target; }
  [DllImport("user32")] static extern bool RegisterRawInputDevices(ref Dev d, uint n, int size);
  [DllImport("user32")] static extern uint GetRawInputData(IntPtr raw, uint cmd, byte[] to, ref uint size, int head);
  class Box : Control {
    readonly byte[] raw = new byte[256];
    protected override void WndProc(ref Message m) {
      if (m.Msg == 0xFF) { uint n = 256; int head = 8 + 2 * IntPtr.Size; if (GetRawInputData(m.LParam, 0x10000003, raw, ref n, head) != uint.MaxValue && raw[0] == 0 && (raw[head + 4] & 15) != 0) Note(); }
      base.WndProc(ref m);
    }
  }
  static void Listen(IntPtr h, bool on) { var d = new Dev(); d.page = 1; d.usage = 2; d.flags = on ? 0x100u : 1u; d.target = on ? h : IntPtr.Zero; RegisterRawInputDevices(ref d, 1, Marshal.SizeOf(typeof(Dev))); }
  /** A normal window of another program that stands under w and is covered by it. */
  static bool Covers(IntPtr w) {
    Rect a, b; GetWindowRect(w, out a); int n = 0;
    for (var x = GetWindow(w, 2); x != IntPtr.Zero && n++ < 2000; x = GetWindow(x, 2)) {
      int hidden, style = GetWindowLong(x, -20); if (!IsWindowVisible(x) || IsIconic(x) || Ours(x) || (style & 0x08000080) != 0) continue; // no tool windows or things that lie on the desktop
      var k = Kind(x); if (k == "Progman" || k == "WorkerW" || Switcher(x) || (DwmGetWindowAttribute(x, 14, out hidden, 4) == 0 && hidden != 0)) continue;
      GetWindowRect(x, out b); if (Math.Min(a.r, b.r) - Math.Max(a.l, b.l) > 40 && Math.Min(a.b, b.b) - Math.Max(a.t, b.t) > 40) return true;
    }
    return false;
  }
  // Studio can also put itself on top without taking the keyboard, and Windows tells nobody. One the owner took out once stays where they leave it.
  static void Sink() {
    EnumWindows((w, l) => { uint p = Of(w);
      if (!ours.Contains(p) || kept.Contains(p) || chosen == p || !IsWindowVisible(w) || IsIconic(w) || !Covers(w)) { tries.Remove(w); return true; }
      int n; tries.TryGetValue(w, out n); tries[w] = n + 1; if (n < 20 || n % 100 == 0) { Down(w); if (n == 0) Say("sunk"); } // a window that will not go down is not fought over
      return true; }, IntPtr.Zero);
  }
  static void Down(IntPtr w) { SetWindowPos(w, new IntPtr(1), 0, 0, 0, 0, 0x4213); } // to the back; no move, size or activation; do not wait for it
  static void Back() {
    var to = before != IntPtr.Zero && IsWindowVisible(before) && !IsIconic(before) ? before : GetShellWindow();
    // Windows lets a program choose the front window only after input of its own: a mouse move of nothing counts, and does nothing.
    var none = new Input(); SendInput(1, ref none, Marshal.SizeOf(typeof(Input))); SetForegroundWindow(to);
  }
  static void Front(IntPtr w) {
    if (!Ours(w)) { var k = Kind(w); if (!Switcher(w)) { before = w; switching = false; } else if (k.StartsWith("Xaml") || k == "MultitaskingViewFrame" || k == "TaskListThumbnailWnd") { switching = true; switched = Environment.TickCount; } front = w; chosen = 0; return; }
    if (chosen != Of(w)) { if (Picked(w)) { chosen = Of(w); kept.Add(chosen); Say("picked"); } else { front = w; Down(w); Back(); Say("back"); return; } }
    front = before = w;
  }
  static void On(IntPtr hook, uint ev, IntPtr w, int obj, int child, uint thread, uint time) {
    if (obj != 0 || child != 0 || w == IntPtr.Zero) return;
    if (ev == 3) { Clicks(); Front(w); return; }
    if (ours.Count == 0 || GetAncestor(w, 2) != w || !Ours(w) || chosen == Of(w)) return; if (seen.Add(w) || !kept.Contains(Of(w))) Down(w);
  }
  static void Say(string s) { Console.Out.WriteLine(s); Console.Out.Flush(); }
  public static void Run() {
    keep = On; front = GetForegroundWindow(); before = front;
    var box = new Box(); var h = box.Handle; look = new System.Windows.Forms.Timer(); look.Interval = 50;
    // Windows does not tell of every change, and may refuse to give the front back at the first try.
    look.Tick += (o, e) => { Clicks(); var w = GetForegroundWindow(); if (w != IntPtr.Zero && (Ours(w) ? chosen != Of(w) : w != front)) Front(w); if (switching && w == front && Switcher(w)) switched = Environment.TickCount; if (++turn % 3 == 0) Sink(); };
    SetWinEventHook(3, 3, IntPtr.Zero, keep, 0, 0, 2);
    var t = new Thread(() => {
      string s; while ((s = Console.In.ReadLine()) != null) { uint pid; bool off = s.StartsWith("-"); if (!uint.TryParse(s.TrimStart('-'), out pid)) continue;
        box.BeginInvoke((Action)(() => {
          if (off) { ours.Remove(pid); kept.Remove(pid); if (ours.Count == 0) { look.Stop(); Listen(h, false); } return; } ours.Add(pid); look.Start(); Listen(h, true); SetWinEventHook(0x8002, 0x8002, IntPtr.Zero, keep, pid, 0, 2);
          EnumWindows((w, l) => { if (Of(w) == pid && IsWindowVisible(w) && seen.Add(w)) Down(w); return true; }, IntPtr.Zero); })); }
      Environment.Exit(0); }); t.IsBackground = true; t.Start();
    Say("ready"); Application.Run();
  }
}
'@
[Behind]::Run()
`;
let helper: { p: ChildProcess; ready: Promise<boolean> } | null = null;
/** Starts listening, so that not even the first window gets in front. Never fails: without it Studio just opens as usual. */
export function readyBehind(): Promise<boolean> {
  if (process.platform !== 'win32') return Promise.resolve(false);
  if (!helper) {
    // Its input stays free for process numbers, so the script goes along as an argument. It ends by itself when this app does.
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$c=$env:BF_BEHIND; $env:BF_BEHIND=''; & ([ScriptBlock]::Create($c))`], { env: { ...process.env, BF_BEHIND: HELPER }, windowsHide: true, stdio: ['pipe', 'pipe', process.env.BF_BEHIND_LOG ? 'inherit' : 'ignore'] });
    const gone = () => { if (helper?.p === p) helper = null; }; p.stdin!.on('error', gone); p.on('error', gone); p.on('exit', gone); p.unref(); for (const s of [p.stdin, p.stdout]) (s as any).unref?.();
    helper = { p, ready: new Promise((ok) => { const t = setTimeout(() => ok(false), 8000); t.unref(); p.stdout!.on('data', (x) => { if (process.env.BF_BEHIND_LOG) console.log('helper', Date.now() % 1e6, String(x).trim()); if (String(x).includes('ready')) { clearTimeout(t); ok(true); } }); p.once('exit', () => ok(false)); p.once('error', () => ok(false)); }) };
  }
  return helper.ready;
}
export const keepBehind = (pid: number) => { helper?.p.stdin!.write(`${pid}\n`); };
export const letGo = (pid: number) => { helper?.p.stdin!.write(`-${pid}\n`); };
