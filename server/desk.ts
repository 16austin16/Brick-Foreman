import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { freemem } from 'node:os';
import { basename, join } from 'node:path';
import type { Content } from './filetools.ts';
import { keepBehind, letGo, readyBehind } from './behind.ts';
import { crashWatch } from './crashlog.ts';
import { family, memoryReader, windowSizes, type Reading, type Sizes } from './memory.ts';
import { cleanEnv } from './runner.ts';
import { begin, comeBack, finish, goAway, type Together } from './together.ts';

/** Who asks for Studio: one agent at work on one task. */
export interface Seat { task: number; title: string; who: string; game: number; gameName: string; /** It runs on this PC and can think for minutes between two steps. */ slow?: boolean }
export interface DeskState { using: (Seat & { since: number; /** Booked: nobody ends its turn before this. */ until?: number })[]; waiting: (Seat & { since: number })[] }
export interface Link { call(name: string, args: object, ms?: number): Promise<Content[]>; close(): void }
export interface Window { /** Its process number. */ pid?: number; alive(): boolean; /** Why Studio broke down, although its window is still there with a message in it. */ crashed?(): string | null; close(force?: boolean): Promise<void>; /** Process numbers of the Studio windows this one opened, for a test with several players. */ kids?(): Promise<number[]>; /** Waits for those to close, and closes what is left of them. */ end?(pids: number[]): Promise<void> }
export interface DeskDeps { changed: () => void; /** Where Studio is installed, for tests. */ folder?: string; found?: () => boolean; connect?: () => Promise<Link>; start?: (file: string, script?: string) => Window; /** Without a call for this long, Studio goes back. Four times as long while the game runs, and for a slow agent. */ idleMs?: number; /** The longest one agent keeps it while others wait. */ turnMs?: number; openMs?: number; /** How long to wait for a connection that Studio lost. */ backMs?: number; /** How many windows at the same time. */ limit?: () => number; /** The most windows the owner allows, those of tests with several players included; 0: no such limit. */ windows?: () => number; /** Which Studio would be started now. */ version?: () => string | null; /** Free memory of the PC in GB. */ free?: () => number; /** Measures the Studio windows. */ read?: () => Promise<Reading | null>; /** Where what was measured is kept. */ sizes?: { get(): Sizes; set(v: Sizes): void } }

const ROBLOX = join(process.env.LOCALAPPDATA ?? '', 'Roblox'), wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const HELP = 'Studio opened but does not let agents in. The owner can allow it: in Studio open Assistant, click ..., Manage MCP Servers, and turn on "Enable Studio as MCP server". If Studio says that it is out of date, they close every Studio window and start Studio once from the Start menu, which updates it.';
/** The folder of the Studio to start. Roblox writes the one in use down in mcp.bat, but puts an update next to it and only switches once every Studio is closed.
 *  With agents always at work that never happens, and the old one then refuses to work. So an update that is all there and newer than that note counts. */
export function studioFolder(roblox = ROBLOX): string | null {
  const age = (f: string) => statSync(f, { throwIfNoEntry: false })?.mtimeMs ?? 0, whole = (d: string) => ['StudioMCP.exe', 'RobloxStudioBeta.exe', 'AppSettings.xml'].every((f) => existsSync(join(d, f))), note = join(roblox, 'mcp.bat');
  let noted: string | null = null; try { noted = readFileSync(note, 'utf8').match(/"([^"%]+)\\StudioMCP\.exe"/i)?.[1] ?? null; if (noted && !['StudioMCP.exe', 'RobloxStudioBeta.exe'].every((f) => existsSync(join(noted!, f)))) noted = null; } catch { /* not there: look at the versions */ }
  let newest: string | undefined; try { const v = join(roblox, 'Versions'); newest = readdirSync(v).map((d) => join(v, d)).filter(whole).sort((a, b) => age(join(b, 'RobloxStudioBeta.exe')) - age(join(a, 'RobloxStudioBeta.exe')))[0]; } catch { /* Studio is not installed */ }
  return noted && !(newest && age(join(newest, 'RobloxStudioBeta.exe')) > age(note)) ? noted : newest ?? noted;
}
async function connectStudio(): Promise<Link> {
  const c = new Client({ name: 'brick-foreman', version: '1' }); await c.connect(new StdioClientTransport({ command: join(studioFolder()!, 'StudioMCP.exe'), args: [], stderr: 'ignore' }));
  return { close: () => void c.close().catch(() => {}), call: async (name, args, ms = 60_000) => {
    const r: any = await c.callTool({ name, arguments: args as Record<string, unknown> }, undefined, { timeout: ms }), parts: Content[] = r.content.map((x: any) => x.type === 'image' ? { type: 'image', data: x.data, mime: x.mimeType } : { type: 'text', text: x.text ?? '' });
    if (r.isError) throw new Error(parts.map((x) => x.type === 'text' ? x.text : '').join('\n').replace(/sabuiltin_\S+: /g, '') || 'Studio refused'); return parts;
  } };
}
/** A Studio window of its own for one place file. Only this one is ever closed, by its process number. */
function startStudio(file: string, script?: string): Window {
  const p = spawn(join(studioFolder()!, 'RobloxStudioBeta.exe'), script ? prepared(file, script) : [file], { detached: true, stdio: 'ignore', env: cleanEnv() as NodeJS.ProcessEnv }); const born = new Date().toISOString(); let over = false; p.on('exit', () => { over = true; if (p.pid) letGo(p.pid); }); p.on('error', () => { over = true; }); p.unref(); if (p.pid) keepBehind(p.pid);
  const kill = (...how: string[]) => new Promise<void>((r) => execFile('taskkill', ['/PID', String(p.pid), ...how], { windowsHide: true }, () => r()));
  // Only Studio windows that this very window started, or that those started, such as a player who comes back: their parent is known, and they are newer than it. A known one still counts when its parent is gone.
  const kids = (known: number[] = []) => new Promise<number[]>((ok, no) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$a=@(Get-CimInstance Win32_Process -Filter "Name='RobloxStudioBeta.exe'" | ?{$_.CreationDate.ToUniversalTime() -ge [datetime]::Parse('${born}').ToUniversalTime()}); $f=@(${[p.pid, ...known].join(',')}); do { $n=@($a | ?{$f -contains $_.ParentProcessId -and $f -notcontains $_.ProcessId} | %{$_.ProcessId}); $f+=$n } while ($n.Count); $a | ?{$f -contains $_.ProcessId -and $_.ProcessId -ne ${p.pid}} | %{$_.ProcessId}`], { windowsHide: true, timeout: 15_000 }, (e, out) => e ? no(e) : ok(out.split(/\s+/).filter(Boolean).map(Number))));
  const end = async (pids: number[]) => { for (let i = 0; i < 16; i++) { const left = (await kids(pids).catch(() => pids)).filter((x) => pids.includes(x)); if (!left.length) break; if (i >= 6) for (const x of left) await new Promise<void>((r) => execFile('taskkill', ['/PID', String(x), '/F'], { windowsHide: true }, () => r())); await wait(400); } pids.forEach(letGo); };
  return { pid: p.pid, kids: () => kids(), end, alive: () => !over, crashed: crashWatch(basename(file), join(ROBLOX, 'logs')), close: async (force) => { if (over) return; if (!force) { await kill(); for (let i = 0; i < 32 && !over; i++) await wait(250); } if (!over) await kill('/T', '/F'); for (let i = 0; i < 20 && !over; i++) await wait(100); } };
}

/** Whether a Studio has this place open. Studio leaves a file next to it that says so, with the number of its process first; after a crash that file stays, and is cleared away here. */
export function openInStudio(place: string, running = (pid: number) => { try { return /RobloxStudio/i.test(execFileSync(join(process.env.SystemRoot ?? 'C:/Windows', 'System32/tasklist.exe'), ['/FI', `PID eq ${pid}`, '/NH', '/FO', 'CSV'], { encoding: 'utf8', windowsHide: true, timeout: 10_000 })); } catch { return true; } }): boolean {
  const lock = `${place}.lock`; if (!existsSync(lock)) return false;
  let pid = 0; try { pid = Number(/^\d+/.exec(readFileSync(lock, 'utf8'))?.[0] ?? 0); } catch { /* somebody is writing it */ } if (!pid || running(pid)) return true;
  try { rmSync(lock, { force: true }); return false; } catch { return true; }
}
/** A booking lasts at most so many minutes at once, and in all while others wait. */
export const BOOK = 60, BOOK_ALL = 90;
/** For the owner's own programs. */
const SPARE_GB = 4;
/** What Studio's helper says while no window is connected to it. */
const NOT_THERE = /No Roblox Studio instances are connected/i;
/** Closes the player list, and a player's menu opened from it. The short wait lets it leave the screen. */
const LIST_AWAY = `local S = game:GetService("StarterGui") if S:GetCoreGuiEnabled(Enum.CoreGuiType.PlayerList) then S:SetCoreGuiEnabled(Enum.CoreGuiType.PlayerList, false) task.wait(0.15) end return "ok"`;
/** Roblox Studio for agents. Each gets a window of its own with its own version in it, never one of the owner's. They play at the same time, and wait only when this PC is short of memory. */
export const LOST = 'Studio did not answer. That can happen when another window closes at the same moment. Look at the game first, because some of it may have been done, then do only the rest.';
/** How long keys and clicks may take: what they wait for themselves, and about a second for each. */
export const inputTime = (actions: { wait_time_ms?: number; text_inputs?: string }[] = []) => 10_000 + actions.reduce((n, a) => n + (a.wait_time_ms ?? 1000 + (a.text_inputs?.length ?? 0) * 100), 0);
export function studioDesk(d: DeskDeps) {
  type Turn = Seat & { since: number; last: number; over?: boolean; closing?: Promise<void>; link?: Link; window?: Window; id?: string; file?: string; script?: string; /** The Studio its window was started with. */ version?: string | null; calls: number; /** The windows of a test with several players. */ many?: Together; /** Windows that a test with several players adds. */ extra?: number; starting?: boolean; /** The game runs, started by this agent. */ playing?: boolean; /** Runs in the window before it closes. */ parting?: string; /** Until when it is booked, and since when. */ booked?: number; bookedFrom?: number };
  type Waiter = Seat & { since: number; go: () => void; no: (e: Error) => void };
  const idleMs = d.idleMs ?? 5 * 60_000, turnMs = d.turnMs ?? 15 * 60_000; const free = d.free ?? (() => freemem() / 2 ** 30), using: Turn[] = []; let opening: Promise<unknown> = Promise.resolve(), /** Who waits for room for a test with several players. One at a time, or two could wait for each other's window for ever. */ crowd: Turn | null = null, /** The windows and GB it needs. */ needs = { windows: 0, gb: 0 }; const waiting: Waiter[] = [], why = new Map<number, string>(), barred = new Set<number>(), /** How often Studio broke down for a task, and who comes first for a new window because of it. */ broke = new Map<number, number>(), again = new Set<number>(); let /** Why no window opens for anybody now. */ shut = '';
  const brief = ({ task, title, who, game, gameName, since }: Seat & { since: number }) => ({ task, title, who, game, gameName, since });
  const booked = (t: Turn) => !t.over && (t.booked ?? 0) > Date.now(), clock = (ms: number) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  /** Another agent's booking, when the test with several players cannot start before that is over. Nobody else has to wait for the test until then. */
  const blocked = () => {
    const by = using.find((t) => t !== crowd && booked(t)); if (!crowd || !by) return null; const rest = using.filter((t) => t !== crowd && !t.over && t !== by);
    return 1 + (by.extra ?? 0) + needs.windows > allowed() || room() + rest.reduce((n, t) => n + sizes.of(which(t)).gb + (t.extra ?? 0) * sizes.of(which(t), true).gb, 0) < needs.gb ? by : null;
  };
  /** Puts the agent's window away. It is saved over its own throwaway file first, so that Studio has nothing to ask. */
  async function away(t: Turn, force = false) {
    const { window, link, file, script, id, parting, many } = t; t.extra = 0; t.many = t.parting = undefined; t.window = t.link = t.file = t.script = t.id = undefined;
    if (many) await finish(window?.alive() && !force ? link : undefined, window, many).catch(() => {});
    if (parting && window?.alive() && link && id && !window.crashed?.()) { await link.call('start_stop_play', { is_start: false, studio_id: id }, 5_000).catch(() => {}); await link.call('execute_luau', { datamodel_type: 'Edit', code: parting, timeout: 5, studio_id: id }, 5_000).catch(() => {}); }
    if (window?.alive() && link && id && !force) { await link.call('start_stop_play', { is_start: false, studio_id: id }, 15_000).catch(() => {}); await link.call('save_place', { studio_id: id }, 15_000).catch(() => {}); }
    await window?.close(force); link?.close(); if (file) for (const f of [file, `${file}.lock`, ...(script ? [script] : [])]) try { rmSync(f, { force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* still held for a moment; the next build of this name replaces it */ }
  }
  const reader = d.read || d.start ? null : memoryReader(), read = d.read ?? reader?.read, sizes = windowSizes(d.sizes); let last: Reading | null = null, lastAt = 0, reading = false;
  /** Looks how big the windows are now. What has room after that may open. */
  async function measure() {
    if (!read || reading) return; reading = true;
    try { const r = await read(); lastAt = Date.now(); if (!r) return; last = r; sizes.see(using.flatMap((t) => { const pid = t.window?.pid, me = pid && r.studios.get(pid); return me ? [{ pid, game: which(t), extra: false, gb: me.gb }, ...family(r, pid).map((k) => ({ pid: k, game: which(t), extra: true, gb: r.studios.get(k)!.gb }))] : []; })); }
    catch { /* goes on with what is known */ } finally { reading = false; }
    const had = waiting.length; next(); if (had !== waiting.length) d.changed();
  }
  /** GB that a new window can have: less what the open ones will still take, since a window grows for minutes. */
  function room() {
    const r = last && Date.now() - lastAt < 60_000 ? last : null; let still = 0;
    for (const t of using) {
      if (t.over) continue; const own = sizes.of(which(t)).gb, pid = t.window?.pid, more = (t.extra ?? 0) * sizes.of(which(t), true).gb;
      still += Math.max(0, own - (r ? (pid && r.studios.get(pid)?.gb) || 0 : t.id ? own : 0)) + Math.max(0, more - (r ? pid ? family(r, pid).reduce((n, k) => n + r.studios.get(k)!.gb, 0) : 0 : t.starting ? 0 : more));
    }
    return Math.min(free(), r?.commit ?? Infinity) - still;
  }
  /** Whose size counts. The app's own windows for uploads hold an almost empty place, so they do not count for the game. */
  const which = (s: { task: number; game: number }) => s.task < 0 ? 0 : s.game, round = (gb: number) => Math.max(1, Math.round(gb));
  /** Why the next one has to wait, if it has to. The first window always may open. */
  const open = () => using.reduce((n, t) => n + 1 + (t.extra ?? 0), 0), allowed = () => d.windows?.() || Infinity;
  const version = d.version ?? (() => d.start ? null : studioFolder());
  const full = (game = which(waiting[0] ?? using[0] ?? { task: -1, game: 0 })) => shut ? shut : !using.length ? '' : crowd && !blocked() ? 'another agent is first in line, for a test with several players' : using.some((t) => t.version && t.version !== version()) ? 'Studio got an update, so the windows of the old version close first' : open() >= allowed() ? `the owner allows ${allowed()} Studio ${allowed() === 1 ? 'window' : 'windows'} at the same time` : using.length >= Math.max(1, d.limit?.() ?? 8) ? 'the others are still using it' : room() < sizes.of(game).gb + SPARE_GB ? `this PC is short of free memory for another window, which takes about ${round(sizes.of(game).gb)} GB` : '';
  function next() { while (waiting.length && !full()) { const w = waiting.shift()!; using.push({ ...brief(w), slow: w.slow, since: Date.now(), last: Date.now(), calls: 0 }); w.go(); } }
  function release(t: Turn, reason?: string, force = false): Promise<void> {
    if (t.over) return t.closing ?? Promise.resolve(); if (reason) why.set(t.task, reason);
    // Its place is only free once the window is really gone.
    t.over = true; t.closing = away(t, force).catch(() => {}).then(() => { using.splice(using.indexOf(t), 1); next(); d.changed(); }); d.changed(); return t.closing;
  }
  const mine = (task: number) => using.find((t) => t.task === task && !t.over) ?? null;
  /** Two Studios that start at the same moment get in each other's way and one never connects, so they start one after another. */
  const alone = <T>(work: () => Promise<T>): Promise<T> => { const p = opening.then(work); opening = p.catch(() => {}); return p; };
  const watch = setInterval(() => {
    const now = Date.now(), quiet = using.filter((t) => !t.over && !t.calls && !booked(t));
    // Waiting for something in the running game, or thinking about what it showed, is part of the test.
    for (const t of quiet) if (now - Math.max(t.last, t.booked ?? 0) > (t.playing || t.many || t.slow ? idleMs * 4 : idleMs)) void release(t, 'You did not use Studio for a while, so it was closed. Call open_studio if you still need it.');
    const longest = quiet.find((t) => !t.over && now - t.since > turnMs); if ((waiting.length || (crowd && !blocked())) && longest && !using.some((t) => t.over)) void release(longest, 'Another agent was waiting, so your turn in Studio ended. Call open_studio to get in line again if you still need it.');
    const had = waiting.length; next(); if (had !== waiting.length) d.changed(); // memory may have become free
    if ((using.length || waiting.length) && now - lastAt >= 15_000) void measure();
  }, Math.min(5000, idleMs / 2)); watch.unref();
  /** A Studio that broke down answers nothing any more, and its message would stay until somebody clicks it away. */
  const crashes = setInterval(() => {
    for (const t of [...using]) {
      if (t.over || !t.window?.alive() || !t.window.crashed?.()) continue; const n = (broke.get(t.task) ?? 0) + 1; broke.set(t.task, n); again.add(t.task);
      void release(t, `Studio broke down because the graphics card stopped answering it, so its window was closed. Your files are kept; what you changed only in that window is gone. ${n < 3 ? 'Call open_studio for a new one and go on with your test. Only if it happens at the same step again may your work be the reason.' : `That was the ${n}${n === 3 ? 'rd' : 'th'} time for this task. Finish without Studio, and say in your summary what you could not test.`}`, true);
    }
  }, d.connect ? 10 : 2000); crashes.unref();
  return {
    available: d.found ?? (() => !!studioFolder()),
    /** A window could open now, without taking anybody's turn. */
    room: (game = 0) => !waiting.length && !full(game),
    /** GB a window of this game takes, and whether that was measured on this PC. */ size: (game: number) => { const s = sizes.of(game); return { ...s, gb: round(s.gb) }; },
    measure,
    /** GB that are free for more windows of this game, and that a test with so many players needs. */
    memory: (game: number, players: number) => ({ free: Math.max(0, Math.floor(room())), needs: Math.ceil((players + 1) * sizes.of(game, true).gb + SPARE_GB) }),
    state: (): DeskState => ({ using: using.filter((t) => !t.over).map((t) => ({ ...brief(t), ...(booked(t) ? { until: t.booked } : {}) })), waiting: waiting.map(brief) }),
    /** Opens this agent's version, once there is room for its window. Called again, it opens the newest version instead. */
    async open(seat: Seat, build: () => Promise<string | { path: string; script?: string }>, onWait?: (why: string) => void) {
      if (shut) throw new Error(shut);
      if (barred.has(seat.task)) throw new Error('The owner took Studio back. Finish without it, and say in your summary what you could not test.');
      why.delete(seat.task);
      if (!mine(seat.task)) { await new Promise<void>((go, no) => { waiting[again.delete(seat.task) ? 'unshift' : 'push']({ ...seat, since: Date.now(), go, no }); next(); if (waiting.some((w) => w.go === go)) onWait?.(full() || 'others are first in line'); d.changed(); }); d.changed(); }
      const t = mine(seat.task)!; t.calls++; const still = () => { if (mine(seat.task) !== t) throw new Error(why.get(seat.task) ?? 'Studio was closed.'); };
      try {
        if (t.window) await away(t); still();
        const built = await build(), { path: file, script } = typeof built === 'string' ? { path: built, script: undefined } : built; t.file = file; t.script = script; t.playing = false; still();
        await alone(async () => { still(); t.link = await (d.connect ?? connectStudio)(); still(); if (!d.start) { await readyBehind(); still(); } t.version = version(); t.window = (d.start ?? startStudio)(file, script); const name = basename(file).toLowerCase(), until = Date.now() + (d.openMs ?? 90_000);
        while (!t.id) {
          still(); if (!t.window.alive()) throw new Error('Studio closed again while it was starting.'); if (Date.now() > until) throw new Error(using.some((o) => o !== t && o.id) ? 'This Studio window opened but did not connect. Call open_studio once more; if it happens again, finish without it and say what you could not test.' : HELP);
          const said = await t.link.call('list_roblox_studios', {}, 15_000).catch(() => []), text = said.map((x) => x.type === 'text' ? x.text : '').join('') || '{}';
          // Only the window with exactly our own file in it. The owner's windows are never matched.
          try { t.id = (JSON.parse(text).studios ?? []).find((s: any) => typeof s.file === 'string' && basename(s.file).toLowerCase() === name)?.id; } catch { /* not ready yet */ }
          if (!t.id) await wait(d.connect ? 10 : 1000);
        }
        }); still(); void measure();
      } catch (e) { if (mine(seat.task) === t) await release(t); else await away(t, true); throw e; }
      finally { t.calls--; t.last = Date.now(); }
    },
    /** Nobody ends this agent's turn for so many minutes, for a test that is worth nothing when it is cut short. One agent at a time; 0 ends it. Says until when. */
    book(task: number, minutes: number): number {
      const t = mine(task); if (!t?.id) throw new Error(why.get(task) ?? 'Call open_studio first.'); const now = Date.now(); if (minutes <= 0) { t.booked = undefined; next(); d.changed(); return 0; }
      const other = using.find((o) => o !== t && booked(o)); if (other) throw new Error(`Another agent has booked its window until ${clock(other.booked!)}, and only one can at a time. Do your short tests first, and book after that.`);
      if (!booked(t) && !waiting.length && !crowd) t.bookedFrom = undefined; t.bookedFrom ??= now; const until = Math.min(now + Math.min(minutes, BOOK) * 60_000, t.bookedFrom + BOOK_ALL * 60_000);
      if (until - now < 60_000) throw new Error(`Your window has been booked for ${BOOK_ALL} minutes, and other agents are waiting. Finish with what you have.`); t.booked = until; next(); d.changed(); return until;
    },
    /** This agent has a window, also between two runs. */ holds: (task: number) => { const t = mine(task); return !!t?.id && t.window!.alive(); },
    async call(task: number, name: string, args: object, ms?: number) {
      const t = mine(task); if (!t?.id) throw new Error(why.get(task) ?? 'Call open_studio first.');
      if (!t.window!.alive()) { void release(t); throw new Error('The Studio window was closed. Call open_studio if you still need it.'); }
      if (t.starting) throw new Error('The test with several players is still starting.');
      /** Studio sometimes loses its connection for a few seconds, while the game in it runs on. Nothing arrived then, so the same is asked again once it is back. */
      const send = async (id: string) => {
        for (const end = Date.now() + (d.backMs ?? 30_000); ;) {
          try { return await t.link!.call(name, { ...args, studio_id: id }, ms); } catch (e: any) { if (!NOT_THERE.test(e?.message) || mine(task) !== t || !t.window!.alive()) throw e; }
          for (;;) { await wait(d.connect ? 10 : 1000); if (mine(task) !== t) throw new Error(why.get(task) ?? 'Studio was closed.'); if (Date.now() > end || !t.window!.alive()) throw new Error('Studio lost its connection and did not get it back. Call open_studio again.');
            const said = await t.link!.call('list_roblox_studios', {}, 15_000).catch(() => []); if (said.some((x) => x.type === 'text' && x.text.includes(id))) break; }
        }
      }, side = (args as { datamodel_type?: string }).datamodel_type;
      // A key or click that is under way while another Studio window closes is never answered, but everything after it works. So nobody waits a minute for it.
      const hands = name === 'user_mouse_input' || name === 'user_keyboard_input'; if (hands) ms ??= inputTime((args as any).actions);
      const go = async (): Promise<Content[]> => {
        if (!t.many) return send(t.id!); const { server, players, at } = t.many;
        if (name === 'start_stop_play') { const m = t.many; t.many = undefined; await finish(t.link, t.window, m); t.extra = 0; next(); return [{ type: 'text', text: 'The test with several players is over, and their windows are closed.' }]; }
        if (name === 'get_console_output') { const all: Content[] = []; for (const [who, id] of [['Server', server], ...players.map((p, i) => [`Player${i + 1}`, p])]) if (id) all.push({ type: 'text', text: `--- ${who}` }, ...await send(id)); return all; }
        if (side !== 'Server' && side !== 'Edit' && !players[at]) throw new Error(`Player${at + 1} has left the game. Choose another with studio_player, or let them come back with studio_rejoin.`);
        return send(side === 'Server' ? server : side === 'Edit' ? t.id! : players[at]);
      };
      // Roblox's own player list lies over the game and takes clicks meant for it. It is in no picture, so an agent could not even see why nothing happens.
      const click = name === 'user_mouse_input' && (!t.many || t.many.players[t.many.at]) ? () => t.link!.call('execute_luau', { datamodel_type: 'Client', code: LIST_AWAY, timeout: 5, studio_id: t.many ? t.many.players[t.many.at] : t.id! }, 8_000).then(() => {}, () => {}) : null;
      t.calls++; try { await click?.(); const r = await go(); if (name === 'start_stop_play') t.playing = (args as { is_start?: boolean }).is_start === true; return r; } catch (e: any) { if (mine(task) !== t) throw new Error(why.get(task) ?? 'Studio was closed.'); if (hands && /timed out/i.test(e?.message ?? '')) throw new Error(LOST); throw e; } finally { t.calls--; t.last = Date.now(); }
    },
    /** Plays with several players at once, each in a window of its own. Waits until there is room for all of them. Ends like any other test. */
    async together(task: number, players: number, onWait?: (why: string) => void) {
      if (shut) throw new Error(shut);
      if (read && mine(task)?.id) await measure();
      const t = mine(task); if (!t?.id) throw new Error(why.get(task) ?? 'Call open_studio first.'); if (t.many || t.starting) throw new Error('A test with several players is running already.');
      const more = players + 1, gb = () => Math.ceil(more * sizes.of(which(t), true).gb + SPARE_GB), tell = 'and say in your summary what you could not test.', same = t.id, here = () => { if (mine(task) !== t || t.id !== same) throw new Error(why.get(task) ?? 'Studio was closed.'); if (!t.window!.alive()) { void release(t); throw new Error('The Studio window was closed. Call open_studio if you still need it.'); } };
      /** Why it cannot start yet. What waiting would never change is an error. */
      const short = () => {
        if (more + 1 > allowed()) throw new Error(`The owner allows ${allowed()} Studio ${allowed() === 1 ? 'window' : 'windows'} at the same time, and a test with ${players} players needs ${more + 1}: yours, one for the server and one for each player. Test with ${allowed() > 3 ? `${allowed() - 2} players` : 'one player'}, ${tell}`);
        if (open() + more > allowed()) return `a test with ${players} players needs ${more + 1} of the ${allowed()} windows the owner allows, and other agents are using some`;
        if (room() >= gb()) return ''; if (using.length > 1) return 'this PC is short of free memory for that many windows until other agents are done';
        throw new Error(`This PC does not have enough free memory for ${more} more Studio windows now: ${Math.max(0, Math.floor(room()))} GB are free, and this needs ${gb()}. No other agent has Studio open, so waiting does not help. Test with one player, ${tell}`);
      };
      const first = short(); // before anybody's place in line changes
      if (first && crowd && blocked()) throw new Error(`Another agent has booked its window until ${clock(blocked()!.booked!)}, and one more already waits for room for a test with several players. Test with one player for now, and try this again after that.`);
      if (crowd && !blocked() && booked(t)) throw new Error('Another agent waits for room for a test with several players. Finish what you booked your window for first.');
      if (crowd && !blocked()) { const e = 'Another agent waits for room for a test with several players, so your window was closed to let it start. Your turn comes next: call open_studio, which waits for it, and then studio_play_together again.'; void release(t, e); throw new Error(e); }
      if (first) {
        crowd = t; needs = { windows: more + 1, gb: gb() }; t.calls++; const by = blocked(); onWait?.(by ? `another agent has booked its window until ${clock(by.booked!)}` : first); next(); d.changed();
        try { while (short()) { await wait(d.connect ? 10 : 1000); here(); if (shut) throw new Error(shut); } t.extra = more; t.since = Date.now(); } finally { crowd = null; t.calls--; t.last = Date.now(); next(); d.changed(); }
      }
      const { link, window, id } = t, still = () => { if (mine(task) !== t || t.id !== id) throw new Error(why.get(task) ?? 'Studio was closed.'); }; t.calls++; t.starting = true; t.extra = players + 1;
      try { const many = await begin(link!, window!, id, players, still, (pid) => { if (!d.start) keepBehind(pid); }, d.openMs ? d.openMs * 2 : undefined, d.connect ? 5 : undefined); try { still(); } catch (e) { await finish(link, window, many); throw e; } t.many = many; } finally { t.starting = false; if (!t.many) t.extra = 0; t.calls--; t.last = Date.now(); }
    },
    /** One of several players leaves the game, or comes back. */
    async rejoin(task: number, n: number, back: boolean) {
      const t = mine(task), m = t?.many; if (!t?.id || !m) throw new Error('Only one player is playing. Call studio_play_together first.'); if (n < 1 || n > m.players.length) throw new Error(`There are ${m.players.length} players.`); if (t.starting) throw new Error('Wait until the last change of players is done.');
      const still = () => { if (mine(task) !== t || t.many !== m) throw new Error(why.get(task) ?? 'Studio was closed.'); }; t.calls++; t.starting = true;
      try { if (!back) { await goAway(t.link!, m, n - 1, d.connect ? 1000 : undefined, d.connect ? 5 : undefined); return null; } const got = await comeBack(t.link!, t.window!, m, n - 1, still, (pid) => { if (!d.start) keepBehind(pid); }, d.connect ? 1000 : undefined, d.connect ? 5 : undefined); m.at = n - 1; return got; } finally { t.starting = false; t.calls--; t.last = Date.now(); }
    },
    /** Where the Studio that opens the copies is installed. */
    folder: () => d.folder ?? (d.start ? null : studioFolder()),
    /** Tells an agent's open window apart from every other, or null when there is none. */
    window: (task: number) => { const t = mine(task); return t?.id && t.window?.alive() && (!t.version || t.version === version()) ? `${t.id} ${t.file}` : null; },
    /** Whose window is used: 1 for the first player. */
    player(task: number, n: number) { const m = mine(task)?.many; if (!m) throw new Error('Only one player is playing. Call studio_play_together first.'); if (n < 1 || n > m.players.length) throw new Error(`There are ${m.players.length} players.`); m.at = n - 1; },
    /** How many players play in this agent's window. */ players: (task: number) => mine(task)?.many?.players.length ?? 1,
    /** What to put back in this agent's window before it closes, however it closes. */
    parting(task: number, code: string) { const t = mine(task); if (t) t.parting = code; },
    /** The agent is done with Studio, or stopped altogether. */
    async leave(task: number) {
      for (let i = waiting.length; i--;) if (waiting[i].task === task) { waiting.splice(i, 1)[0].no(new Error('Stopped')); d.changed(); }
      const t = using.find((x) => x.task === task); if (t) await release(t);
    },
    /** Before an update: whoever waits for a window, or has one that is still opening, is told why there is none, and nobody gets a new one. Open windows stay until their agents are done. Nothing said opens them again. */
    hold(reason = '') {
      shut = reason; if (!shut) { next(); return d.changed(); }
      for (const w of waiting.splice(0)) w.no(new Error(shut)); for (const t of [...using]) if (!t.over && !t.id) void release(t, shut, true); d.changed();
    },
    /** Whether the owner keeps this agent out of Studio. */ barred: (task: number) => barred.has(task),
    /** A new run of an agent may use Studio again, whatever happened in the one before. */
    fresh(task: number) { barred.delete(task); why.delete(task); broke.delete(task); again.delete(task); },
    /** The owner closes one agent's window, or all of them. Those agents finish without it. */
    free(task?: number) { for (const t of using.filter((x) => !x.over && (task === undefined || x.task === task))) { barred.add(t.task); void release(t, 'The owner took Studio back. Finish without it, and say in your summary what you could not test.', true); } },
    async shutdown() { clearInterval(watch); clearInterval(crashes); reader?.stop(); for (const w of waiting.splice(0)) w.no(new Error('Stopped')); await Promise.all(using.map((t) => release(t, 'Stopped', true))); },
  };
}
export type Desk = ReturnType<typeof studioDesk>;
/** Opens a place from Roblox for editing, the way Roblox documents it (create.roblox.com/docs/studio/cli). */
export const editOnline = (p: { universe: number; place: number }) => ['--task', 'EditPlace', '--placeId', String(p.place), '--universeId', String(p.universe)];
export const openOnline = (p: { universe: number; place: number }) => openWith(editOnline(p), 'Open the place from Roblox instead.');
/** Opens a place on this PC and runs a script in it first, in the same documented way. */
const prepared = (place: string, script: string) => ['--task', 'RunScript', '--localPlaceFile', place, '--runScriptFile', script];
export const openPrepared = (place: string, script: string) => openWith(prepared(place, script));
const openWith = (args: string[], instead = '') => new Promise<void>((ok, no) => {
  const folder = studioFolder(); if (!folder) return no(new Error(`Roblox Studio was not found on this PC. ${instead}`.trim()));
  const s = spawn(join(folder, 'RobloxStudioBeta.exe'), args, { detached: true, stdio: 'ignore', env: cleanEnv() as NodeJS.ProcessEnv }); s.once('error', () => no(new Error('Studio could not be started'))); s.once('spawn', () => { s.unref(); ok(); });
});
export const deskFile = (dataDir: string, task: number) => join(dataDir, 'builds', `agent-test-${task}-${Math.random().toString(36).slice(2, 8)}.rbxlx`);
