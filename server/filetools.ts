import { existsSync, globSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { z } from 'zod';

export type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mime: string };
export interface FileTool { description: string; schema: z.ZodRawShape; run: (cwd: string, a: any) => Content[] }
const text = (s: string): Content[] => [{ type: 'text', text: s }];
const IMAGE: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };
const files = (root: string, pattern: string) => globSync(pattern, { cwd: root, exclude: (f: any) => /(^|[\\/])\.git$/.test(typeof f === 'string' ? f : f.name) } as any)
  .map((f) => join(root, String(f))).filter((f) => statSync(f, { throwIfNoEntry: false })?.isFile());
const need = (cwd: string, p: string) => { const f = resolve(cwd, p); if (!statSync(f, { throwIfNoEntry: false })?.isFile()) throw new Error(`There is no file ${p}`); return f; };

/** The same file tools Claude Code has, with the same names and arguments, for agents that run on Codex. The gate checks every call first. */
export const FILE_TOOLS: Record<string, FileTool> = {
  Read: {
    description: 'Read a text file (with line numbers) or look at a .png or .jpg picture.', schema: { file_path: z.string(), offset: z.number().int().min(1).optional().describe('First line'), limit: z.number().int().min(1).optional().describe('Number of lines') },
    run: (cwd, a) => {
      const f = need(cwd, a.file_path), mime = IMAGE[extname(f).toLowerCase()];
      if (statSync(f).size > 8e6) throw new Error('That file is too big to read.');
      if (mime) return [{ type: 'image', data: readFileSync(f).toString('base64'), mime }];
      const b = readFileSync(f); if (b.includes(0)) throw new Error('That is not a text file.');
      const from = a.offset ?? 1, lines = b.toString('utf8').split('\n'), some = lines.slice(from - 1, from - 1 + (a.limit ?? 2000));
      return text(some.map((l, i) => `${from + i}\t${l.slice(0, 2000)}`).join('\n') + (from - 1 + some.length < lines.length ? `\n(${lines.length} lines in total)` : '') || '(empty file)');
    },
  },
  Write: {
    description: 'Create a file or replace all of its contents.', schema: { file_path: z.string(), content: z.string() },
    run: (cwd, a) => { const f = resolve(cwd, a.file_path); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, a.content); return text('Written.'); },
  },
  Edit: {
    description: 'Replace exact text in a file. old_string must occur exactly once unless replace_all is true.', schema: { file_path: z.string(), old_string: z.string().min(1), new_string: z.string(), replace_all: z.boolean().default(false) },
    run: (cwd, a) => {
      const f = need(cwd, a.file_path), s = readFileSync(f, 'utf8'), n = s.split(a.old_string).length - 1;
      if (!n) throw new Error('old_string was not found in the file.');
      if (n > 1 && !a.replace_all) throw new Error(`old_string occurs ${n} times. Include more of the text around it.`);
      writeFileSync(f, s.split(a.old_string).join(a.new_string)); return text('Edited.');
    },
  },
  Glob: {
    description: 'List files that match a pattern such as src/**/*.luau.', schema: { pattern: z.string(), path: z.string().optional().describe('Folder to look in') },
    run: (cwd, a) => { const root = resolve(cwd, a.path ?? '.'), l = files(root, a.pattern); return text(l.slice(0, 300).map((f) => relative(cwd, f)).join('\n') + (l.length > 300 ? `\n(${l.length} in total)` : '') || 'No files match.'); },
  },
  Grep: {
    description: 'Search file contents with a regular expression.', schema: { pattern: z.string(), path: z.string().optional().describe('Folder or file to look in'), glob: z.string().optional().describe('Only files matching this, such as **/*.luau') },
    run: (cwd, a) => {
      const at = resolve(cwd, a.path ?? '.'), re = new RegExp(a.pattern), out: string[] = [];
      if (!existsSync(at)) throw new Error('There is no such folder.');
      for (const f of statSync(at).isFile() ? [at] : files(at, a.glob ? (/[\\/]/.test(a.glob) ? a.glob : `**/${a.glob}`) : '**/*')) {
        if (statSync(f).size > 1e6) continue;
        const b = readFileSync(f); if (b.includes(0)) continue;
        for (const [i, l] of b.toString('utf8').split('\n').entries()) if (re.test(l.slice(0, 2000))) { out.push(`${relative(cwd, f)}:${i + 1}:${l.slice(0, 300)}`); if (out.length >= 200) return text(`${out.join('\n')}\n(there is more)`); }
      }
      return text(out.join('\n') || 'Nothing found.');
    },
  },
};
