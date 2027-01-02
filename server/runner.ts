import { shorterAnswer } from './shorter.ts';
import { createSdkMcpServer, query, tool, type EffortLevel, type McpServerConfig, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import type { ZodRawShape } from 'zod';
import type { Content } from './filetools.ts';
import type { Gate } from './gate.ts';
import type { Model } from './settings.ts';
import type { PlanLimit, Total } from './usage.ts';

export interface AppTool { name: string; description: string; schema: ZodRawShape; run: (args: any) => Promise<string | Content[]> | string }
export type AgentEvent =
  | { kind: 'session'; id: string } | { kind: 'delta'; text: string } | { kind: 'text'; text: string }
  | { kind: 'compacted' } // the older part of the conversation was replaced by a summary
  | { kind: 'read'; texts: string[] } // messages that arrived while it worked, and have now been handed over
  | { kind: 'tool'; name: string; input: any } | { kind: 'problem'; text: string } | { kind: 'image'; data: string; mime: string };
export interface RunOptions {
  /** Paid with the owner's API key although Claude runs on their plan. */ key?: boolean; /** Dollars this run may cost at most. */ budget?: number;
  cwd: string; prompt: string; resume?: string; system: string; model: string; maxTurns: number; files: string[]; /** Tokens: a conversation that gets longer than this goes on from a summary of its older part. Every step reads all of it again, so this is most of what a long task costs. */ window?: number;
  tools: AppTool[]; mcp?: Record<string, McpServerConfig>; gate: Gate; hidden?: string[]; effort?: string; onEvent: (e: AgentEvent) => void; /** Anything at all came from it, also what is no event, such as thinking. */ alive?: () => void;
  /** What it has to know word for word when the older part of its conversation became a summary. */ afterSummary?: () => string;
  /** What to tell it when few steps are left, once in good time and once right before the end. Nothing is said when this gives nothing. */
  nearEnd?: (left: number, last: boolean) => string;
}
export interface RunResult { ok: boolean; stopped: boolean; error?: string; /** The conversation to go on with is gone: Claude Code clears away old ones by itself. */ lost?: boolean; /** Of the whole session, earlier runs included. */ used?: Total; /** It ended because the plan's usage is used up. */ limit?: Limit; undelivered: string[] }
/** When it is back, if they said so, and the one kind of model it is about. */
export interface Limit { resets: number | null; only?: Family | Side; /** It was the API key: at the owner's own amount, or with nothing left on it. */ key?: 'amount' | 'empty'; /** It was the model on this PC: it did not start, got stuck on this task, or the owner turned it off. */ local?: 'down' | 'task' | 'off' }
type Family = 'opus' | 'sonnet' | 'fable';
/** Google's plan has two allowances: one for its own models, one for those of others. */
export type Side = 'gemini' | 'claude';
export const side = (s: string): Side => /claude|gpt/i.test(s) ? 'claude' : 'gemini';
/** Whether a limit for only some models is about this one. */
export const fits = (p: { provider: string; only?: string }, model: string) => !p.only || (p.provider === 'gemini' ? side(model) === p.only : model.toLowerCase().includes(p.only));
export const family = (s: string) => /opus|sonnet|fable/i.exec(s)?.[0].toLowerCase() as Family | undefined;
export const USED_UP = /(?:hit|reached) your [\w ,-]{0,40}limit|usage limit (?:has been )?(?:reached|exceeded)|out of (?:extra )?usage/i;
/** Nothing is left on the API key. */
export const EMPTY = /credit balance (?:is )?too low/i, OVER_BUDGET = 'Reached the amount set for the API key.';
export const GONE = /no conversation found|no rollout found/i;
export interface RunHandle { /** What the whole session has cost so far, while it runs. Null: not known. */ cost?(): Promise<number | null>; /** The same in tokens, for a plan that names no price. */ used?(): Total | undefined; push(text: string): boolean; stop(): void; done: Promise<RunResult> }
export type Runner = (o: RunOptions) => RunHandle;

export const OUT_OF_STEPS = 'Reached the step limit for one run.';
/** Says when to warn: with 25 and with 8 steps left, earlier in proportion for short runs. `per` is how many counted things make one step. */
export function stepWarnings(max: number, say: RunOptions['nearEnd'], per = 1) {
  const soon = Math.min(25, Math.floor(max / 4)), last = Math.min(8, Math.floor(max / 10)); let told = 0;
  return (used: number) => { const left = max * per - used, now = left <= last * per ? 2 : left <= soon * per ? 1 : 0; if (now <= told) return ''; told = now; return say?.(Math.max(left, 0), now === 2) ?? ''; };
}
export const SIGNED_OUT = 'You are not signed in to Claude.', SIGNED_OUT_CODEX = 'You are not signed in to Codex.', SIGNED_OUT_GEMINI = 'You are not signed in to Gemini.';

/** Agents get a clean environment: when the app is started from another Claude session, that session's settings must not leak in. */
export function cleanEnv() {
  const env: Record<string, string | undefined> = { ...process.env };
  for (const k of Object.keys(env)) if (/^(CLAUDE|MCP_|ANTHROPIC_)/.test(k) && k !== 'ANTHROPIC_API_KEY' && k !== 'CLAUDE_CONFIG_DIR') delete env[k];
  delete env.ELECTRON_RUN_AS_NODE;
  return env;
}
const totals = (cost: number, models: Record<string, { inputTokens: number; cacheReadInputTokens: number; cacheCreationInputTokens: number; outputTokens: number }>): Total =>
  Object.values(models ?? {}).reduce((t, m) => ({ cost, input: t.input + m.inputTokens + m.cacheReadInputTokens + m.cacheCreationInputTokens, cached: t.cached + m.cacheReadInputTokens, output: t.output + m.outputTokens }), { cost, input: 0, cached: 0, output: 0 });
const user = (text: string): SDKUserMessage => ({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null });

/** The Claude Code to run, and the environment it gets. Asked at every start, so a change of account counts from the next one. */
export type ClaudeProgram = (withKey?: boolean) => { exe: string | null; env: Record<string, string | undefined> };
const compacting = <T extends { env?: Record<string, string | undefined> }>(s: T, window?: number): T => window ? { ...s, env: { ...s.env, CLAUDE_CODE_AUTO_COMPACT_WINDOW: String(window) } } : s;
const started = (p: ClaudeProgram, withKey?: boolean) => { const { exe, env } = p(withKey); if (!exe) throw new Error(SIGNED_OUT); return { pathToClaudeCodeExecutable: exe, env }; };

/** The models this account can use, asked from Claude Code itself. Nothing is sent to a model. */
export async function claudeModels(program: ClaudeProgram): Promise<Model[]> {
  const abort = new AbortController(), late = setTimeout(() => abort.abort(), 30_000);
  try {
    const q = query({ prompt: (async function* (): AsyncGenerator<SDKUserMessage> { await new Promise<void>((ok) => abort.signal.addEventListener('abort', () => ok())); })(), options: { ...started(program), settingSources: [], tools: [], abortController: abort } });
    const seen = new Set<string>();
    return (await q.supportedModels()).flatMap((m: any) => { const id = m.resolvedModel ?? m.value; if (m.value === 'default' || seen.has(id)) return []; seen.add(id); return [{ id, name: m.displayName, about: m.description ?? '', efforts: m.supportedEffortLevels ?? [] }]; });
  } finally { clearTimeout(late); abort.abort(); }
}

/** How full the plan is, asked from Claude Code itself. Nothing is sent to a model. Null: no plan limits apply. */
type ModelLimit = { display_name: string; utilization: number | null; resets_at: string | null };
let known: ModelLimit[] = [];
/** An empty list says there are none; a missing one says nothing. */
export function singleModels(now: ModelLimit[] | undefined, at: number): ModelLimit[] { return known = now ?? known.filter((m) => m.resets_at && Date.parse(m.resets_at) > at); }
export async function claudeLimits(program: ClaudeProgram): Promise<PlanLimit[] | null> {
  const abort = new AbortController(); let late: NodeJS.Timeout | undefined;
  try {
    const q = query({ prompt: (async function* (): AsyncGenerator<SDKUserMessage> { await new Promise<void>((ok) => abort.signal.addEventListener('abort', () => ok())); })(), options: { ...started(program), settingSources: [], tools: [], abortController: abort } });
    const u = await Promise.race([q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true }), new Promise<never>((_, no) => { late = setTimeout(() => no(new Error('no answer')), 20_000); })]), l = u.rate_limits;
    if (!u.rate_limits_available) return null; if (!l) throw new Error('no answer');
    // Some answers come from Claude Code's memory and leave out the bars of single models, so those are remembered until they reset.
    const listed = (l as { limits?: { kind: string; percent: number; resets_at: string | null; scope?: { model?: { display_name?: string } | null } | null }[] }).limits?.flatMap((x) => x.kind === 'weekly_scoped' && x.scope?.model?.display_name ? [{ display_name: x.scope.model.display_name, utilization: x.percent, resets_at: x.resets_at }] : []);
    const single = singleModels(l.model_scoped?.length ? l.model_scoped : listed?.length ? listed : l.model_scoped, Date.now());
    return ([['Current 5 hours', l.five_hour], ['This week', l.seven_day], ['This week, Opus only', l.seven_day_opus], ['This week, Sonnet only', l.seven_day_sonnet], ...single.map((m) => [`This week, ${m.display_name} only`, m] as const)] as const)
      .flatMap(([name, w]) => w && w.utilization !== null ? [{ name, percent: w.utilization, resets: w.resets_at }] : []);
  } finally { clearTimeout(late); abort.abort(); }
}

const only = (s: string) => { const f = family(s); return f ? { only: f } : {}; };
export const claudeRunner = (program: ClaudeProgram): Runner => (o) => {
  const abort = new AbortController();
  const queue: string[] = [];
  let open = true, stopped = false, turnOver = false, wake = () => {}, used: Total | undefined, asking: ReturnType<typeof query> | undefined, refused: Limit | undefined;
  let answers = new Set<string>(), warn = stepWarnings(o.maxTurns, o.nearEnd); // a step is one answer of the model, however many tools it uses

  const hand = () => { const texts = queue.splice(0); o.onEvent({ kind: 'read', texts }); return texts.join('\n\n'); };
  /** What it hears after a tool call: new messages, and that few steps are left. */
  const tell = () => [warn(answers.size), queue.length ? `New message for you, sent while you were working:\n${hand()}` : ''].filter(Boolean).join('\n\n');
  // One message starts the turn. Messages that arrive meanwhile are handed over after the agent's next tool call
  // (the hook below); any still left when the turn ends start another turn.
  async function* input() {
    yield user(o.prompt);
    while (true) {
      while (open && !turnOver) await new Promise<void>((r) => { wake = r; });
      if (!open) return;
      turnOver = false;
      yield user(hand());
    }
  }

  const done = (async (): Promise<RunResult> => {
    let error: string | undefined, limited = false;
    try {
      const app = createSdkMcpServer({ name: 'app', tools: o.tools.map((t) => tool(t.name, t.description, t.schema, async (args) => {
        try { const r = await t.run(args); return { content: typeof r === 'string' ? [{ type: 'text' as const, text: r }] : r.map((c) => c.type === 'image' ? { type: 'image' as const, data: c.data, mimeType: c.mime } : c) }; }
        catch (e: any) { return { content: [{ type: 'text', text: String(e?.message ?? e) }], isError: true }; }
      }, { alwaysLoad: true })) });
      const q = asking = query({
        prompt: input(),
        options: {
          cwd: o.cwd, resume: o.resume, systemPrompt: o.system, model: o.model, effort: (o.effort || undefined) as EffortLevel | undefined, maxTurns: o.maxTurns, abortController: abort, ...compacting(started(program, o.key), o.window), ...(o.budget ? { maxBudgetUsd: o.budget } : {}),
          settingSources: [], strictMcpConfig: true, mcpServersDelivery: 'argv', /* older versions of Claude Code know no other way */ tools: o.files, disallowedTools: o.hidden, includePartialMessages: true, permissionMode: 'default',
          mcpServers: { ...o.mcp, app },
          canUseTool: async () => ({ behavior: 'deny', message: 'Not available.' }), // the hook below decides; this only catches gaps
          hooks: {
            PreToolUse: [{ hooks: [async (h) => {
              if (h.hook_event_name !== 'PreToolUse') return {};
              const v = stopped ? { allow: false as const, reason: 'Stopped by the owner.' } : o.gate(h.tool_name, (h.tool_input ?? {}) as Record<string, any>);
              return { hookSpecificOutput: v.allow
                ? { hookEventName: 'PreToolUse', permissionDecision: 'allow', ...(v.input ? { updatedInput: v.input } : {}) }
                : { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: v.reason } };
            }] }],
            PostToolUse: [{ hooks: [async (h) => {
              const text = tell(), less = h.hook_event_name === 'PostToolUse' && /^mcp__(?!app__)/.test(h.tool_name) ? shorterAnswer(h.tool_response) : undefined;
              return text || less ? { hookSpecificOutput: { hookEventName: 'PostToolUse' as const, ...(text ? { additionalContext: text } : {}), ...(less ? { updatedToolOutput: less } : {}) } } : {};
            }] }],
            ...(o.afterSummary ? { SessionStart: [{ hooks: [async (h) => { const text = h.hook_event_name === 'SessionStart' && h.source === 'compact' ? o.afterSummary!() : ''; return text ? { hookSpecificOutput: { hookEventName: 'SessionStart' as const, additionalContext: text } } : {}; }] }] } : {}),
            PostToolUseFailure: [{ hooks: [async () => { const text = tell(); return text ? { hookSpecificOutput: { hookEventName: 'PostToolUseFailure' as const, additionalContext: text } } : {}; }] }],
          },
        },
      });
      for await (const m of q) {
        o.alive?.();
        if (m.type === 'system' && m.subtype === 'init') {
          o.onEvent({ kind: 'session', id: m.session_id });
          for (const s of m.mcp_servers) if (s.status === 'failed') o.onEvent({ kind: 'problem', text: `Could not connect to ${s.name}` });
        } else if (m.type === 'rate_limit_event') {
          const i = m.rate_limit_info; if (i.status === 'rejected') refused = { resets: i.resetsAt ? i.resetsAt * 1000 : null, ...only(i.rateLimitType === 'seven_day_overage_included' ? o.model : i.rateLimitType ?? '') };
        } else if (m.type === 'system' && m.subtype === 'compact_boundary') { o.onEvent({ kind: 'compacted' });
        } else if (m.type === 'stream_event') {
          if (m.event.type === 'content_block_delta' && m.event.delta.type === 'text_delta') o.onEvent({ kind: 'delta', text: m.event.delta.text });
        } else if (m.type === 'assistant') {
          limited = m.error === 'rate_limit'; if (!m.error) refused = undefined; // extra usage may let it go on
          if (m.message.id) answers.add(m.message.id);
          for (const b of m.message.content) {
            if (b.type === 'text' && b.text.trim() && !m.error) o.onEvent({ kind: 'text', text: b.text });
            if (b.type === 'tool_use') o.onEvent({ kind: 'tool', name: b.name, input: b.input });
          }
        } else if (m.type === 'user' && Array.isArray(m.message.content)) {
          for (const b of m.message.content) {
            if (b.type !== 'tool_result') continue;
            const parts = Array.isArray(b.content) ? b.content : [{ type: 'text' as const, text: String(b.content ?? '') }];
            for (const c of parts) {
              if (c.type === 'image' && c.source.type === 'base64') o.onEvent({ kind: 'image', data: c.source.data, mime: c.source.media_type });
              if (b.is_error && c.type === 'text') o.onEvent({ kind: 'problem', text: c.text.replace(/^PreToolUse:\S+ hook error: /, 'Not allowed: ').slice(0, 600) });
            }
          }
        } else if (m.type === 'result') {
          if (m.total_cost_usd) used = totals(m.total_cost_usd, m.modelUsage);
          error = m.subtype !== 'success' ? (m.subtype === 'error_max_turns' ? OUT_OF_STEPS : m.subtype === 'error_max_budget_usd' ? OVER_BUDGET : m.errors?.join('\n') || m.subtype)
            : m.is_error ? m.result : limited && refused ? 'You have hit your limit.' : undefined;
          if (error || !queue.length) open = false;
          answers = new Set(); warn = stepWarnings(o.maxTurns, o.nearEnd); // the count starts again with the next message
          turnOver = true;
          wake();
        }
      }
    } catch (e: any) { if (!stopped && error !== OUT_OF_STEPS && error !== OVER_BUDGET) error = e?.message ?? String(e); } // Claude Code ends with an error of its own after that
    if (error && /authenticat|not logged in|\/login|OAuth|invalid (x-)?api.key/i.test(error)) error = SIGNED_OUT;
    open = false; wake();
    return { ok: !error && !stopped, stopped, error: stopped ? undefined : error, lost: !!o.resume && !stopped && GONE.test(error ?? ''), used, limit: error === OVER_BUDGET ? { resets: null, key: 'amount' } : error && !stopped && (refused || USED_UP.test(error) || EMPTY.test(error)) ? { ...refused ?? { resets: null }, ...only(/your ([\w .-]*)limit/i.exec(error)?.[1] ?? '') } : undefined, undelivered: queue.splice(0) };
  })();

  return {
    push: (t) => { if (!open) return false; queue.push(t); return true; },
    async cost() {
      if (!asking || !open) return null; let late: NodeJS.Timeout | undefined;
      try { return await Promise.race([asking.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true }).then((u) => u.session.total_cost_usd), new Promise<null>((ok) => { late = setTimeout(() => ok(null), 8000); })]); }
      catch { return null; } finally { clearTimeout(late); }
    },
    stop: () => {
      if (stopped) return; stopped = true; open = false;
      const end = () => { abort.abort(); wake(); }; if (!asking) return end();
      // Interrupted, it stops at once and still says what it used, then ends by itself. Cut off only if that takes too long.
      asking.interrupt().catch(end); setTimeout(end, 3000).unref();
    },
    done,
  };
};
