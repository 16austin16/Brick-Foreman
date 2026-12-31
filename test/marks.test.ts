// The formatting in the chat: what agents write, and what it is read as.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blocks, colours, marks, plain, type Mark } from '../web/src/marks.ts';

const flat = (l: Mark[]): string => l.map((m) => typeof m === 'string' ? m : m.kind === 'code' ? `<c>${m.text}</c>` : m.kind === 'break' ? '<br>' : m.kind === 'link' ? `<a ${m.url}>${flat(m.in)}</a>` : m.kind === 'file' ? `<f ${m.path}>${flat(m.in)}</f>` : `<${m.kind[0]}>${flat(m.in)}</${m.kind[0]}>`).join('');
const is = (from: string, to: string) => assert.equal(flat(marks(from)), to);

test('a code block keeps its lines, empty ones, tabs and signs, and one that is still being written is code already', () => {
  assert.deepEqual(blocks('Try this:\n```luau\nif x then\n\n\tprint("**hi**") -- `a`\nend\n```\nDone.'), [{ kind: 'text', lines: ['Try this:'] }, { kind: 'code', lang: 'luau', text: 'if x then\n\n\tprint("**hi**") -- `a`\nend' }, { kind: 'text', lines: ['Done.'] }]);
  assert.deepEqual(blocks('```\nVERTEX FORGE: feedback\n\n- one'), [{ kind: 'code', lang: '', text: 'VERTEX FORGE: feedback\n\n- one' }]); assert.deepEqual(blocks('````md\n```\nx\n```\n````'), [{ kind: 'code', lang: 'md', text: '```\nx\n```' }]); assert.deepEqual(blocks('~~~js title\na\n~~~'), [{ kind: 'code', lang: 'js', text: 'a' }]); assert.deepEqual(blocks('```code``` in a line').map((b) => b.kind), ['text']);
});
test('lists hold lists, code and boxes, and go on after an empty line', () => {
  const [a] = blocks('1. First\n   - inside\n     - deeper\n\n   ```lua\n   x = 1\n   ```\n2. Second\n\n3. Third\n   goes on') as any; assert.deepEqual(a.items.map((x: any) => x.n), [1, 2, 3]); assert.deepEqual(a.items[0].blocks.map((b: any) => b.kind), ['text', 'list', 'code']); assert.equal(a.items[0].blocks[1].items[0].blocks[1].items[0].blocks[0].lines[0], 'deeper'); assert.equal(a.items[0].blocks[2].text, 'x = 1'); assert.deepEqual(a.items[2].blocks[0].lines, ['Third', 'goes on']);
  const [b] = blocks('- [x] done\n- [ ] not yet\n- plain') as any; assert.deepEqual(b.items.map((x: any) => x.done), [true, false, null]); assert.equal((blocks('- a\n\t- b') as any)[0].items[0].blocks[1].kind, 'list'); assert.deepEqual(blocks('- a\nText after').map((x) => x.kind), ['list', 'text']); assert.deepEqual(blocks('- a\n1. b').map((x) => x.kind), ['list', 'list']);
});
test('headings, dividers, quotes and tables stand by themselves without empty lines around them', () => {
  assert.deepEqual(blocks('# Big\ntext\n---\n> said\n> more\nafter\n| a | b |\n|---|--:|\n| 1 | 2 |\n### Small ###').map((b) => b.kind), ['heading', 'text', 'line', 'quote', 'text', 'table', 'heading']); assert.deepEqual(blocks('### Small ###')[0], { kind: 'heading', level: 3, text: 'Small' }); assert.deepEqual(blocks('#1 is best\n#tag').map((b) => b.kind), ['text']); assert.deepEqual(blocks(''), []); assert.deepEqual(blocks('* * *')[0], { kind: 'line' });
});
test('words can be bold, slanted, crossed out, code or a link, also inside each other', () => {
  is('**a *b* `c`** and ~~gone~~', '<b>a <i>b</i> <c>c</c></b> and <g>gone</g>'); is('***both***', '<b><i>both</i></b>'); is('_so_ and *so*.', '<i>so</i> and <i>so</i>.'); is('``a ` b`` `**x**`', '<c>a ` b</c> <c>**x**</c>'); is('one<br>two', 'one<br>two');
  is('[Rojo](https://rojo.space/docs) or https://a.b/c_(d)?x=1_2.', '<a https://rojo.space/docs>Rojo</a> or <a https://a.b/c_(d)?x=1_2>https://a.b/c_(d)?x=1_2</a>.'); is('**https://a.b/c**', '<b><a https://a.b/c>https://a.b/c</a></b>'); is('![pic](https://a.b/c.png)', '<a https://a.b/c.png>pic</a>'); is('[main.luau](src/main.luau:12)', '<f src/main.luau:12>main.luau</f>');
});
test('names, sums and paths stay as they are, and no link can run anything', () => {
  for (const x of ['2 * 3 * 4', '2*3*4', 'my_long_name and _G and __index', 'C:\\_old\\a_b\\*.png', 'a ** b', 'list[i](x)', '5 ~ 6 ~~ 7', 'it is **not closed', '[x](javascript:alert(1))', '[x](file:///C:/a)', '`open', 'a * b, c * d']) is(x, x); is('\\*not slanted\\*', '*not slanted*');
});
test('copying a quote gives the plain words, and code as it is', () => {
  assert.equal(plain('**Rule:** use `task.wait` and [this](https://a.b).\n```lua\nlocal a = b ** c\n```\nEnd'), 'Rule: use task.wait and this (https://a.b).\nlocal a = b ** c\nEnd');
});
test('coloured code is still the same text', () => {
  const code = 'local x = 0x1F -- note "a"\n--[[ long\nend ]] print("end", \'it\\\'s\', 1.5e3) for_x.end2 = nil "open'; const c = colours('Luau', code); assert.equal(c.map((x) => x.text).join(''), code); assert.deepEqual(c.filter((x) => x.kind).map((x) => [x.kind, x.text]), [['word', 'local'], ['number', '0x1F'], ['note', '-- note "a"'], ['note', '--[[ long\nend ]]'], ['text', '"end"'], ['text', "'it\\'s'"], ['number', '1.5e3'], ['word', 'nil'], ['text', '"open']]);
  assert.deepEqual(colours('text', 'local x'), [{ kind: '', text: 'local x' }]); for (const l of ['js', 'python', 'json', 'powershell']) assert.equal(colours(l, code).map((x) => x.text).join(''), code);
});
test('long messages are read quickly', () => {
  const t = performance.now(); for (const x of ['*'.repeat(20_000), '**a '.repeat(8000), '`'.repeat(20_000), '['.repeat(20_000), '- a\n'.repeat(8000), '> '.repeat(8000), '| a '.repeat(8000), '_a '.repeat(8000), '~~a'.repeat(8000), 'https://a.b/('.repeat(2000), '<br'.repeat(8000)]) { for (const b of blocks(x)) if (b.kind === 'text') marks(b.lines.join('\n')); marks(x); }
  assert.ok(performance.now() - t < 6000, `${Math.round(performance.now() - t)} ms`);
});
