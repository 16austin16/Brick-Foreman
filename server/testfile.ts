// A whole test file of the project, run inside a playing game in an agent's Studio, with the other files it asks for by path.
import { needs } from './mapchange.ts';
import { luaText } from './testplace.ts';

const MOST = 900_000, HEAD = `local __mods, __texts, __have, __require = {}, {}, {}, require
local function __find(list, path)
	path = string.gsub(tostring(path), "^%./", "")
	for _, try in { path, path .. ".luau", path .. ".lua" } do if list[try] ~= nil then return try end end
	return error("There is no file " .. path, 3)
end
local function read(path) return __texts[__find(__texts, path)] end
local function require(what)
	if type(what) ~= "string" then return __require(what) end
	local at = __find(__mods, what)
	if not __have[at] then __have[at] = table.pack(__mods[at]()) end
	return __have[at][1]
end
`;
/** One program out of the file and all it needs. `where` turns its line numbers back into those of the files. */
export function testFile(dir: string, first: string): { code: string; where: (said: string) => string } {
  if (!/\.luau?$/i.test(first)) throw new Error('Give a .luau file of the project.');
  const files = needs(dir, first.replaceAll('\\', '/').replace(/^\.\//, '')), size = files.reduce((n, f) => n + f.text.length, 0); if (size > MOST) throw new Error(`${first} and what it needs are ${Math.round(size / 1000)} KB; ${MOST / 1000} KB is the most.`);
  let code = HEAD; const starts: { line: number; path: string }[] = [], line = () => code.split('\n').length;
  for (const f of files) { const text = f.text.replaceAll('\r\n', '\n');
    if (/\.luau?$/i.test(f.path)) { code += `__mods[${JSON.stringify(f.path)}] = function(...)\n`; starts.push({ line: line(), path: f.path }); code += `${text}\nend\n`; }
    code += `__texts[${JSON.stringify(f.path)}] = ${luaText(text)}\n`; }
  starts.push({ line: line(), path: '' }); code += `return require(${JSON.stringify(files[0].path)})`;
  const at = (n: number) => starts.filter((s) => s.line <= n).at(-1);
  return { code, where: (said) => said.replace(/AssistantCommand(["'\]]*)(?:, Line |:)(\d+)/g, (all, _q, n) => { const s = at(Number(n)); return s?.path ? `${s.path}:${Number(n) - s.line + 1}` : all; }) };
}
