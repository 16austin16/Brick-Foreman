// Runs one Luau program in a process of its own. Nothing of JavaScript is handed to it: only text goes in, and only text comes out.
import { Worker } from 'node:worker_threads';
// @ts-ignore: the copy of luau-web in the app (MIT, see its LICENSE)
import { LuauState } from './vendor/luau/index.js';

const [parent, seconds] = process.argv.slice(2).map(Number);
// A program that never ends would go on after the app is gone. This looks from outside, because the program itself never gets to it.
new Worker(`const until = Date.now() + ${seconds * 1000 + 10_000}; setInterval(() => { let there = Date.now() < until; try { process.kill(${parent}, 0); } catch { there = false; } if (!there) process.kill(process.pid, 'SIGKILL'); }, 2000);`, { eval: true }).unref();
const { code, files } = await new Promise<{ code: string; files: { path: string; text: string }[] }>((r) => process.once('message', (m) => r(m as any)));
const answer = (s: string) => process.send!(s, () => process.exit());
const START = `local texts, parts, out, size, mods, loaded, busy = {}, {}, {}, 0, {}, {}, {}
	print = function(...)
		local t = table.pack(...)
		for i = 1, t.n do t[i] = tostring(t[i]) end
		local s = table.concat(t, " ", 1, t.n)
		size += #s + 1
		if size <= 200000 then table.insert(out, s) end
	end
	warn = print
	local function find(list, path)
		path = string.gsub(string.gsub(tostring(path), "\\\\", "/"), "^%./", "")
		for _, try in { path, path .. ".luau", path .. ".lua" } do if list[try] ~= nil then return try end end
		local hit
		for full in list do
			for _, try in { path, path .. ".luau", path .. ".lua" } do
				if string.sub(full, -#try - 1) == "/" .. try then
					if hit then error(path .. " fits several files, give the whole path", 3) end
					hit = full
				end
			end
		end
		return hit or error("There is no file " .. path .. ". Name it in files.", 3)
	end
	read = function(path) return texts[find(texts, path)] end
	require = function(path)
		local at = find(mods, path)
		if loaded[at] == nil then
			if busy[at] then error("Files that need each other: " .. at, 2) end
			busy[at] = true
			loaded[at] = mods[at]()
			busy[at] = nil
		end
		return loaded[at]
	end
return {
	part = function(path, s) parts[path] = parts[path] or {} table.insert(parts[path], s) end,
	ready = function()
		for path, p in parts do texts[path] = table.concat(p) end
		mods = __mods
		__mods = nil
	end,
	run = function(main)
		local r = table.pack(xpcall(main, function(e) return tostring(e) .. "\\n" .. debug.traceback(nil, 2) end))
		local text = table.concat(out, "\\n")
		if size > 200000 then text ..= "\\n(more was printed)" end
		if not r[1] then return "!" .. text .. (if text ~= "" then "\\n" else "") .. "Error: " .. r[2] end
		local back = {}
		for i = 2, r.n do table.insert(back, tostring(r[i])) end
		return "." .. text .. (if #back > 0 then (if text ~= "" then "\\n" else "") .. "Returned: " .. table.concat(back, ", ") else "")
	end,
}`;
try {
  const s = await LuauState.createAsync({}), load = (text: string, name: string) => s.loadstring(text, `=${name}`, true), kit = (await load(START, 'start')())[0];
  await load('__mods = {}', 'start')(); const add = load('local path, f = ... __mods[path] = f', 'start');
  for (const f of files) {
    for (let i = 0; i < Math.max(1, f.text.length); i += 60_000) await kit.part(f.path, f.text.slice(i, i + 60_000));
    if (/\.luau?$/i.test(f.path)) await add(f.path, load(f.text, f.path));
  }
  const main = load(code, 'code'); await kit.ready(); answer(String((await kit.run(main))[0]));
} catch (e: any) { answer(`!Error: ${String(e?.message ?? e)}`); }
