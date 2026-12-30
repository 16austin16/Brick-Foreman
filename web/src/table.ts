/** A table as agents write it: a line of names, a line of dashes, and one line for each row. */
export interface Table { head: string[]; rows: string[][]; right: boolean[] }
const cells = (l: string) => l.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
/** The table that starts at this line, and how many lines it takes. */
export function tableAt(lines: string[], i: number): { table: Table; lines: number } | null {
  const rule = lines[i + 1]; if (!lines[i].includes('|') || !rule?.includes('|') || !/^\s*\|?(\s*:?-+:?\s*\|)*(\s*:?-+:?\s*)?$/.test(rule)) return null;
  const head = cells(lines[i]), marks = cells(rule); if (head.length !== marks.length) return null;
  let end = i + 2; while (end < lines.length && lines[end].includes('|')) end++;
  return { table: { head, right: marks.map((m) => /^-+:$/.test(m)), rows: lines.slice(i + 2, end).map((l) => { const c = cells(l); return head.map((_, n) => c[n] ?? ''); }) }, lines: end - i };
}
