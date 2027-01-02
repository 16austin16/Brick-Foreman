import type { Config } from './config.ts';
import type { Db, Role } from './db.ts';
import { slug } from './slug.ts';
import { checkFolder } from './localfolder.ts';
import { cleanCredit, NO_CREDIT, type Credit } from './credit.ts';
import { ALLOWANCES, cleanShares, NO_SHARES, type Shares } from './planshare.ts';

/** In the order in which they stand in for each other. */
export const PROVIDERS = ['claude', 'codex', 'gemini'] as const;
export type Provider = (typeof PROVIDERS)[number];
/** What a run goes on: one of the plans, or the model on this PC. */
export type Host = Provider | 'local';
/** The model on this PC, for agents that write code. */
export interface LocalSet { on: boolean; /** It takes the coding from this percentage of a plan on; 0: always, 100: when nothing is left. */ from: number; /** How many agents may work with it at the same time. */ count: number; /** Where llama.cpp and the models are. */ folder: string; /** The model's file in there; '': the first one. */ model: string }
export const NO_LOCAL: LocalSet = { on: false, from: 70, count: 1, folder: '', model: '' };
export function cleanLocal(l: LocalSet): LocalSet {
  if (!Number.isInteger(l.from) || l.from < 0 || l.from > 100) throw new Error('Choose a percentage between 0 and 100'); if (l.count !== 1 && l.count !== 2) throw new Error('Choose one or two');
  if (typeof l.folder !== 'string' || typeof l.model !== 'string' || l.model.length > 300 || /(^|[\\/])\.\.([\\/]|$)|^[\\/]|:/.test(l.model) || (l.model && !/\.gguf$/i.test(l.model))) throw new Error('Unknown model');
  return { on: l.on === true, from: l.from, count: l.count, folder: checkFolder(l.folder.trim()), model: l.model };
}
/** The program 3D models are made in. */
export type Modeling = 'vertex-forge' | 'blender';
export const MODELING_NAMES: Record<Modeling, string> = { 'vertex-forge': 'Vertex Forge', blender: 'Blender' };
export type Who = 'orchestrator' | 'scripter' | 'modeler' | 'reviewer';
/** effort '' leaves the thinking time to the model's own default. */
export interface Ai { provider: Provider; model: string; effort: string; /** Waits until its own plan is back instead of going on with the other account. */ stay?: boolean }
/** A kind of agent the owner (or the orchestrator for them) added: a Scripter or Modeler with its own speciality and model. */
export interface Kind extends Ai { id: string; name: string; role: Role; about: string; /** How many of them may work at the same time. */ count: number; /** Its work always goes to the model on this PC. The Scripter's account does what that cannot do. */ pc?: boolean; /** It plays the game as somebody who knows nothing about it (server/player.ts). */ blind?: boolean }
export interface Settings { local: LocalSet; /** The API key beside the plan, and its monthly amount. */ credit: Credit; maxAgents: number; /** Studio windows agents may have open at the same time; 0: as many as fit in this PC's memory. */ maxStudios: number; /** Approved models go into the owner's connected place without a click, which uploads them to their Roblox account. Off until the owner turns it on. */ addModels: boolean; /** From this percentage of a plan on, nothing of it is used any more until it resets; 0: use all of it. */ stopAt: Record<Provider, number>; /** How much of each plan this app may use itself, whatever else the owner uses it for (server/planshare.ts). */ share: Shares; /** So many percent of the ChatGPT plan are only for making pictures: agents stop that much earlier. 0: none. */ paintKeep: number; crew: Kind[]; ai: Record<Who, Ai>; review: boolean; /** Agents may try their work in Roblox Studio. */ studio: boolean; /** Agents may use free models and sounds from the Creator Store. */ store: boolean; /** Agents that write code keep their summaries short. */ brief: boolean; /** When the plan of one account is used up, the other one goes on until it is back. */ switchOver: boolean; /** Agents may make pictures with OpenAI's image model, on the ChatGPT plan. */ paint: boolean; modeling: Modeling; /** Where the owner said a program is. */ folders: Partial<Record<Modeling, string>>; setupDone: boolean; /** The tour of the pages was finished or skipped. It opens by itself until then. */ tourSeen: boolean }
export interface Model { id: string; name: string; about: string; efforts: string[] }
export const MAX_AGENTS = 20, MAX_KINDS = 20;
export const PROVIDER_NAMES: Record<Provider, string> = { claude: 'Claude Code', codex: 'Codex', gemini: 'Gemini' };
const WHO = ['orchestrator', 'scripter', 'modeler', 'reviewer'] as const;
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
/** Shown until Claude Code has said which models the account really has. */
export const CLAUDE_MODELS: Model[] = [['claude-opus-5-6', 'Opus 5.6'], ['claude-fable-5-2', 'Fable 5.2'], ['claude-sonnet-5-6', 'Sonnet 5.6'], ['claude-haiku-5-5', 'Haiku 5.5']].map(([id, name]) => ({ id, name, about: '', efforts: EFFORTS }));
const OLD_NAMES: Record<string, string> = { opus: 'claude-opus-5-6', sonnet: 'claude-sonnet-5-6', haiku: 'claude-haiku-5-5' };
/** Work marked as careful gets at least extra high, and more if the owner chose more. */
export const atLeastXhigh = (effort: string) => effort === 'max' || effort === 'ultra' ? effort : 'xhigh';

function cleanAi({ provider, model, effort = '', stay }: Ai): Ai {
  if (!(provider in PROVIDER_NAMES) || typeof model !== 'string' || !/^[\w.:-]{0,80}$/.test(model) || (provider === 'claude' && !model)) throw new Error('Unknown model');
  if (typeof effort !== 'string' || !/^[a-z]{0,12}$/.test(effort) || (provider === 'claude' && effort && !EFFORTS.includes(effort))) throw new Error('Unknown thinking time');
  return { provider, model, effort, ...(stay === true ? { stay } : {}) };
}
function cleanKind(k: Kind): Kind {
  const name = String(k.name ?? '').trim(), about = String(k.about ?? '').trim();
  if (!name || name.length > 40 || !slug(name)) throw new Error('Give the agent a name of up to 40 letters');
  if (about.length > 1000) throw new Error('Keep what it makes under 1000 letters');
  if (k.role !== 'modeler' && k.role !== 'scripter') throw new Error('Choose whether it makes models or writes code');
  if (!Number.isInteger(k.count) || k.count < 1 || k.count > MAX_AGENTS) throw new Error(`Choose between 1 and ${MAX_AGENTS} of them`);
  if (k.pc === true && k.role !== 'scripter') throw new Error('The AI on this PC only writes code');
  if (k.blind === true && (k.role !== 'scripter' || k.pc === true)) throw new Error(k.pc === true ? 'The AI on this PC cannot play the game' : 'Only an agent that does not make models can play the game');
  return { id: k.id, name, about, role: k.role, count: k.pc === true ? Math.min(k.count, 2) : k.count, ...cleanAi(k), ...(k.pc === true ? { pc: true } : {}), ...(k.blind === true ? { blind: true } : {}) };
}

/** From this percentage of a plan on, agents and the orchestrator leave it alone. 0: they use all of it. */
export function agentsStopAt(s: Settings, p: Provider): number { const keep = p === 'codex' && s.paint ? s.paintKeep : 0; return keep ? Math.max(1, (s.stopAt.codex || 100) - keep) : s.stopAt[p]; }
/** What the owner chose in the app. config.json only gives the starting values. */
export function openSettings(db: Db, cfg: Config) {
  const first = (provider: Provider) => Object.fromEntries(WHO.map((w) => [w, { provider, model: provider === 'claude' ? cfg.models[w] : '', effort: cfg.efforts[w] ?? '' }])) as Settings['ai'];
  const row = db.get<{ value: string }>(`SELECT value FROM settings WHERE key='app'`), saved = row ? JSON.parse(row.value) : {}, start = first('claude');
  const ai = { ...start };
  for (const w of WHO) {
    const a = saved.ai?.[w]; if (!a) continue;
    // Saved before thinking time could be chosen. The Modeler's old starting model was too weak for good models, so it gets the new one.
    if (a.effort === undefined && w === 'modeler' && a.provider === 'claude' && a.model === 'sonnet') continue;
    ai[w] = { provider: a.provider, model: a.provider === 'claude' ? OLD_NAMES[a.model] ?? a.model : a.model, effort: a.effort ?? '', ...(a.stay ? { stay: true } : {}) };
  }
  let now: Settings = { local: { ...NO_LOCAL, ...saved.local }, credit: { ...NO_CREDIT, ...saved.credit }, maxAgents: saved.maxAgents ?? cfg.maxAgents, maxStudios: saved.maxStudios ?? 0, addModels: saved.addModels === true, stopAt: { claude: saved.stopAt?.claude ?? 0, codex: saved.stopAt?.codex ?? 0, gemini: saved.stopAt?.gemini ?? 0 }, share: { ...NO_SHARES, ...saved.share }, paintKeep: saved.paintKeep ?? 0, crew: saved.crew ?? [], ai, review: saved.review ?? cfg.review, studio: saved.studio ?? true, store: saved.store ?? false, brief: saved.brief ?? true, switchOver: saved.switchOver ?? true, paint: saved.paint ?? true, modeling: saved.modeling === 'blender' ? 'blender' : 'vertex-forge', folders: saved.folders ?? {}, setupDone: saved.setupDone ?? false, tourSeen: saved.tourSeen === true };
  return {
    get: () => now, first,
    set(p: Partial<Settings>) {
      const next = { ...now, ...p, ai: { ...now.ai, ...p.ai }, stopAt: { ...now.stopAt, ...p.stopAt }, share: cleanShares(Object.fromEntries(ALLOWANCES.map((a) => [a, { ...now.share[a], ...p.share?.[a] }])) as Shares), credit: cleanCredit({ ...now.credit, ...p.credit }), local: cleanLocal({ ...now.local, ...p.local }) };
      if (!Number.isInteger(next.maxAgents) || next.maxAgents < 1 || next.maxAgents > MAX_AGENTS) throw new Error(`Choose between 1 and ${MAX_AGENTS} agents`);
      if (!Number.isInteger(next.maxStudios) || next.maxStudios < 0 || next.maxStudios > MAX_AGENTS) throw new Error(`Choose between 1 and ${MAX_AGENTS} Studio windows`);
      const stopAt = { claude: next.stopAt.claude, codex: next.stopAt.codex, gemini: next.stopAt.gemini }; if (Object.values(stopAt).some((n) => !Number.isInteger(n) || n < 0 || n > 99)) throw new Error('Choose a percentage between 1 and 99');
      if (!Number.isInteger(next.paintKeep) || next.paintKeep < 0 || next.paintKeep > 90) throw new Error('Keep between 0 and 90 percent for pictures');
      if (!Object.hasOwn(MODELING_NAMES, next.modeling)) throw new Error('Unknown program');
      const clean = {} as Settings['ai'];
      for (const w of WHO) clean[w] = cleanAi(next.ai[w]);
      if (next.crew.length > MAX_KINDS) throw new Error(`There can be up to ${MAX_KINDS} kinds of agent. Remove one first.`);
      now = { local: next.local, credit: next.credit, maxAgents: next.maxAgents, maxStudios: next.maxStudios, addModels: !!next.addModels, stopAt, share: next.share, paintKeep: next.paintKeep, crew: next.crew.map(cleanKind), review: !!next.review, studio: !!next.studio, store: !!next.store, brief: !!next.brief, switchOver: !!next.switchOver, paint: !!next.paint, modeling: next.modeling, folders: next.folders, setupDone: !!next.setupDone, tourSeen: !!next.tourSeen, ai: clean };
      db.run(`INSERT INTO settings(key, value) VALUES('app', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, JSON.stringify(now));
      return now;
    },
    /** Adds a kind of agent, or changes the one with this id. */
    saveKind(k: Omit<Kind, 'id'> & { id?: string | null }): Kind {
      const id = k.id || slug(String(k.name ?? '')).toLowerCase(), old = now.crew.find((x) => x.id === id);
      if (k.id && !old) throw new Error('That agent was removed');
      const twin = (x: string) => x.toLowerCase() === String(k.name).trim().toLowerCase();
      if (!k.id && (old || (WHO as readonly string[]).includes(id)) || (WHO as readonly string[]).some(twin) || now.crew.some((x) => x.id !== id && twin(x.name))) throw new Error('There is already an agent with that name');
      const kind = cleanKind({ ...k, ...(k.pc ? { ...now.ai.scripter, stay: false } : {}), id }); this.set({ crew: old ? now.crew.map((x) => x.id === id ? kind : x) : [...now.crew, kind] }); return kind;
    },
  };
}
