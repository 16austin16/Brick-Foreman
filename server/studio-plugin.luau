-- Brick Foreman: keeps this place up to date with the work you approve in the app.
-- Installed by the app (Settings, Roblox Studio). It only acts in places that belong to one of your games there:
-- those carry the attribute GameMakerGame on ServerStorage. Everywhere else it does nothing until you connect the place.
--   * Scripts, folders and other things from the game's files go in by themselves.
--   * A script you changed here is left alone until you say otherwise. The app hears about it, so that you can bring it in there.
--   * Approved models are put where the game says. One you moved, or took out, stays as you left it until the game has a new place for it.
--   * Models are added when you click "Add models", because Roblox stores their meshes in your account.
--   * Approved changes to the map wait until you click "Put it in", or "Add all". Each is one step in Undo.
--   * Models a game had before you imported it count as already in your place.
-- It only talks to the app on this computer and never sends your place anywhere.

local HttpService = game:GetService("HttpService")
local AssetService = game:GetService("AssetService")
local ChangeHistoryService = game:GetService("ChangeHistoryService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
local ScriptEditorService = game:GetService("ScriptEditorService")
local ServerStorage = game:GetService("ServerStorage")
local StudioService = game:GetService("StudioService")

if RunService:IsRunning() then return end -- a playtest is a copy of the place

-- "localhost", not 127.0.0.1: Studio refuses addresses written as numbers
local BASE = "http://localhost:__PORT__"
local KEY = "__KEY__"
local MARK = "GameMakerGame" -- on ServerStorage: which game this place belongs to
local GONE = "GameMakerGone" -- on ServerStorage: things in Workspace the owner deleted
local PATH, PRINT, SOURCE = "GameMakerPath", "GameMakerPrint", "GameMakerSource" -- on everything this plugin put here
local MODEL, PIECE = "GameMakerModel", "GameMakerPiece"
local PLACED, PLACED_AS = "GameMakerPlaced", "GameMakerPlacedAs" -- on a model standing in the world: its name in the game, and where the game put it
local KNOWN = "GameMakerPlacedHere" -- on ServerStorage: what was placed before, to notice what the owner took out

local NOT_HERE = "GameMakerModelsNotHere" -- on ServerStorage: the owner said the models from before the import are not in this place

local rev = ""
local latest: any = nil -- the newest version of the game the app sent
local edited: { string } = {} -- scripts changed here, not overwritten
local leftover: { string } = {} -- of these, the ones the game no longer has
local scripts: { [any]: { path: string, s: string } } = {} -- every script of the game in this place, with the app's text
local looks = 0 -- how often the app was asked
local brought, broughtAt = "", 0 -- how the last bringing in went, and when
local own: { [any]: { path: string, text: string, print: string, still: boolean } } = {} -- the ones that differ. still: nobody typed since the last look
local waiting: { any } = {} -- models that are not in the place yet
local auto = false -- the owner wants them to go in without a click
local rounds = 0 -- how often the app answered. A copy for a test loses its mark within the first moments, before anything goes in by itself
local refused: { [string]: string } = {} -- why one could not go in; it is only tried again after a click
local changed: { any } = {} -- models from before the import whose file changed since; what the place has stays until the owner says otherwise
local KEPT = "GameMakerModelsKept" -- on ServerStorage: changed ones the owner left as they are here, with what was in the file then
local assumed = 0 -- models from before the import, taken as already in this place
local maps: { any } = {} -- approved changes to the map that are not in this place yet
local sureMap = "" -- the one the owner clicked once
local first: { [string]: boolean } = {} -- models a map change waits for
local nextMap: any = nil -- the one that goes in as soon as nothing else is being added
local sureAll = false -- the owner clicked "Add all" once
local all: { [string]: string } = {} -- the map changes that go in one after another: their names, and the version the owner agreed to
local stopped = "" -- why they stopped before the last one. Stays in the panel until the owner goes on
local missing: { string } = {} -- placed in the game, but not in this place
local due = false -- models still have to be put in the world
local keepWorld = false -- the owner just connected a place of their own: its map is theirs
local note, busy = "", false
local render = function() end
local line: any = nil -- where the panel shows the note
local function progress(text: string)
	note = text
	if line and line.Parent then line.Text = text else render() end -- only the line, so that buttons can still be clicked
end

-- ------------------------------------------------------------------ talking to the app
local lost = false -- the app could not be reached, which is no fault of what was going on
local function get(path: string, query: { [string]: string }?): (any, string?)
	local list = {}
	for k, v in pairs(query or {}) do table.insert(list, k .. "=" .. HttpService:UrlEncode(v)) end
	local ok, res = pcall(function()
		return HttpService:RequestAsync({ Url = BASE .. path .. "?" .. table.concat(list, "&"), Method = "GET", Headers = { ["X-Game-Maker-Key"] = KEY } })
	end)
	if not ok then
		lost = true
		local e = tostring(res)
		if string.find(e, "not enabled") then return nil, "Studio blocks the connection. Turn on File, Experience Settings, Security, Allow HTTP Requests." end
		if string.find(e, "ConnectFail") or string.find(e, "refused") then return nil, "Waiting for Brick Foreman. Open the app to sync." end
		return nil, "Cannot reach Brick Foreman: " .. e
	end
	local ok2, data = pcall(function() return HttpService:JSONDecode((res :: any).Body) end)
	if not ok2 or type(data) ~= "table" then return nil, "Brick Foreman gave an answer this plugin cannot read." end
	if data.error then return nil, tostring(data.error) end
	return data
end

local function post(path: string, body: any): (any, string?)
	local ok, res = pcall(function()
		return HttpService:RequestAsync({ Url = BASE .. path .. "?game=" .. HttpService:UrlEncode(tostring(ServerStorage:GetAttribute(MARK))), Method = "POST", Headers = { ["X-Game-Maker-Key"] = KEY, ["Content-Type"] = "application/json" }, Body = HttpService:JSONEncode(body) })
	end)
	if not ok then return nil, "Cannot reach Brick Foreman: " .. tostring(res) end
	local ok2, data = pcall(function() return HttpService:JSONDecode((res :: any).Body) end)
	if not ok2 or type(data) ~= "table" then return nil, "Brick Foreman gave an answer this plugin cannot read." end
	if data.error then return nil, tostring(data.error) end
	return data
end

-- ------------------------------------------------------------------ reading and writing scripts
local function lines(s: string): string
	return (string.gsub(string.gsub(s, "\r\n", "\n"), "\r", "\n"))
end
local function fingerprint(s: string): string
	local h = 5381
	for i = 1, #s, 4096 do
		for _, b in { string.byte(s, i, math.min(i + 4095, #s)) } do h = (h * 33 + b) % 4294967296 end
	end
	return #s .. ":" .. h
end
local function readSource(inst: any): string
	local ok, s = pcall(function() return ScriptEditorService:GetEditorSource(inst) end)
	return lines(if ok then s else inst.Source)
end
local function writeSource(inst: any, s: string)
	-- through the editor, so a script that is open shows the new text too
	local ok = pcall(function() ScriptEditorService:UpdateSourceAsync(inst, function() return s end) end)
	if not ok or readSource(inst) ~= s then inst.Source = s end
end
-- which scripts of the game are different here now
local function findEdits()
	local now, list = {}, {}
	for inst, app in pairs(scripts) do
		if inst.Parent == nil then continue end
		local text = readSource(inst)
		if text ~= app.s then
			local was = own[inst]
			if was and was.text == text then was.still = true now[inst] = was
			else now[inst] = { path = app.path, text = text, print = fingerprint(text), still = false } end
			table.insert(list, (string.gsub(app.path, ":%w+", "")))
		end
	end
	for _, p in leftover do table.insert(list, p) end
	table.sort(list)
	own, edited = now, list
end
-- the app is told where they are, what they were and what they are, and then asks for the texts it does not have
local function editsText(): string
	local list, some, size = {}, {}, 0
	for inst, e in pairs(own) do if e.still then table.insert(list, e.path .. "\t" .. tostring(inst:GetAttribute(SOURCE) or "") .. "\t" .. e.print) end end
	table.sort(list)
	for _, l in list do -- it all goes into one address, so the rest comes later
		size += #l
		if #some < 50 and size < 6000 then table.insert(some, l) end
	end
	return table.concat(some, "\n")
end

-- ------------------------------------------------------------------ putting the game's files in place
local MAKE: { [string]: (v: any) -> any } = {
	v = function(v) return v end,
	enum = function(v) return v end,
	v3 = function(v) return Vector3.new(v[1], v[2], v[3]) end,
	v2 = function(v) return Vector2.new(v[1], v[2]) end,
	c3 = function(v) return Color3.new(v[1], v[2], v[3]) end,
	cf = function(v) return CFrame.new(table.unpack(v)) end,
	udim2 = function(v) return UDim2.new(v[1], v[2], v[3], v[4]) end,
}
-- Studio makes these itself: they are filled, never marked, never removed
local FIXED = { StarterPlayerScripts = true, StarterCharacterScripts = true, Terrain = true, Camera = true }

local function find(parent: Instance, item: any, used: { [Instance]: boolean }): Instance?
	local first
	for _, c in parent:GetChildren() do
		if c.Name == item.n and c.ClassName == item.c and not used[c] then
			if c:GetAttribute(PATH) then return c end
			first = first or c
		end
	end
	return first
end

local function sync(v: any, force: boolean): boolean
	local changed, paths = false, {}
	local used: { [Instance]: boolean } = {}
	local problems: { string } = {}
	local before: { [string]: boolean } = {} -- scripts as they were before approved work changed them
	for _, f in v.before or {} do before[f] = true end
	local taken: { [string]: boolean } = {} -- texts from here that the app has in its version now
	for _, f in v.taken or {} do taken[f] = true end
	local gone: { [string]: string } = {}
	pcall(function() gone = HttpService:JSONDecode(ServerStorage:GetAttribute(GONE) or "{}") end)
	leftover, scripts = {}, {}

	local function setProps(inst: Instance, item: any, path: string)
		for name, p in pairs(item.p or {}) do
			local ok = pcall(function() (inst :: any)[name] = MAKE[p[1]](p[2]) end)
			if not ok then table.insert(problems, path .. ": " .. name) end
		end
	end
	local function walk(parent: Instance, list: { any }, path: string, inWorld: boolean)
		for _, item in list do
			local here = path .. "." .. item.n .. ":" .. item.c
			local plainPath = string.gsub(here, ":%w+", "")
			paths[here] = true
			local inst = find(parent, item, used)
			if inst then
				used[inst] = true
				gone[here] = nil
				if not FIXED[item.c] then
					local ours = inst:GetAttribute(PATH) ~= nil
					if inst:GetAttribute(PATH) ~= here then inst:SetAttribute(PATH, here); changed = true end
					if item.s then
						scripts[inst] = { path = here, s = item.s }
						local current, last = readSource(inst), inst:GetAttribute(SOURCE)
						if current == item.s then
							if last ~= fingerprint(item.s) then inst:SetAttribute(SOURCE, fingerprint(item.s)); changed = true end
						elseif force or (last ~= nil and last == fingerprint(current)) or (last == nil and before[fingerprint(current)]) or taken[fingerprint(current)] then
							writeSource(inst, item.s)
							inst:SetAttribute(SOURCE, fingerprint(item.s))
							changed = true
						end
					end
					if item.h and inst:GetAttribute(PRINT) ~= item.h then
						-- something that was here before the plugin keeps its settings
						if ours then setProps(inst, item, plainPath) end
						inst:SetAttribute(PRINT, item.h)
						changed = true
					end
				end
				walk(inst, item.k, here, inWorld)
			elseif inWorld and (keepWorld or gone[here] == (item.h or "")) then
				-- deleted by the owner, or never part of this place: stays away until the game has a new version of it
			else
				local ok, made = pcall(function() return Instance.new(item.c :: any) end)
				if ok then
					made.Name = item.n
					setProps(made, item, plainPath)
					if item.s then
						(made :: any).Source = item.s
						made:SetAttribute(SOURCE, fingerprint(item.s))
						scripts[made] = { path = here, s = item.s }
					end
					made:SetAttribute(PATH, here)
					if item.h then made:SetAttribute(PRINT, item.h) end
					made.Parent = parent
					used[made] = true
					if inWorld then gone[here] = item.h or "" end -- if it is missing next time, the owner removed it
					changed = true
					walk(made, item.k, here, inWorld)
				else
					table.insert(problems, plainPath .. ": cannot be made here")
				end
			end
			if inWorld then gone[here] = item.h or "" end
		end
	end
	local services: { Instance } = {}
	for _, s in v.items do
		local ok, service = pcall(function() return game:GetService(s.c) end)
		if ok and service then
			table.insert(services, service)
			walk(service, s.k, s.c, s.c == "Workspace")
		end
	end

	-- what the game no longer has, as long as it still is where it was put and the owner added nothing to it
	for _, name in { "Workspace", "ReplicatedStorage", "ReplicatedFirst", "ServerScriptService", "ServerStorage", "StarterGui", "StarterPack", "StarterPlayer", "Lighting", "SoundService", "Teams" } do
		local service = game:GetService(name :: any) :: Instance
		local function keepIt(inst: Instance): boolean
			if inst:GetAttribute(PATH) == nil then return true end
			if inst:IsA("LuaSourceContainer") and inst:GetAttribute(SOURCE) ~= fingerprint(readSource(inst)) then return true end
			for _, c in inst:GetChildren() do if keepIt(c) then return true end end
			return false
		end
		local function tidy(inst: Instance, path: string)
			for _, c in inst:GetChildren() do
				local mine = path .. "." .. c.Name .. ":" .. c.ClassName
				if c:GetAttribute(PATH) == mine and not paths[mine] and not used[c] then
					if force or not keepIt(c) then
						c:Destroy()
						gone[mine] = nil
						changed = true
					else
						if c:IsA("LuaSourceContainer") then table.insert(leftover, (string.gsub(mine, ":%w+", "")) .. " (no longer in the game)") end
						tidy(c, mine)
					end
				else
					tidy(c, mine)
				end
			end
		end
		tidy(service, name)
	end
	local saved = HttpService:JSONEncode(gone)
	if (ServerStorage:GetAttribute(GONE) or "{}") ~= saved and next(gone) ~= nil then
		ServerStorage:SetAttribute(GONE, saved)
		changed = true
	end
	keepWorld = false
	findEdits()
	for _, p in problems do warn("[Brick Foreman] Could not set " .. p) end
	return changed
end

-- ------------------------------------------------------------------ models standing in the world
local function where(as: any): (CFrame, number)
	local parts = string.split(tostring(as), "|")
	local n = {}
	for _, v in string.split(parts[1], ",") do table.insert(n, tonumber(v) or 0) end
	return CFrame.new(table.unpack(n)), tonumber(parts[2]) or 1
end
-- still exactly where the game put it
local function asPlaced(m: any): boolean
	local cf, scale = where(m:GetAttribute(PLACED_AS))
	local a, b = { m:GetPivot():GetComponents() }, { cf:GetComponents() }
	for i = 1, 12 do if math.abs(a[i] - b[i]) > (if i <= 3 then 0.02 else 0.001) then return false end end
	return math.abs(m:GetScale() - scale) < 0.001
end
local function ownThings(m: Instance): { Instance }
	local list = {}
	for _, c in m:GetChildren() do if not c:GetAttribute(PIECE) then table.insert(list, c) end end
	return list
end
local function placeModels(v: any, hold: boolean, again: boolean): boolean
	missing = {}
	if not v.placed then return false end -- the app could not read the list, so nothing moves
	local world, shelfFolder = game:GetService("Workspace"), ReplicatedStorage:FindFirstChild("Models")
	local folder: any = world:FindFirstChild("PlacedModels")
	if #v.placed == 0 and not folder then return false end
	local changed, wanted, known = false, {}, {}
	pcall(function() known = HttpService:JSONDecode(ServerStorage:GetAttribute(KNOWN) or "{}") end)
	local function remember(name: string, as: string?) if known[name] ~= as then known[name] = as; changed = true end end
	local function copyOf(source: any, p: any): any
		local made = source:Clone()
		made.Name = p.name
		for _, c in made:GetChildren() do c:SetAttribute(PIECE, true) end -- what is added later is the owner's
		made:SetAttribute(PLACED, p.name)
		made:SetAttribute(PLACED_AS, p.as)
		return made
	end
	local function put(m: any, as: string)
		local cf, scale = where(as)
		m:ScaleTo(scale)
		m:PivotTo(cf)
	end
	for _, p in v.placed do
		wanted[p.name] = true
		local source: any = shelfFolder and shelfFolder:FindFirstChild(p.model)
		if source and not source:IsA("Model") then source = nil end
		local have: any = nil
		for _, c in if folder then folder:GetChildren() else {} do
			-- a copy the owner made carries the same name: the one that was not moved is ours
			if c:GetAttribute(PLACED) == p.name and (not have or (asPlaced(c) and not asPlaced(have))) then have = c end
		end
		if have then
			remember(p.name, p.as)
			local moved = have:GetAttribute(PLACED_AS) ~= p.as
			if source and source:GetAttribute(MODEL) ~= have:GetAttribute(MODEL) then
				local made = copyOf(source, p)
				if moved then
					put(made, p.as)
				else -- only the model is new: it stands where the owner may have moved the old one
					made:ScaleTo(have:GetScale())
					made:PivotTo(have:GetPivot())
				end
				for _, c in ownThings(have) do c.Parent = made end
				have:Destroy()
				made.Parent = folder
				changed = true
			elseif moved then
				put(have, p.as)
				have:SetAttribute(PLACED_AS, p.as)
				changed = true
			end
		elseif hold then
			remember(p.name, p.as)
			table.insert(missing, p.name)
		elseif known[p.name] == p.as and not again then
			table.insert(missing, p.name) -- the owner took it out
		elseif source then
			if not folder then
				folder = Instance.new("Folder")
				folder.Name = "PlacedModels"
				folder.Parent = world
			end
			local made = copyOf(source, p)
			put(made, p.as)
			made.Parent = folder
			remember(p.name, p.as)
			changed = true
		end
	end
	for _, c in if folder then folder:GetChildren() else {} do
		local name = c:GetAttribute(PLACED)
		if name and not wanted[name] then
			if asPlaced(c) and #ownThings(c) == 0 then
				c:Destroy()
			else -- the owner did something with it, so it is theirs now
				c:SetAttribute(PLACED, nil)
				c:SetAttribute(PLACED_AS, nil)
			end
			changed = true
		end
	end
	for name in pairs(table.clone(known)) do if not wanted[name] then remember(name, nil) end end
	if changed then ServerStorage:SetAttribute(KNOWN, HttpService:JSONEncode(known)) end
	return changed
end

-- one step in Studio's undo list; false when Studio is busy with another change
local function record(name: string, fn: () -> boolean): boolean
	local id = ChangeHistoryService:TryBeginRecording("Brick Foreman: " .. name)
	if not id then return false end
	local ok, changed = pcall(fn)
	ChangeHistoryService:FinishRecording(id, if ok and changed then Enum.FinishRecordingOperation.Commit else Enum.FinishRecordingOperation.Cancel)
	if not ok then error(changed, 0) end
	return true
end

-- ------------------------------------------------------------------ changes to the map
local applyMap = (function() __MAPS__ end)()
local MAPS_DONE = "GameMakerMaps" -- on ServerStorage: which map changes are in this place
local function mapsDone(): any
	local ok, done = pcall(function() return HttpService:JSONDecode(ServerStorage:GetAttribute(MAPS_DONE) or "{}") end)
	return if ok and type(done) == "table" then done else {}
end
local function findMaps()
	local done = mapsDone()
	maps = {}
	for _, m in if latest and latest.maps then latest.maps else {} do if not done[m.name] then table.insert(maps, m) end end
end
-- the approved models that a map change copies and that are not in this place yet
local function lacking(d: any): { any }
	local out = {}
	for _, m in waiting do
		local found = false
		for _, c in d.changes do
			if c.op ~= "copy" or c.root ~= "ReplicatedStorage" then continue end
			for _, to in m.to or { { "ReplicatedStorage", "Models", m.name } } do
				local fits = to[1] == "ReplicatedStorage" and #c.path >= #to - 1
				for i = 2, #to do fits = fits and to[i] == c.path[i - 1] end
				found = found or fits
			end
			if found then break end
		end
		if found then table.insert(out, m) end
	end
	return out
end
-- What the owner made is never replaced by itself: such a model waits for a click.
local function free(m: any): boolean return not refused[m.key] and not m.owners and (m.others or 0) == 0 end
-- The next one of those, in the order of their numbers. One that changed since was not agreed to, and the others may build on it.
local function nextOfAll(): any
	for _, m in maps do
		if all[m.name] == m.key then return m end
		if all[m.name] then
			all, note = {}, m.name .. " changed meanwhile, so it and the map changes after it did not go in."
			stopped = note
			return nil
		end
	end
	return nil
end
local putMap: (m: any) -> ()
putMap = function(m: any)
	if busy then nextMap, sureMap = m, "" render() return end
	nextMap = nil
	busy, sureMap, sureAll, stopped, note = true, "", false, "", "Changing the map, " .. m.name .. ": " .. m.about
	render()
	local d, err = get("/map", { game = ServerStorage:GetAttribute(MARK) :: string, name = m.name, key = m.key, knows = "2" })
	local need, wait = if d then lacking(d) else {}, auto
	for _, x in need do wait = wait and free(x) end
	first = {}
	if #need > 0 then
		-- its models go in first; with the switch in Settings that happens by itself
		local names = {}
		for _, x in need do table.insert(names, x.name) first[x.key] = wait end
		note = if wait then "" else "This map change copies models that are not in this place yet: " .. table.concat(names, ", ") .. ". Add them first, then click Put it in again."
		if wait then nextMap = m end
	elseif not d then note = err or "" else
		local ok, done = pcall(record, "Map change " .. m.name, function() applyMap(d) return true end)
		note = if not ok then m.name .. ": the map was not changed: " .. tostring(done) elseif not done then "Studio was busy with another change. Click again." else ""
	end
	busy = false
	findMaps()
	if all[m.name] and not nextMap then
		all[m.name] = nil
		if note ~= "" then
			local left = 0
			for _, x in maps do if all[x.name] then left += 1 end end
			if left > 0 then note ..= " It stopped there: " .. (if left == 1 then "the map change after it is" else "the " .. left .. " map changes after it are") .. " not in yet, because " .. (if left == 1 then "it" else "they") .. " may build on this one." end
			all, stopped = {}, if left > 0 then note else ""
		end
	end
	if note ~= "" then warn("[Brick Foreman] " .. note) end
	local follows = if note == "" and not nextMap then nextOfAll() else nil
	render()
	if follows then return putMap(follows) end
end

-- ------------------------------------------------------------------ models
local arrange = (function() __ARRANGE__ end)()
local function shelf(): Instance
	local f = ReplicatedStorage:FindFirstChild("Models")
	if not f then
		f = Instance.new("Folder")
		f.Name = "Models"
		f.Parent = ReplicatedStorage
	end
	return f :: Instance
end
local function keptModels(): any
	local ok, kept = pcall(function() return HttpService:JSONDecode(ServerStorage:GetAttribute(KEPT) or "{}") end)
	return if ok and type(kept) == "table" then kept else {}
end
local function findModels()
	waiting, changed, assumed = {}, {}, 0
	local kept = keptModels()
	local f = ReplicatedStorage:FindFirstChild("Models")
	local stands = {} -- put in the world by the app, which needs the model on the shelf
	for _, p in if latest and latest.placed then latest.placed else {} do stands[p.model] = true end
	for _, m in if latest then latest.models else {} do
		if m.to then -- goes in as parts, each where the game's code looks for it
			local here, others = arrange.look(m.to, m.key)
			m.others = others
			if m.old and not ServerStorage:GetAttribute(NOT_HERE) then if here == 0 then assumed += 1 end elseif here < #m.to then table.insert(waiting, m) end
			continue
		end
		local have = f and f:FindFirstChild(m.name)
		if m.old and (have or not stands[m.name]) and not (have and have:GetAttribute(MODEL)) and not ServerStorage:GetAttribute(NOT_HERE) then
			assumed += 1
		elseif m.changed and not stands[m.name] and not (have and have:GetAttribute(MODEL)) and not ServerStorage:GetAttribute(NOT_HERE) then
			if kept[m.name] == m.key then assumed += 1 else table.insert(changed, m) end
		elseif not have or have:GetAttribute(MODEL) ~= m.key then
			m.owners = have ~= nil and not have:GetAttribute(MODEL)
			table.insert(waiting, m)
		end
	end
end

local function must<T>(v: T?, err: string?): T
	if v == nil then error(err or "Something went wrong", 0) end
	return v :: T
end
-- uploads: start
-- Roblox takes a second or so for each shape and picture, and a detailed engine has over a hundred, so several go at the same time.
local AT_ONCE = 6
local uploads: { [string]: number } = plugin:GetSetting("GameMakerUploads") or {} -- fingerprint and owner to asset id. The app keeps them, so nothing is uploaded twice
local going: { [string]: boolean } = {}
local fresh: { string } = {} -- not told to the app yet
local restUntil = 0
local function owner(): (number, any, string)
	if game.CreatorType == Enum.CreatorType.Group and game.CreatorId > 0 then return game.CreatorId, Enum.AssetCreatorType.Group, "group-" .. string.format("%d", game.CreatorId) end
	local id = StudioService:GetUserId()
	return id, Enum.AssetCreatorType.User, "user-" .. string.format("%d", id)
end
local function recall()
	local id, _, name = owner()
	local d = get("/uploads", { game = tostring(ServerStorage:GetAttribute(MARK)), owner = name })
	if not d then return end
	for key, asset in pairs(d.ids) do uploads[key .. "@" .. tostring(id)] = asset end
	for _, x in fresh do -- newer than what the app knows
		local key, asset = string.match(x, "^(.-):(%d+)$")
		if key then uploads[key .. "@" .. tostring(id)] = tonumber(asset) :: number end
	end
end
local function remember()
	if #fresh == 0 then return end
	local _, _, name = owner()
	local list = fresh
	fresh = {}
	for i = 1, #list, 40 do
		local last = math.min(#list, i + 39)
		if not get("/uploads", { game = tostring(ServerStorage:GetAttribute(MARK)), owner = name, ids = table.concat(list, ",", i, last) }) then
			for k = i, last do table.insert(fresh, list[k]) end -- told later
		end
	end
end
-- Tries again when Roblox asks to slow down; then all of them wait.
local function patiently(what: string, go: () -> (any, string?)): any
	local limits, others = 0, 0
	while true do
		while os.clock() < restUntil do task.wait(0.5) end
		local ok, value, why = pcall(go)
		if ok and value then return value end
		why = tostring(if ok then why else value)
		local low = string.lower(why :: string)
		local slow = false
		for _, word in { "ratelimit", "rate limit", "too many", "throttl", "429", "exceeded limit" } do slow = slow or string.find(low, word, 1, true) ~= nil end
		if slow and limits < 40 then
			limits += 1
			restUntil = math.max(restUntil, os.clock() + 15)
			progress("Roblox asked to slow down. This goes on by itself in a moment.")
		elseif string.find(low, "uploadfailed", 1, true) and others < 2 then
			others += 1
			task.wait(5)
		else
			error(what .. ": " .. why, 0)
		end
	end
end
local function ask(path: string, query: { [string]: string }): any
	return patiently("The app did not send a shape", function() return get(path, query) end)
end
local function upload(key: string, name: string, kind: Enum.AssetType, make: () -> any): number
	local id, who = owner()
	local slot = key .. "@" .. tostring(id)
	while going[slot] do task.wait() end -- the same shape in another part of the model
	if uploads[slot] then return uploads[slot] end
	going[slot] = true
	local ok, result = pcall(function()
		local object = make()
		local fine, value = pcall(patiently, "Roblox did not take " .. name, function()
			local said, asset = AssetService:CreateAssetAsync(object, kind, { Name = string.sub(name, 1, 50), Description = "Made in Brick Foreman", CreatorId = id, CreatorType = who })
			if said ~= Enum.CreateAssetResult.Success then return nil, tostring(said) .. " " .. tostring(asset or "") end
			return asset, nil
		end)
		pcall(function() object:Destroy() end)
		if not fine then error(value, 0) end
		return value
	end)
	going[slot] = nil :: any
	if not ok then error(result, 0) end
	uploads[slot] = result :: any
	table.insert(fresh, key .. ":" .. string.format("%d", result :: any))
	if #fresh >= 10 then remember() end
	return result :: any
end
-- Several at the same time. The first mistake ends it, once those under way are done.
local function each(list: { any }, work: (any) -> ())
	local at, open, wrong = 0, 0, nil :: any
	local function hand()
		open += 1
		while at < #list and not wrong do
			at += 1
			local ok, err = pcall(work, list[at])
			if not ok then wrong = wrong or err end
		end
		open -= 1
	end
	for _ = 2, math.min(AT_ONCE, #list) do task.spawn(hand) end
	hand()
	while open > 0 do task.wait() end
	if wrong then error(wrong, 0) end
end
-- uploads: end
local function editableMesh(d: any): any
	local ok, mesh = pcall(function()
		local m = AssetService:CreateEditableMesh()
		local V, U, N, T = d.verts, d.uvs, d.normals, d.tris
		local vid, uid, nid = {}, {}, {}
		for i = 0, #V // 3 - 1 do
			vid[i] = m:AddVertex(Vector3.new(V[3 * i + 1], V[3 * i + 2], V[3 * i + 3]))
			uid[i] = m:AddUV(Vector2.new(U[2 * i + 1], U[2 * i + 2]))
			nid[i] = m:AddNormal(Vector3.new(N[3 * i + 1], N[3 * i + 2], N[3 * i + 3]))
		end
		for t = 1, #T, 3 do
			local a, b, c = T[t], T[t + 1], T[t + 2]
			local f = m:AddTriangle(vid[a], vid[b], vid[c])
			m:SetFaceUVs(f, { uid[a], uid[b], uid[c] })
			m:SetFaceNormals(f, { nid[a], nid[b], nid[c] })
		end
		return m
	end)
	if not ok then error(tostring(mesh) .. " If Studio says this is not allowed, turn on File, Experience Settings, Security, Allow Mesh / Image APIs.", 0) end
	return mesh
end
local B64 = {}
for i = 1, 64 do B64[string.byte("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/", i)] = i - 1 end
local function decode(s: string): buffer
	local pad = if string.sub(s, -2) == "==" then 2 elseif string.sub(s, -1) == "=" then 1 else 0
	local len = (#s // 4) * 3 - pad
	local out, o = buffer.create(len), 0
	for i = 1, #s, 4 do
		local a, b, c, d = string.byte(s, i, i + 3)
		local v = B64[a] * 262144 + B64[b] * 4096 + (B64[c] or 0) * 64 + (B64[d] or 0)
		if o < len then buffer.writeu8(out, o, v // 65536) end
		if o + 1 < len then buffer.writeu8(out, o + 1, v // 256 % 256) end
		if o + 2 < len then buffer.writeu8(out, o + 2, v % 256) end
		o += 3
	end
	return out
end
local function editableImage(d: any): any
	local im = AssetService:CreateEditableImage({ Size = Vector2.new(d.w, d.h) })
	im:WritePixelsBuffer(Vector2.zero, Vector2.new(d.w, d.h), decode(d.rgba))
	return im
end
-- shapes: end
local MAPS = { color = "ColorMapContent", normal = "NormalMapContent", roughness = "RoughnessMapContent", metalness = "MetalnessMapContent" }
local function surfaceOf(part: any, m: any, mark: string, pc: any, label: string)
	if not next(pc.maps) then return end
	local look = Instance.new("SurfaceAppearance")
	for kind, image in pairs(pc.maps) do
		local asset = upload(image, label .. " " .. kind, Enum.AssetType.Image, function() return editableImage(ask("/image", { game = mark, key = m.key, part = image })) end)
		local surface: any = look
		surface[MAPS[kind]] = Content.fromUri("rbxassetid://" .. tostring(asset))
	end
	look.AlphaMode = if pc.alpha then Enum.AlphaMode.Transparency else Enum.AlphaMode.Overlay
	look.Parent = part
end

-- what is on Roblox now, so agents' test copies can show it while playing
local function tellAdded(mark: string, ids: { string })
	for i = 1, #ids, 40 do get("/added", { game = mark, ids = table.concat(ids, ",", i, math.min(#ids, i + 39)) }) end
end
local rest = 0 -- how many models come after this one
-- Makes the part of every piece, several at the same time. The place only changes once all of it worked.
local function partsOf(m: any, mark: string, list: { any }, label: (any) -> string): { [any]: any }
	local made, done, ids = {}, 0, {}
	recall()
	local ok, err = pcall(each, list, function(pc)
		local function shape(): number return upload(pc.key, label(pc), Enum.AssetType.Mesh, function() return editableMesh(ask("/mesh", { game = mark, key = m.key, part = pc.key })) end) end
		local slot = pc.key .. "@" .. tostring((owner()))
		local had = uploads[slot]
		local id = shape()
		local function part(): any return patiently(m.name, function() return AssetService:CreateMeshPartAsync(Content.fromAssetId(id), if pc.shape then { CollisionFidelity = (Enum.CollisionFidelity :: any)[pc.shape] } else {}), nil end) end
		local fine, p = pcall(part)
		if not fine then
			if not had then error(p, 0) end
			if uploads[slot] == had then uploads[slot] = nil :: any end -- it was uploaded once, but Roblox does not have it any more
			id = shape()
			p = part()
		end
		surfaceOf(p, m, mark, pc, label(pc))
		made[pc] = p
		table.insert(ids, pc.key .. ":" .. string.format("%d", id))
		done += 1
		progress("Adding " .. m.name .. " (" .. done .. " of " .. #list .. ")" .. (if rest > 0 then ", then " .. rest .. " more" else ""))
	end)
	pcall(remember)
	if not ok then error(err, 0) end
	tellAdded(mark, ids)
	return made
end
local function buildParts(m: any, mark: string, groups: { any }): { any }
	local list, made = {}, {}
	local function collect(g: any) for _, pc in g.pieces do table.insert(list, pc) end for _, c in g.models do collect(c) end end
	for _, g in groups do collect(g) end
	local parts = partsOf(m, mark, list, function(pc) return m.name .. " " .. pc.object end)
	for _, g in groups do table.insert(made, { group = g, model = arrange.build(g, function(pc) return parts[pc] end) }) end
	return made
end
local function buildModel(m: any): any
	local mark = ServerStorage:GetAttribute(MARK) :: string
	progress("Adding " .. m.name)
	local data = must(get("/model", { game = mark, key = m.key }))
	if data.groups then return buildParts(m, mark, data.groups) end
	local parts = partsOf(m, mark, data.pieces, function(pc) return m.name .. " " .. pc.name end)
	local model = Instance.new("Model")
	model.Name = m.name
	for _, pc in data.pieces do
		local part = parts[pc]
		part.Name = pc.name
		part.Anchored = true
		part.CFrame = CFrame.new(pc.at[1], pc.at[2], pc.at[3])
		part.PivotOffset = CFrame.new(pc.pivot[1], pc.pivot[2], pc.pivot[3])
		part.Color = Color3.new(pc.color[1], pc.color[2], pc.color[3])
		part.Material = if pc.metal then Enum.Material.Metal else Enum.Material.SmoothPlastic
		part.Transparency = pc.transparency
		pcall(function() (part :: any).DoubleSided = pc.doubleSided end)
		part:SetAttribute(PIECE, true)
		part.Parent = model
	end
	model.WorldPivot = CFrame.new() -- the model's own origin, usually the middle of its underside
	model:SetAttribute(MODEL, m.key)
	return model
end
local function addModels(list: { any })
	if busy then return end
	busy = true
	local todo, failed = table.clone(list), nil
	table.sort(todo, function(a, b) return (a.size or 0) < (b.size or 0) end)
	for i, m in todo do
		rest = math.max(#todo, #waiting) - i
		lost = false
		local ok, made = pcall(buildModel, m)
		if ok then
			refused[m.key] = nil
			local placed = record("Add " .. m.name, function()
				if m.to then
					for _, x in made do arrange.put(x.group, x.model, m.key) end
					return true
				end
				local old = shelf():FindFirstChild(m.name)
				if old then
					-- scripts and other things the owner put on the old version move along
					arrange.carry(old, made, {})
					for k, a in pairs(old:GetAttributes()) do if k ~= MODEL then made:SetAttribute(k, a) end end
					old.Parent = nil -- not Destroy, which Undo could not bring back
				end
				made.Parent = shelf()
				return true
			end)
			if not placed then failed = "Studio was busy with another change. Click again." end
		else
			failed = tostring(made)
			if not lost then refused[m.key] = failed end -- with the app back it goes on by itself
			break
		end
	end
	if latest then
		local ok, done = pcall(record, "Place models", function() return placeModels(latest, false, false) end)
		due = not (ok and done)
		if not ok then failed = "Could not place the models: " .. tostring(done) end
	end
	busy = false
	findModels()
	note = failed or ""
	if failed then warn("[Brick Foreman] " .. failed) end
	render()
end

-- ------------------------------------------------------------------ panel
local toolbar = plugin:CreateToolbar("Brick Foreman")
local button = toolbar:CreateButton("GameMakerPanel", "Show what is synced with Brick Foreman", "", "Brick Foreman")
button.ClickableWhenViewportHidden = true
local widget = plugin:CreateDockWidgetPluginGuiAsync("RobloxGameMaker", DockWidgetPluginGuiInfo.new(Enum.InitialDockState.Right, false, false, 300, 320, 240, 160))
widget.Title = "Brick Foreman"
local page = Instance.new("ScrollingFrame")
page.Size = UDim2.fromScale(1, 1)
page.CanvasSize = UDim2.new()
page.AutomaticCanvasSize = Enum.AutomaticSize.Y
page.ScrollBarThickness = 6
page.BorderSizePixel = 0
page.Parent = widget
local pad = Instance.new("UIPadding")
pad.PaddingTop, pad.PaddingBottom, pad.PaddingLeft, pad.PaddingRight = UDim.new(0, 12), UDim.new(0, 12), UDim.new(0, 12), UDim.new(0, 12)
pad.Parent = page
local column = Instance.new("UIListLayout")
column.Padding = UDim.new(0, 8)
column.SortOrder = Enum.SortOrder.LayoutOrder
column.Parent = page

local shown: { GuiObject } = {}
local function row(class: string, text: string, bold: boolean?): any
	local theme = (settings() :: any).Studio.Theme
	local t: any = Instance.new(class :: any)
	t.Size = UDim2.new(1, 0, 0, 0)
	t.AutomaticSize = Enum.AutomaticSize.Y
	t.Text = text
	t.TextWrapped = true
	t.TextSize = 15
	t.Font = if bold then Enum.Font.SourceSansBold else Enum.Font.SourceSans
	t.LayoutOrder = #shown
	if class == "TextButton" then
		t.BackgroundColor3 = theme:GetColor(Enum.StudioStyleGuideColor.DialogMainButton)
		t.TextColor3 = theme:GetColor(Enum.StudioStyleGuideColor.DialogMainButtonText)
		local p = Instance.new("UIPadding")
		p.PaddingTop, p.PaddingBottom = UDim.new(0, 7), UDim.new(0, 7)
		p.Parent = t
	else
		t.BackgroundTransparency = 1
		t.TextXAlignment = Enum.TextXAlignment.Left
		t.TextColor3 = theme:GetColor(Enum.StudioStyleGuideColor.MainText)
	end
	t.Parent = page
	table.insert(shown, t)
	return t
end

local tick: () -> ()
local games: { any }? = nil
render = function()
	if not widget.Enabled then return end
	page.BackgroundColor3 = (settings() :: any).Studio.Theme:GetColor(Enum.StudioStyleGuideColor.MainBackground)
	for _, g in shown do g:Destroy() end
	shown = {}
	if not ServerStorage:GetAttribute(MARK) then
		row("TextLabel", "This place is not connected", true)
		row("TextLabel", "Connect it to a game from the app, and work you approve there goes into this place. What is already here stays.")
		if note ~= "" then row("TextLabel", note) end
		if not games then
			row("TextButton", "Choose a game").Activated:Connect(function()
				local d, err = get("/games")
				games, note = d and d.games, err or ""
				render()
			end)
		else
			for _, g in games :: { any } do
				row("TextButton", "Connect to " .. g.name).Activated:Connect(function()
					ServerStorage:SetAttribute(MARK, g.id)
					games, rev, note, keepWorld = nil, "", "", true
					tick()
				end)
			end
			if #(games :: { any }) == 0 then row("TextLabel", "There are no games in the app yet.") end
		end
		return
	end
	row("TextLabel", if latest then latest.name else "Connecting", true)
	line = nil
	if note ~= "" then line = row("TextLabel", note) elseif latest then row("TextLabel", "In sync. Work you approve goes in by itself. Save the place as usual.") end
	if #waiting > 0 then
		local names, whole, others = {}, 0, 0
		if auto then for _, m in waiting do if refused[m.key] and refused[m.key] ~= note then row("TextLabel", m.name .. " could not go in by itself: " .. refused[m.key]) end end end
		for _, m in waiting do
			table.insert(names, if m.to then m.name .. " (" .. #m.to .. " parts)" else m.name)
			if m.to then others += m.others or 0 else whole += 1 end
		end
		row("TextLabel", "New models: " .. table.concat(names, ", "), true)
		row("TextLabel", (if whole == #waiting then "They go into ReplicatedStorage, Models." elseif whole == 0 then "Their parts go where your game's code looks for them." else "They go into ReplicatedStorage, Models, and the ones with parts go where your game's code looks for them.") .. (if others > 0 then " " .. others .. (if others == 1 then " model that is there already is" else " models that are there already are") .. " replaced. It is one step in Undo until you close Studio." else "") .. " Their meshes and pictures are uploaded to your Roblox account. If the game does not need some of them, say so in Brick Foreman, under Open game in Studio.")
		local alone = false
		for _, m in waiting do alone = alone or free(m) end
		if auto and alone then row("TextLabel", "They go in by themselves, one after another. Keep this place open until they are in, then save it.") end
		if not busy then row("TextButton", if #waiting == 1 then "Add 1 model" else "Add " .. #waiting .. " models").Activated:Connect(function() addModels(waiting) end) end
	end
	if #changed > 0 then
		local names = {}
		for _, m in changed do table.insert(names, m.name) end
		row("TextLabel", "Changed files: " .. table.concat(names, ", "), true)
		row("TextLabel", "Your game had " .. (if #changed == 1 then "this model when you imported it, and its file" else "these models when you imported it, and their files") .. " changed since. What is in this place stays as it is. Adding puts the changed version into ReplicatedStorage, Models, as an extra copy, and uploads its meshes and pictures to your Roblox account.")
		if not busy then
			row("TextButton", "Keep what is here").Activated:Connect(function()
				record("Keep models", function()
					local kept = keptModels()
					for _, m in changed do kept[m.name] = m.key end
					ServerStorage:SetAttribute(KEPT, HttpService:JSONEncode(kept))
					return true
				end)
				findModels()
				render()
			end)
			row("TextButton", if #changed == 1 then "Add the changed model" else "Add " .. #changed .. " changed models").Activated:Connect(function() addModels(changed) end)
		end
	end
	if #maps == 0 then stopped = "" end
	if stopped ~= "" and stopped ~= note then row("TextLabel", stopped) end
	local open = {}
	for _, m in maps do if all[m.name] ~= m.key and not (nextMap and nextMap.name == m.name) then table.insert(open, m) end end
	if #open > 1 and not next(all) then
		row("TextLabel", #open .. " map changes are approved", true)
		if sureAll then
			local says = {}
			for _, m in open do table.insert(says, m.name .. " " .. m.says) end
			row("TextLabel", "Save a copy of your place first: File, Download a Copy. They go in one after another:\n" .. table.concat(says, "\n") .. "\nEach is one step in Undo until you close Studio.")
			row("TextButton", "I have a copy, put them all in").Activated:Connect(function()
				sureAll, all = false, {}
				for _, m in open do all[m.name] = m.key end
				putMap(open[1])
			end)
			row("TextButton", "Not now").Activated:Connect(function() sureAll = false render() end)
		else
			row("TextButton", "Add all " .. #open .. " map changes").Activated:Connect(function() sureAll, sureMap = true, "" render() end)
		end
	end
	for _, m in maps do
		row("TextLabel", "Map change " .. m.name .. ": " .. m.about, true) -- the name of its file, which is what agents call it
		if sureMap == m.name then
			row("TextLabel", "Save a copy of your place first: File, Download a Copy. This " .. m.says .. ". It is one step in Undo until you close Studio.")
			row("TextButton", "I have a copy, change my map").Activated:Connect(function() putMap(m) end)
			row("TextButton", "Not now").Activated:Connect(function() sureMap = "" render() end)
		else
			local queued = all[m.name] == m.key
			row("TextLabel", if nextMap and nextMap.name == m.name then (if next(first) then "Goes into your map as soon as the models it uses are in." else "Goes into your map as soon as this model is done.") elseif queued then "Goes into your map after the ones before it." else "Approved, but not in this place yet. Your map only changes when you click Put it in.")
			if not queued and not (nextMap and nextMap.name == m.name) then
				row("TextButton", "Put it in").Activated:Connect(function() sureMap, sureAll = m.name, false render() end)
				row("TextButton", "My map already has this").Activated:Connect(function()
					if busy then note = "Click that again when the models are in." render() return end
					record("Map change " .. m.name .. " is here", function()
						local done = mapsDone()
						done[m.name] = m.key
						ServerStorage:SetAttribute(MAPS_DONE, HttpService:JSONEncode(done))
						return true
					end)
					findMaps()
					render()
				end)
			end
		end
	end
	if assumed > 0 then
		row("TextLabel", (if assumed == 1 then "1 model was" else assumed .. " models were") .. " in the game when you imported it, so " .. (if assumed == 1 then "it counts" else "they count") .. " as already in this place.")
		row("TextButton", if assumed == 1 then "It is not in this place" else "They are not in this place").Activated:Connect(function() ServerStorage:SetAttribute(NOT_HERE, true) findModels() render() end)
	elseif ServerStorage:GetAttribute(NOT_HERE) and not busy then
		row("TextButton", "The models from before the import are here").Activated:Connect(function() ServerStorage:SetAttribute(NOT_HERE, nil) findModels() render() end)
	end
	if brought ~= "" then row("TextLabel", brought) end
	if #edited > 0 then
		row("TextLabel", "Scripts changed here", true)
		row("TextLabel", table.concat(edited, "\n"))
		if next(own) then
			row("TextLabel", "Only this place has these changes. Bring them into the app, so that agents work with them too.")
			row("TextButton", "Bring them into the app").Activated:Connect(function()
				if busy then note = "Click that again when the models are in." render() return end
				busy = true -- no rounds in between, which would only send what is not being typed
				findEdits()
				for inst, e in pairs(own) do
					local _, err = post("/edit", { path = e.path, base = tostring(inst:GetAttribute(SOURCE) or ""), source = e.text })
					if err then busy, brought, broughtAt = false, err, looks render() return end
				end
				local v, err = post("/bring", {})
				busy, brought, broughtAt = false, if v then tostring(v.said) else err or "", looks
				render()
			end)
		end
		row("TextButton", "Replace with the app's version").Activated:Connect(function()
			if latest and not busy then
				if not record("Use the app's version", function() return sync(latest, true) end) then note = "Studio was busy with another change. Click again." end
				render()
			end
		end)
	end
	if #missing > 0 then
		row("TextLabel", "Placed in the game, but not in this place", true)
		row("TextLabel", table.concat(missing, ", ", 1, math.min(#missing, 40)) .. (if #missing > 40 then " and " .. #missing - 40 .. " more" else ""))
		row("TextButton", "Place them here").Activated:Connect(function()
			if latest and not busy then
				if not record("Place models", function() return placeModels(latest, false, true) end) then note = "Studio was busy with another change. Click again." end
				render()
			end
		end)
	end
	row("TextButton", "Disconnect this place").Activated:Connect(function()
		ServerStorage:SetAttribute(MARK, nil)
		rev, latest, edited, waiting, changed, maps, missing, due, note, nextMap = "", nil, {}, {}, {}, {}, {}, false, "", nil
		all, sureAll, sureMap, stopped = {}, false, "", ""
		leftover, scripts, own = {}, {}, {}
		render()
	end)
end
button.Click:Connect(function()
	widget.Enabled = not widget.Enabled
	render()
end)
widget:GetPropertyChangedSignal("Enabled"):Connect(function() button:SetActive(widget.Enabled) end)

local function addByItself()
	if not auto or busy or rounds < 3 then return end
	local list = {}
	for _, m in waiting do if free(m) then table.insert(list, m) end end
	table.sort(list, function(a, b)
		if (first[a.key] == true) ~= (first[b.key] == true) then return first[a.key] == true end
		return (a.size or 0) < (b.size or 0)
	end)
	if list[1] then addModels({ list[1] }) end -- one each round, so approved scripts still come in between
end

-- ------------------------------------------------------------------ main loop
local asking = false
tick = function()
	local mark = ServerStorage:GetAttribute(MARK)
	if type(mark) ~= "string" or busy or asking then return end
	asking = true
	local before = rev .. note .. assumed .. "/" .. #changed .. "/" .. #waiting .. #edited .. "/" .. #missing .. "/" .. #maps
	looks += 1
	if brought ~= "" and looks - broughtAt > 15 then brought = "" render() end
	if looks % 3 == 0 then findEdits() end
	local mapNames = {}
	for _, m in maps do table.insert(mapNames, m.name) end
	local names = {}
	for i = 1, math.min(#waiting, 150) do names[i] = waiting[i].name end
	local said = note
	if auto and said == "" then for _, m in waiting do if refused[m.key] then said = m.name .. " could not go in by itself: " .. refused[m.key] end end end
	local v, err = get("/sync", { game = mark, place = tostring(game.PlaceId), rev = rev, edited = table.concat(edited, "\n"), models = tostring(#waiting), waiting = table.concat(names, "\n"), texts = editsText(), owner = select(3, owner()), maps = table.concat(mapNames, "\n"), note = said })
	asking = false
	if ServerStorage:GetAttribute(MARK) ~= mark or busy then return end
	if v then
		auto, rounds = v.auto == true, rounds + 1
		if #fresh > 0 then pcall(remember) end
	end
	if not v then
		note = err or ""
	elseif v.items then
		local ok, done = pcall(record, "Sync", function() 
			local hold = keepWorld -- the map of a place that was just connected is the owner's
			local synced = sync(v, false)
			return placeModels(v, hold, false) or synced
		end)
		if not ok then
			note = "Could not update the place: " .. tostring(done)
			if string.find(tostring(done), "capability") or string.find(tostring(done), "ermission") or string.find(tostring(done), "Source") then note ..= " Allow this plugin to change scripts under Plugins, Manage Plugins." end
		elseif done then
			latest, rev, note, due = v, v.rev, "", false
			for _, s in v.skipped do warn("[Brick Foreman] Not synced: " .. s) end
			for _, s in v.problems do warn("[Brick Foreman] " .. s) end
		end
	else
		note = ""
		if due and latest then
			local ok, done = pcall(record, "Place models", function() return placeModels(latest, false, false) end)
			due = not (ok and done)
		end
	end
	findModels()
	findMaps()
	if before ~= rev .. note .. assumed .. "/" .. #changed .. "/" .. #waiting .. #edited .. "/" .. #missing .. "/" .. #maps then render() end
	if not busy and next(all) and (not nextMap or all[nextMap.name]) then
		nextMap = nextOfAll()
		if not nextMap then all = {} render() end
	end
	if nextMap and not busy then
		local still = nil
		for _, m in maps do if m.name == nextMap.name and m.key == nextMap.key then still = m end end
		nextMap = nil
		if still then putMap(still) else render() end
	end
	for _, path in v and v.send or {} do
		for inst, e in pairs(own) do if e.path == path and e.still then post("/edit", { path = path, base = tostring(inst:GetAttribute(SOURCE) or ""), source = e.text }) end end
	end
	if v then addByItself() end
end

local alive = true
plugin.Unloading:Connect(function() alive = false end)
render()
-- While something goes in there are no rounds, so the app hears in another way that this place is still open.
task.spawn(function()
	while alive do
		task.wait(3)
		local mark = ServerStorage:GetAttribute(MARK)
		if busy and type(mark) == "string" then get("/here", { game = mark }) end
	end
end)
task.spawn(function()
	while alive do
		tick()
		task.wait(if note == "" then 2 else 5)
	end
end)
