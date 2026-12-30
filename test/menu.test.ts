import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-ignore: plain JavaScript of the window
import { rightClick } from '../desktop/menu.mjs';

test('right-click offers corrections in a text box, and only there', () => {
  const did: string[] = [], menu = (p: object): any[] => rightClick({ isEditable: true, misspelledWord: '', dictionarySuggestions: [], selectionText: '', ...p }, { fix: (w: string) => did.push(`fix ${w}`), learn: (w: string) => did.push(`learn ${w}`), picture: () => did.push('picture') }), names = (l: any[]) => l.map((x) => x.role ?? x.label ?? '-');
  const m = menu({ misspelledWord: 'lampost', dictionarySuggestions: ['lamppost', 'b', 'c', 'd', 'e', 'f'] }); assert.deepEqual(names(m), ['lamppost', 'b', 'c', 'd', 'e', '-', 'Add "lampost" to dictionary', '-', 'cut', 'copy', 'paste']);
  m[0].click(); m[6].click(); assert.deepEqual(did, ['fix lamppost', 'learn lampost']);
  const none = menu({ misspelledWord: 'xqzv' }); assert.equal(none[0].enabled, false); assert.equal(names(none)[2], 'Add "xqzv" to dictionary');
  assert.deepEqual(names(menu({})), ['cut', 'copy', 'paste']); assert.deepEqual(names(menu({ isEditable: false, selectionText: 'x', misspelledWord: 'x' })), ['copy']); assert.deepEqual(menu({ isEditable: false }), []);
  const pic = menu({ isEditable: false, mediaType: 'image', hasImageContents: true }); assert.deepEqual(names(pic), ['Copy picture']); pic[0].click(); assert.equal(did.at(-1), 'picture'); assert.deepEqual(menu({ isEditable: false, mediaType: 'image', hasImageContents: false }), [], 'one that did not load');
});
