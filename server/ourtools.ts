// The app's own tools for an agent whose program is not Claude Code: the same list, and the same checks before every call.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { z } from 'zod';
import { FILE_TOOLS, type Content } from './filetools.ts';
import { cleanEnv, OUT_OF_STEPS, stepWarnings, type RunOptions } from './runner.ts';

export interface OurTool { /** What the gate and the page call it. */ full: string; spec: { description: string; inputSchema: any }; run: (a: any) => Promise<Content[]> }
const schema = (s: z.ZodRawShape) => { const { $schema: _, ...j } = z.toJSONSchema(z.object(s), { io: 'input' }) as any; return j; };

export async function ourTools(o: RunOptions): Promise<{ tools: Map<string, OurTool>; close: () => Promise<void> }> {
  const tools = new Map<string, OurTool>(), programs: Client[] = [], close = async () => { for (const c of programs) await c.close().catch(() => {}); };
  for (const n of o.files) tools.set(n, { full: n, spec: { description: FILE_TOOLS[n].description, inputSchema: schema(FILE_TOOLS[n].schema) }, run: async (a) => FILE_TOOLS[n].run(o.cwd, z.object(FILE_TOOLS[n].schema).parse(a)) });
  for (const t of o.tools) tools.set(t.name, { full: `mcp__app__${t.name}`, spec: { description: t.description, inputSchema: schema(t.schema) }, run: async (a) => { const r = await t.run(z.object(t.schema).parse(a)); return typeof r === 'string' ? [{ type: 'text', text: r }] : r; } });
  for (const [server, c] of Object.entries(o.mcp ?? {}) as [string, any][]) {
    const vf = new Client({ name: 'brick-foreman', version: '1' }); programs.push(vf);
    try { await vf.connect(new StdioClientTransport({ command: c.command, args: c.args, env: { ...(cleanEnv() as Record<string, string>), ...c.env }, stderr: 'ignore' })); }
    catch { await close(); throw new Error(`Could not connect to ${server}`); }
    for (const t of (await vf.listTools()).tools) {
      const full = `mcp__${server}__${t.name}`; if (o.hidden?.includes(full)) continue;
      tools.set(`vf_${t.name}`, { full, spec: { description: t.description ?? t.name, inputSchema: t.inputSchema }, run: async (a) => {
        const r: any = await vf.callTool({ name: t.name, arguments: a }, undefined, { timeout: 300_000 });
        const parts: Content[] = r.content.map((x: any) => x.type === 'image' ? { type: 'image', data: x.data, mime: x.mimeType } : { type: 'text', text: x.text ?? '' });
        if (r.isError) throw new Error(parts.map((x) => x.type === 'text' ? x.text : '').join('\n')); return parts;
      } });
    }
  }
  return { tools, close };
}

/** Carries out one call. `steps` says how many steps there have been when it was the nth call, and `out` hears that there are none left. */
export function caller(o: RunOptions, tools: Map<string, OurTool>, steps: (calls: number) => number, out: (why: string) => void) {
  const warn = stepWarnings(o.maxTurns, o.nearEnd); let calls = 0;
  return async (name: string, args: any): Promise<{ parts: Content[]; ok: boolean }> => {
    const t = tools.get(name), problem = (text: string) => { o.onEvent({ kind: 'problem', text: text.slice(0, 600) }); return { parts: [{ type: 'text', text }] as Content[], ok: false }; };
    if (!t) return problem(`There is no tool ${name}.`);
    const now = steps(++calls); if (now > o.maxTurns) { out(OUT_OF_STEPS); return problem('Reached the step limit.'); }
    args ??= {}; if (typeof args === 'string') try { args = JSON.parse(args); } catch { return problem('The arguments were not valid.'); }
    o.onEvent({ kind: 'tool', name: t.full, input: args });
    const v = o.gate(t.full, args); if (!v.allow) return problem(`Not allowed: ${v.reason}`);
    const near = warn(now), more: Content[] = near ? [{ type: 'text', text: near }] : [];
    try { const parts = await t.run(v.input ?? args); for (const c of parts) if (c.type === 'image') o.onEvent({ kind: 'image', data: c.data, mime: c.mime }); return { parts: [...parts, ...more], ok: true }; }
    catch (e: any) { const r = problem(e instanceof z.ZodError ? z.prettifyError(e) : String(e?.message ?? e)); return { ...r, parts: [...r.parts, ...more] }; }
  };
}
