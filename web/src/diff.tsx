// What changed in a file, line by line. The app and the phone page show it.
export function Diff({ text }: { text: string }) {
  let n = 0;
  return <pre className="diff" tabIndex={0}>{text.replace(/\n$/, '').split('\n').map((l, i) => {
    const h = l.match(/^@@ -\d+(?:,\d+)? \+(\d+)/); if (h) { n = Number(h[1]); return i ? <span key={i} className="hunk">{'\n'}</span> : null; }
    if (l.startsWith('\\')) return null;
    const c = l[0]; return <span key={i} className={c === '+' ? 'add' : c === '-' ? 'del' : ''}><i>{c === '-' ? '' : n++}</i><b>{c === '+' || c === '-' ? c : ' '}</b>{l.slice(1) || ' '}{'\n'}</span>;
  })}</pre>;
}
