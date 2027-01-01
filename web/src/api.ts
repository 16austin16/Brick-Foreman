import { useCallback, useEffect, useRef, useState } from 'react';
import type { DeskState } from '../../server/desk.ts';
import type { ShareInfo } from '../../server/share.ts';
import type { Game, Question, Review as Row, Task } from '../../server/db.ts';
/** asked: what a friend wanted changed before this version. */
export type Review = Row & { asked?: string };
export type { Game, Question, Task };
export type { SellRow } from '../../server/engine.ts';
export type { Trends, TrendGame, Chart, History } from '../../server/trends.ts';
export type LiveTask = Task & { /** What the one doing it is called. */ agent: string; busy: boolean; since: number | null };
export interface Message { id: number; role: 'user' | 'assistant' | 'app'; text: string; /** JSON list of the names of pasted pictures. */ pictures: string; /** 1: made for the game's Roblox page. */ page: number | null; created: number }
export interface State { /** The AI on this PC is on and can take scripting. */ onPc?: boolean; /** A friend's game whose chat stays with them. */ noChat?: boolean; /** The owner paused the agents of every game; so many still finish a step. */ allPaused: { finishing: number } | null; game: Game; /** What runs the orchestrator now, also while the other account stands in. */ leadOn: { provider: Provider; model: string }; leadBusy: boolean; /** Messages of the owner the orchestrator did not get to read, while it is not working. */ unread: number; leadSince: number | null; leadText: string; /** What the orchestrator does right now, when it uses a tool. */ leadLine: { text: string; since: number } | null; maxAgents: number; idle: { key: string; name: string; about: string; runsOn: string }[]; now: number; /** Accounts whose usage is used up. */ paused: { /** The API key does the work meanwhile. */ key?: true; /** It is about the API key itself, not a plan. */ money?: true; provider: 'claude' | 'codex'; until: number; sure: boolean; only?: string; /** The owner's own percentage. */ at?: number; /** The rest is kept for pictures. */ pictures?: true; /** The other account does the work until then. */ /** Agents set to wait for it. */ stay?: string[]; by?: 'claude' | 'codex' }[]; studio: DeskState; messages: Message[]; tasks: LiveTask[]; reviews: Review[]; /** Versions that wait for the owner and changed the same files as another one that waits. */ together: { review: number; title: string; files: string[] }[]; questions: Question[]; decisions: { id: number; text: string }[]; /** The last clean-up of those, while it can be put back. */ cleaned: { id: number; at: number; changes: number } | null }
import type { Provider } from '../../server/settings.ts';
export type { Reminder } from '../../server/reminders.ts';
export type { RulePlan } from '../../server/rules.ts';
export interface AgentEvent { id: number; kind: string; text: string; image: string | null; created: number }
export interface World { placed: { name: string; model: string; cf: number[]; scale: number; change: 'new' | 'moved' | ''; path: string | null }[]; gone: string[]; parts: { cf: number[]; size: number[]; color: number[]; see: number }[] }
export interface ReviewFile { status: string; path: string; diff: string | null; /** What changed in it is fetched when it is opened. */ ask?: boolean }
/** A friend's game that is open, only to look at. */
export interface Visit { friend: number; /** What the friend is called. */ name: string; game: number; gameName: string; place: number | null }

/** Takes the place of the app while the tour shows an example game (sample.ts), or while a friend's game is open (theirs.ts). */
export interface Example { answer(path: string, body?: unknown): Promise<unknown>; /** The picture or model that stands for a file of the app. */ file(path: string): string | undefined; friend?: Visit; /** Where the pictures beside a model come from, when it is not the owner's. */ beside?(url: string): ((name: string) => string | null) | undefined }
let shown: Example | null = null;
export const setExample = (x: Example | null) => { shown = x; };
/** The tour shows its example, and not a friend's game. */
export const exampleOn = () => !!shown && !shown.friend;
/** The friend whose game is open, if one is. */
export const looking = () => shown?.friend ?? null;
export const besideOf = (url: string) => shown?.beside?.(url);
/** Where a picture is loaded from. */
export const pic = (path: string) => shown?.file(path) ?? path;
/** The same for a 3D model. The example does not have all of them. */
export const glbOf = (path: string) => shown ? shown.file(path) : path;
export const api = <T = any>(path: string, body?: unknown): Promise<T> => shown ? shown.answer(path, body) as Promise<T> : realApi<T>(path, body);
export async function realApi<T = any>(path: string, body?: unknown): Promise<T> {
  let r: Response;
  try { r = await fetch(`/api${path}`, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
  catch { throw new Error('The app is not responding. Close it and open it again.'); }
  const v = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(v.error ?? `Error ${r.status}`);
  return v;
}

/** Sends one picture as it is, and gets back the name it is kept under. */
export async function sendPicture(game: number, file: Blob): Promise<string> {
  if (shown) await shown.answer(`/games/${game}/pictures`, {});
  const r = await fetch(`/api/games/${game}/pictures`, { method: 'POST', headers: { 'Content-Type': file.type }, body: file }).catch(() => { throw new Error('The app is not responding. Close it and open it again.'); });
  const v = await r.json().catch(() => ({})); if (!r.ok) throw new Error(v.error ?? `Error ${r.status}`); return v.name;
}

export type { Settings, Provider, Who, Ai, Kind, Model, Modeling } from '../../server/settings.ts';
export type { ProgramInfo, Tool } from '../../server/programs.ts';
export type { RobloxPage, Art, Owners, Store, ForSale } from '../../server/roblox.ts';
export type { Parcel, Person, PublicPage, Sending, Shared, Shares } from '../../server/uploads.ts';
export type { Look, Progress, SessionInfo } from '../../server/importing.ts';
export type { SavedModel } from '../../server/models.ts';
export type { GameItem } from '../../server/engine.ts';
export type { Style } from '../../server/styles.ts';
export type { PlanLimit, Usage, UsageRow } from '../../server/usage.ts';
export type { Part, TokenRow, TokenUse } from '../../server/tokens.ts';
export type { CreditInfo, KeyUse } from '../../server/credit.ts';
export type { Study } from '../../server/engine.ts';
export type { ClaudeInfo } from '../../server/claude.ts';
export interface Account { state: 'checking' | 'in' | 'out' | 'signing-in' | 'unfinished' | 'missing' | 'installing'; percent: number | null; error: string }

/** What the server tells the page about. */
const KINDS = ['auth', 'roblox', 'settings', 'usage', 'credit', 'tokens', 'library', 'import', 'shares', 'studio', 'programs', 'poweroff', 'updating', 'backups', 'admin', 'change', 'event', 'delta', 'reminders', 'phone', 'friends', 'local'] as const;
type Listener = (kind: typeof KINDS[number] | 'open' | 'lost', v: any) => void;
const listeners = new Set<Listener>();
let source: EventSource | null = null;
export function useStream(fn: Listener) {
  const ref = useRef(fn); ref.current = fn;
  useEffect(() => {
    const l: Listener = (k, v) => ref.current(k, v); listeners.add(l);
    if (!source) {
      source = new EventSource('/api/stream');
      const send = (k: any, v: any) => listeners.forEach((x) => x(k, v));
      for (const k of KINDS) source.addEventListener(k, (e) => send(k, JSON.parse((e as MessageEvent).data)));
      source.onopen = () => send('open', null); source.onerror = () => send('lost', null);
    }
    return () => { listeners.delete(l); };
  }, []);
}

/** Loads something and loads it again when asked, never two requests at once. */
export function useLoad<T>(load: (() => Promise<T>) | null, key: unknown) {
  const [data, set] = useState<T | null>(null), [error, setError] = useState('');
  const st = useRef({ busy: false, again: false, key }), fn = useRef(load); fn.current = load;
  const reload = useCallback(async () => {
    if (!fn.current) return;
    if (st.current.busy) { st.current.again = true; return; }
    st.current.busy = true;
    const k = st.current.key;
    try { const v = await fn.current(); if (k === st.current.key) { set(v); setError(''); } } catch (e: any) { if (k === st.current.key) setError(e.message); }
    st.current.busy = false;
    if (st.current.again) { st.current.again = false; reload(); }
  }, []);
  useEffect(() => { st.current.key = key; set(null); setError(''); reload(); }, [key, reload]);
  return { data, error, reload };
}
export const num = (n: number) => n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}K` : n.toLocaleString();
export const span = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${Math.floor(s / 3600)}h ${Math.floor(s / 60) % 60}m`; };
export const ROLE: Record<string, string> = { scripter: 'Scripter', modeler: 'Modeler' };
/** What to call a task's state, also while something is busy with it. */
/** An agent that uses Studio, or stands in line for it, says so. */
export const deskOf = (s: State, id: number) => s.studio.using.some((u) => u.task === id) ? { dot: 'running', text: 'Using Studio' } : s.studio.waiting.some((w) => w.task === id) ? { dot: 'waiting', text: 'Waiting for Studio' } : null;
/** Somebody who plays the game hands nothing in, so it has nothing that was "already done". */
export const endOf = (t: LiveTask) => t.plays && t.status === 'unneeded' ? 'Finished playing' : STATUS[t.status];
export const statusOf = (t: LiveTask) => t.plays && (t.status === 'unneeded' || t.busy) ? t.busy ? 'Playing' : endOf(t) : shown?.friend && t.status === 'waiting' && !t.busy ? 'Waiting for an answer' : STATUS[t.busy && t.status !== 'checking' ? 'running' : t.status];
export const STATUS: Record<string, string> = { queued: 'Up next', running: 'Working', checking: 'Being checked', waiting: 'Needs your answer', review: 'Ready for review', approved: 'Approved', undone: 'Undone', denied: 'Denied', unneeded: 'Already done', stopped: 'Stopped', failed: 'Hit a problem' };
export type { ShareInfo };
export type { Updating } from '../../server/updating.ts';
export type { Release, Releases } from '../../server/releases.ts';
export type { PowerOff } from '../../server/poweroff.ts';
export type { PhoneInfo } from '../../server/phone.ts';
