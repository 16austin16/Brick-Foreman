import { Fragment, memo, useEffect, useMemo, useState, type ReactNode } from 'react';
import { blocks, colours, marks, plain, type Block, type Mark } from './marks.ts';

/** Works without the clipboard permission, which this app gives to nobody. */
export function copyText(text: string) { const t = document.createElement('textarea'), was = document.activeElement as HTMLElement | null; t.value = text; t.className = 'sr'; t.style.whiteSpace = 'pre'; (was?.closest('dialog') ?? document.body).append(t); t.select(); const ok = document.execCommand('copy'); t.remove(); was?.focus(); if (!ok) throw new Error('Could not copy. Select the text and press Ctrl+C.'); }
function Copy({ text, what }: { text: () => string; what: string }) {
  const [done, setDone] = useState(''); useEffect(() => { if (!done) return; const t = setTimeout(() => setDone(''), 2000); return () => clearTimeout(t); }, [done]);
  return <button aria-label={done ? undefined : `Copy ${what}`} onClick={() => { try { copyText(text()); setDone('Copied'); } catch (e: any) { setDone(e.message); } }}><span role="status">{done || 'Copy'}</span></button>;
}
/** Something an agent quotes, often to be pasted elsewhere, so it can be copied without the formatting marks. */
const Quote = ({ text }: { text: string }) => <div className="quote"><blockquote><Rich text={text} /></blockquote><Copy text={() => plain(text)} what="this text" /></div>;
/** Real code keeps its lines and scrolls sideways; plain words in a block wrap, so they can be read. */
function Code({ lang, text }: { lang: string; text: string }) {
  const words = !lang || /^(text|txt|plain|plaintext|md|markdown)$/i.test(lang), parts = useMemo(() => colours(lang, text), [lang, text]);
  return <div className="code-box"><div className="code-top"><span>{lang}</span><Copy text={() => text} what="the code" /></div><pre className={words ? 'wraps' : ''} tabIndex={0} aria-label={lang ? `Code, ${lang}` : 'Code'}>{parts.map((p, i) => p.kind ? <span key={i} className={`c-${p.kind}`}>{p.text}</span> : <Fragment key={i}>{p.text}</Fragment>)}</pre></div>;
}
const inline = (list: Mark[]): ReactNode => list.map((m, i) => typeof m === 'string' ? <Fragment key={i}>{m}</Fragment> : m.kind === 'file' ? <span key={i} title={m.path}>{inline(m.in)}</span> : m.kind === 'link' ? <a key={i} href={m.url} title={m.url} target="_blank" rel="noreferrer">{inline(m.in)}</a> : m.kind === 'bold' ? <strong key={i}>{inline(m.in)}</strong> : m.kind === 'italic' ? <em key={i}>{inline(m.in)}</em> : m.kind === 'gone' ? <s key={i}>{inline(m.in)}</s>
  : m.kind === 'code' ? <code key={i}>{m.text}</code> : <br key={i} />);
const say = (s: string) => inline(marks(s));

function show(b: Block, i: number): ReactNode {
  switch (b.kind) {
    case 'code': return <Code key={i} lang={b.lang} text={b.text} />;
    case 'quote': return <Quote key={i} text={b.text} />;
    case 'heading': return b.level < 3 ? <h4 key={i} className="big">{say(b.text)}</h4> : <h4 key={i}>{say(b.text)}</h4>;
    case 'line': return <hr key={i} />;
    case 'table': { const { head, rows, right } = b.table; return <div key={i} className="said-table" role="group" aria-label="Table" tabIndex={0}><table><thead><tr>{head.map((c, j) => <th key={j} scope="col" className={right[j] ? 'n' : ''}>{say(c)}</th>)}</tr></thead><tbody>{rows.map((r, j) => <tr key={j}>{r.map((c, m) => <td key={m} className={right[m] ? 'n' : ''}>{say(c)}</td>)}</tr>)}</tbody></table></div>; }
    case 'list': {
      const first = b.items[0].n, counts = b.items.every((x, k) => !k || x.n! > b.items[k - 1].n!); // all written as "1." means: count them
      // The words of a point stand right in it; what else belongs to it comes below.
      const items = b.items.map((x, j) => <li key={j} value={first !== null && counts ? x.n! : undefined} className={x.done === null ? undefined : 'box'}>{x.done !== null && <input type="checkbox" checked={x.done} disabled aria-label={x.done ? 'Done' : 'Not done'} />}{x.blocks.map((y, k) => y.kind === 'text' && !k ? <Fragment key={k}>{words(y.lines)}</Fragment> : show(y, k))}</li>);
      return first === null ? <ul key={i}>{items}</ul> : <ol key={i} start={first}>{items}</ol>;
    }
    case 'text': return <p key={i}>{words(b.lines)}</p>;
  }
}
/** Marks may go on over the end of a line, so the lines are read together. */
const words = (lines: string[]) => marks(lines.join('\n')).map((m, i) => <Fragment key={i}>{inline(broken(m))}</Fragment>);
function broken(m: Mark): Mark[] { if (typeof m === 'string') return m.split('\n').flatMap((x, i): Mark[] => i ? [{ kind: 'break' }, x.trimStart()] : [x]); return 'in' in m ? [{ ...m, in: m.in.flatMap(broken) }] : [m]; }

/** The formatting agents use in chat: Markdown without pictures or anything that loads by itself. */
export const Rich = memo(function Rich({ text }: { text: string }) { const list = useMemo(() => blocks(text), [text]); return <>{list.map(show)}</>; });
