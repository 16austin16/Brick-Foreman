// The right-click menu: corrections for a misspelled word first, then cut, copy and paste.
/** p: what Electron says was clicked. fix puts a word in place of the misspelled one, learn keeps it as correct. */
export function rightClick(p, { fix, learn }) {
  const t = [];
  if (p.isEditable && p.misspelledWord) {
    for (const w of p.dictionarySuggestions.slice(0, 5)) t.push({ label: w.replaceAll('&', '&&'), click: () => fix(w) });
    if (!t.length) t.push({ label: 'No corrections found', enabled: false });
    t.push({ type: 'separator' }, { label: `Add "${p.misspelledWord.replaceAll('&', '&&')}" to dictionary`, click: () => learn(p.misspelledWord) }, { type: 'separator' });
  }
  if (p.isEditable) t.push({ role: 'cut' }, { role: 'copy' }, { role: 'paste' }); else if (p.selectionText) t.push({ role: 'copy' });
  return t;
}
/** Words of the trade that no dictionary knows. */
export const WORDS = ['Roblox', 'Luau', 'datastore', 'datastores', 'leaderstats'];
