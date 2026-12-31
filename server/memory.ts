import { spawn, type ChildProcess } from 'node:child_process';
import type { Db } from './db.ts';

/** What the PC's memory looks like, in GB. */
export interface Reading { /** What Windows can still promise to programs, with a page file grown as far as it may. */ commit: number; /** Every Studio on this PC, by process number. */ studios: Map<number, { parent: number; gb: number }> }

/** Answers each line with one reading. Windows only tells this through its own tools, and starting one anew for every reading would cost more than the reading. */
const ASK = String.raw`
$ErrorActionPreference = 'Stop'; $gb = 1GB; $ram = (Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory
function Room($file) { $v = New-Object IO.DriveInfo ($file.Substring(0, 1)); [math]::Min([math]::Min([math]::Max(3.0 * $ram, 4.0 * $gb), $v.TotalSize / 8.0), [math]::Max(0.0, $v.AvailableFreeSpace - 10.0 * $gb)) }
$grow = 0.0
try {
  $set = @{}; if (-not (Get-CimInstance Win32_ComputerSystem).AutomaticManagedPagefile) { Get-CimInstance Win32_PageFileSetting | ForEach-Object { $set[$_.Name.ToLower()] = [double]$_.MaximumSize * 1MB } }
  foreach ($f in @(Get-CimInstance Win32_PageFileUsage)) { $max = $set[$f.Name.ToLower()]; if (-not $max) { $max = Room $f.Name }; $grow += [math]::Max(0.0, [double]$max - [double]$f.AllocatedBaseSize * 1MB) }
} catch { }
$most = [double](Get-CimInstance Win32_OperatingSystem).TotalVirtualMemorySize * 1KB + $grow
while ($null -ne [Console]::In.ReadLine()) {
  try {
    $o = Get-CimInstance Win32_OperatingSystem -Property TotalVirtualMemorySize, FreeVirtualMemory
    $l = Get-CimInstance Win32_Process -Filter 'Name=''RobloxStudioBeta.exe''' -Property ProcessId, ParentProcessId, PrivatePageCount | ForEach-Object { '{0}:{1}:{2}' -f $_.ProcessId, $_.ParentProcessId, $_.PrivatePageCount }
    [Console]::Out.WriteLine((@('at', [int64]($most - ([double]$o.TotalVirtualMemorySize - [double]$o.FreeVirtualMemory) * 1KB)) + @($l)) -join ' ')
  } catch { [Console]::Out.WriteLine('none') }
}
`;
export function readingOf(line: string): Reading | null {
  const [at, commit, ...list] = line.trim().split(/\s+/); if (at !== 'at' || !/^-?\d+$/.test(commit ?? '')) return null;
  return { commit: Number(commit) / 2 ** 30, studios: new Map(list.map((x) => x.split(':').map(Number)).filter((x) => x.length === 3 && x.every(Number.isFinite)).map(([pid, parent, bytes]) => [pid, { parent, gb: bytes / 2 ** 30 }])) };
}
/** Never fails: without an answer it gives null, and the desk goes by what it learned before. Ends with this app. */
export function memoryReader() {
  let p: ChildProcess | null = null, rest = '', ask: ((r: Reading | null) => void) | null = null, now: Promise<Reading | null> | null = null;
  const start = () => {
    const c = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$c=$env:BF_MEMORY; $env:BF_MEMORY=''; & ([ScriptBlock]::Create($c))`], { env: { ...process.env, BF_MEMORY: ASK }, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }), gone = () => { if (p !== c) return; p = null; ask?.(null); };
    rest = ''; c.stdin!.on('error', gone); c.on('error', gone); c.on('exit', gone); c.unref(); for (const s of [c.stdin, c.stdout]) (s as any).unref?.();
    c.stdout!.on('data', (x) => { if (p !== c) return; rest += x; const i = rest.indexOf('\n'); if (i >= 0) { const line = rest.slice(0, i); rest = rest.slice(i + 1); ask?.(readingOf(line)); } }); return c;
  };
  return {
    read(): Promise<Reading | null> {
      if (process.platform !== 'win32') return Promise.resolve(null);
      return now ??= new Promise<Reading | null>((ok) => { const late = setTimeout(() => { const c = p; p = null; c?.kill(); ask?.(null); }, 20_000); late.unref(); ask = (r) => { clearTimeout(late); ask = null; ok(r); }; p ??= start(); p.stdin!.write('\n'); }).finally(() => { now = null; });
    },
    stop() { const c = p; p = null; c?.stdin?.end(); ask?.(null); },
  };
}
/** All Studios that this one started, and those that they started: a player who comes back to a test is started by the test's server. */
export function family(r: Reading, pid: number): number[] {
  const all = new Set([pid]); for (let n = 0; n !== all.size;) { n = all.size; for (const [id, s] of r.studios) if (all.has(s.parent)) all.add(id); } all.delete(pid); return [...all];
}

/** Before a game was measured. */
export const GUESS_GB = 3;
/** What windows of each game took at most: the agent's own ones, and those a test with several players adds. */
export type Sizes = Record<string, number[]>;
export const keptSizes = (db: Db) => ({
  get: (): Sizes => { try { return JSON.parse(db.get<{ value: string }>(`SELECT value FROM settings WHERE key='studio-sizes'`)?.value ?? '{}'); } catch { return {}; } },
  set: (v: Sizes) => { db.run(`INSERT INTO settings(key, value) VALUES('studio-sizes', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, JSON.stringify(v)); },
});
const mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length;
/** Learns from the last five windows of a kind. One that is open counts once it is bigger than those, since windows grow while they play. */
export function windowSizes(kept?: { get(): Sizes; set(v: Sizes): void }, now = Date.now) {
  const past: Sizes = kept?.get() ?? {}, live = new Map<number, { key: string; since: number; peak: number }>(), key = (game: number, extra: boolean) => `${game}${extra ? '+' : ''}`;
  return {
    /** Windows that are open now: process number, game, whether a test added it, and its size. The ones that are gone are remembered, unless they were hardly open. */
    see(list: { pid: number; game: number; extra: boolean; gb: number }[]) {
      let new_ = false; for (const w of list) { const o = live.get(w.pid); if (o) o.peak = Math.max(o.peak, w.gb); else live.set(w.pid, { key: key(w.game, w.extra), since: now(), peak: w.gb }); }
      for (const [pid, o] of live) if (!list.some((w) => w.pid === pid)) { live.delete(pid); if (now() - o.since >= 60_000) { past[o.key] = [...(past[o.key] ?? []), Math.round(o.peak * 100) / 100].slice(-5); new_ = true; } }
      if (new_) kept?.set(past);
    },
    /** GB one more window of this game will take, and whether that was measured. */
    of(game: number, extra = false): { gb: number; known: boolean } {
      const k = key(game, extra), l = past[k] ?? [], base = l.length ? mean(l) : GUESS_GB, big = [...live.values()].filter((o) => o.key === k && o.peak > base).map((o) => o.peak);
      return { gb: big.length ? mean([...l, ...big]) : base, known: l.length + big.length > 0 };
    },
  };
}
