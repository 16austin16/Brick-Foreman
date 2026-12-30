-- Run once by Studio in a throwaway copy of the owner's place: puts one version of the game's files over what is in it.
-- It writes down how to take everything back, so that an agent's open window can go on to its next version without starting again.
local HttpService: any = game:GetService("HttpService")
local ServerStorage = game:GetService("ServerStorage")
local AssetService: any = game:GetService("AssetService")
ServerStorage:SetAttribute("GameMakerGame", nil) -- so the Brick Foreman plugin leaves this copy alone
local applyMap = (function() __MAPS__ end)()
local arrange = (function() __ARRANGE__ end)()
local makeAnimation = (function() __ANIMATE__ end)()
local MAKE: { [string]: (v: any) -> any } = {
	v = function(v) return v end,
	enum = function(v) return v end,
	v3 = function(v) return Vector3.new(v[1], v[2], v[3]) end,
	v2 = function(v) return Vector2.new(v[1], v[2]) end,
	c3 = function(v) return Color3.new(v[1], v[2], v[3]) end,
	cf = function(v) return CFrame.new(table.unpack(v)) end,
	udim2 = function(v) return UDim2.new(v[1], v[2], v[3], v[4]) end,
}
type Steps = { () -> () }
local rested = os.clock()
local function pause()
	if os.clock() - rested > 0.1 then
		task.wait()
		rested = os.clock()
	end
end
local function takeBack(steps: Steps)
	for i = #steps, 1, -1 do
		steps[i]()
		steps[i] = nil :: any
		pause()
	end
end
local rest: Steps, maps: { any } = {}, {} -- how to take back everything but the map changes, and those one by one
local made: { [string]: any }, kits: { [string]: any } = {}, {} -- models that were built already

local function later(f: () -> ()) table.insert(rest, f) end
local function set(inst: any, name: string, v: any)
	local old = inst[name]
	inst[name] = v
	later(function() inst[name] = old end)
end
local function new(inst: any, parent: any): any
	inst.Parent = parent
	later(function() inst:Destroy() end)
	return inst
end
local function away(inst: any)
	local parent = inst.Parent
	inst.Parent = nil
	later(function() inst.Parent = parent end)
end

local function run(work: any)
	local problems, blocks = 0, false
	local stands = work.stands
	local function step(text: string) ServerStorage:SetAttribute("BrickForemanStep", text) end
	takeBack(rest)
	ServerStorage:SetAttribute("BrickForemanBlocks", nil)

	-- making the game's models from its files
	local function get(model: string, part: string): any
		HttpService.HttpEnabled = true
		local r = HttpService:RequestAsync({ Url = stands.url .. "?model=" .. HttpService:UrlEncode(model) .. "&part=" .. HttpService:UrlEncode(part), Method = "GET", Headers = { ["X-Test-Data"] = stands.key } })
		if not r.Success then error(r.Body, 0) end
		return HttpService:JSONDecode(r.Body)
	end
	local function meshOf(d: any): any
		local m, V, U, N, T = AssetService:CreateEditableMesh(), d.verts, d.uvs, d.normals, d.tris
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
	end
	local images: { [string]: any } = {}
	-- One shape: from a file next to Studio's own, from Roblox when the owner added it, or made here. Only the last kind is forgotten when Play starts.
	local function meshPart(key: string, pc: any): (any, boolean)
		local how = { CollisionFidelity = (Enum.CollisionFidelity :: any)[pc.shape or "Default"] }
		local folder = stands.models[key].folder
		for _, uri in { if folder then "rbxasset://" .. folder .. "/" .. pc.key .. ".mesh" else "", if pc.asset then "rbxassetid://" .. pc.asset else "" } do
			if uri == "" then continue end
			local ok, part = pcall(function() return AssetService:CreateMeshPartAsync((Content :: any).fromUri(uri), how) end)
			if ok then return part, true end
		end
		return AssetService:CreateMeshPartAsync((Content :: any).fromObject(meshOf(get(key, pc.key))), how), false
	end
	local function paint(key: string, part: any, pc: any)
		local color, folder = pc.maps.color, stands.models[key].folder
		if not color then return end
		if folder then
			part.TextureContent = (Content :: any).fromUri("rbxasset://" .. folder .. "/" .. color .. ".png")
			return
		end
		if not images[key .. color] then
			local d = get(key, color)
			local size = Vector2.new(d.w, d.h)
			local im: any = AssetService:CreateEditableImage({ Size = size })
			im:WritePixelsBuffer(Vector2.zero, size, (game:GetService("EncodingService") :: any):Base64Decode(buffer.fromstring(d.rgba)))
			images[key .. color] = im
		end
		part.TextureContent = (Content :: any).fromObject(images[key .. color])
	end
	-- All shapes of a model at the same time: each one waits for Studio most of the time.
	local function shape(key: string, pieces: { any }): ({ [any]: any }, boolean)
		local parts, open, lasting, wrong = {}, #pieces, true, nil :: any
		for _, pc in pieces do
			task.spawn(function()
				local ok, err = pcall(function()
					local part, stays = meshPart(key, pc)
					paint(key, part, pc)
					parts[pc] = part
					lasting = lasting and stays
				end)
				if not ok then wrong = err end
				open -= 1
			end)
		end
		while open > 0 do task.wait() end
		if wrong then error(wrong, 0) end
		return parts, lasting
	end
	local function modelOf(key: string): any
		if made[key] ~= nil then return made[key] end
		-- what the owner added already is on Roblox, so it also keeps its shape while playing
		local shelf = game:GetService("ReplicatedStorage"):FindFirstChild("Models")
		for _, c in if shelf then shelf:GetChildren() else {} do
			if c:IsA("Model") and c:GetAttribute("GameMakerModel") == key then
				made[key] = c
				return c
			end
		end
		local ok, result = pcall(function()
			local model, pieces = Instance.new("Model"), stands.models[key].pieces
			local parts, lasting = shape(key, pieces)
			for _, pc in pieces do
				local part = parts[pc]
				part.Name = pc.name
				part.Anchored = true
				part.CFrame = CFrame.new(pc.at[1], pc.at[2], pc.at[3])
				part.Color = Color3.new(pc.color[1], pc.color[2], pc.color[3])
				part.Material = if pc.metal then Enum.Material.Metal else Enum.Material.SmoothPlastic
				part.Transparency = pc.transparency
				pcall(function() part.DoubleSided = pc.doubleSided end)
				part.Parent = model
			end
			model.WorldPivot = CFrame.new()
			if not lasting then model:SetAttribute("BrickForemanEditOnly", true) end
			return model
		end)
		if not ok then
			warn("[Brick Foreman] A model is shown as a plain block: " .. tostring(result))
			problems += 1
			return nil
		end
		made[key] = result
		return result
	end
	-- One of the game's models by where the game keeps it, below ReplicatedStorage, and what to look for inside it.
	local function ours(path: { string }): (any, { string }?, { string })
		local function within(to: { string }, from: number): boolean
			for i = from, #to do if to[i] ~= path[i - from + 1] then return false end end
			return #path >= #to - from + 1
		end
		if stands then
			for _, m in stands.parts do for _, to in m.to do if to[1] == "ReplicatedStorage" and within(to, 2) then return m, to, { table.unpack(path, #to) } end end end
			for _, m in stands.shelf do if within({ "Models", m.name }, 1) then return m, nil, { table.unpack(path, 3) } end end
			for _, m in stands.placed do if within({ "Models", m.model }, 1) then return m, nil, { table.unpack(path, 3) } end end
		end
		return nil, nil, {}
	end
	local function kitOf(m: any): any
		if not kits[m.key] then
			step("the parts of " .. m.name)
			local groups, pieces = stands.models[m.file].groups, {}
			local function gather(g: any)
				for _, pc in g.pieces do table.insert(pieces, pc) end
				for _, c in g.models do gather(c) end
			end
			for _, g in groups do gather(g) end
			local parts, lasting = shape(m.file, pieces)
			local ready = {}
			for _, g in groups do table.insert(ready, { g, arrange.build(g, function(pc) return parts[pc] end) }) end
			kits[m.key] = { ready = ready, lasting = lasting }
		end
		return kits[m.key]
	end
	-- Map changes come before the models, so one that copies a model this copy does not have yet gets it from here.
	local plain = false
	local function modelAt(path: { string }): any
		local m, to, inside = ours(path)
		if not m or (to and arrange.look({ to }, m.key) == 1) then return nil end
		local at: any = nil
		if to then
			local kit = kitOf(m)
			for _, x in kit.ready do if x[1].name == to[#to] and table.concat(x[1].path, "\0") == table.concat(to, "\0", 1, #to - 1) then at = x[2] end end
			plain = plain or not kit.lasting
		else
			at = modelOf(m.key)
			plain = plain or (at ~= nil and at:GetAttribute("BrickForemanEditOnly") == true)
		end
		for _, name in inside do at = at and at:FindFirstChild(name) end
		return at
	end
	-- changes to the map that are not in this copy yet. The ones in front that stayed the same are still there.
	local same = 0
	while same < #maps and work.maps[same + 1] and maps[same + 1].name == work.maps[same + 1].name and maps[same + 1].key == work.maps[same + 1].key do same += 1 end
	for i = #maps, same + 1, -1 do
		takeBack(maps[i].undo)
		maps[i] = nil
	end
	local done: any = {}
	pcall(function() done = HttpService:JSONDecode(ServerStorage:GetAttribute("GameMakerMaps") or "{}") end)
	local http = HttpService.HttpEnabled
	for i = same + 1, #work.maps do
		local m = work.maps[i]
		local at = { name = m.name, key = m.key, undo = {} :: Steps, bad = false, plain = false }
		maps[i] = at
		if done[m.name] then continue end
		local function tell(part: number) step(string.format("map change %d of %d, %d%%", i, #work.maps, math.floor(part * 100))) end
		tell(0)
		task.wait()
		local ok, err = pcall(applyMap, m, tell, function(f: () -> ()) table.insert(at.undo, f) end, modelAt)
		at.plain, plain = plain, false
		if ok then print("[Brick Foreman] The map change " .. m.name .. " is in.") else
			warn("[Brick Foreman] The map change " .. m.name .. " did not work: " .. tostring(err))
			at.bad = true
		end
	end
	HttpService.HttpEnabled = http
	for _, m in maps do
		if m.bad then problems += 1 end
		if m.plain then ServerStorage:SetAttribute("BrickForemanBlocks", true) end
	end

	-- the game's own files
	local function find(parent: Instance, item: any, used: { [Instance]: boolean }): Instance?
		for _, c in parent:GetChildren() do
			if not used[c] and c.Name == item.n and c.ClassName == item.c then return c end
		end
		return nil
	end
	local function walk(parent: Instance, list: { any })
		local used = {}
		for _, item in list do
			local inst = find(parent, item, used)
			if inst and item.k[1] and item.k[1].n == "StandIn" then used[inst] = true continue end -- the real model stands here already
			if not inst then
				-- a script that became another kind of script: the old one must not run as well
				if item.s then for _, c in parent:GetChildren() do if c.Name == item.n and c:IsA("LuaSourceContainer") and not used[c] then away(c) break end end end
				local ok, fresh = pcall(function() return Instance.new(item.c) end)
				if not ok then problems += 1 continue end
				inst = fresh
				fresh.Name = item.n
				for name, p in pairs(item.p or {}) do pcall(function() fresh[name] = MAKE[p[1]](p[2]) end) end
				new(fresh, parent)
			end
			used[inst :: Instance] = true
			if item.s and (inst :: any).Source ~= item.s then set(inst, "Source", item.s) end
			walk(inst :: Instance, item.k)
		end
	end
	-- scripts of the approved game that this version took out
	for _, path in work.gone do
		local at: Instance? = game:GetService(path[1])
		for i = 2, #path do at = at and at:FindFirstChild(path[i]) end
		if at and at:IsA("LuaSourceContainer") then away(at) end
	end
	for _, service in work.items do walk(game:GetService(service.c), service.k) end
	if work.saves then
		set(HttpService, "HttpEnabled", true)
		-- scripts that are only in the place, not in the game's files
		local pattern = "game%s*:%s*GetService%s*%(%s*[\"']DataStoreService[\"']%s*%)"
		for _, s in game:GetDescendants() do
			pcall(function()
				if s:IsA("LuaSourceContainer") and s.Name ~= "BrickForemanTestData" and string.find((s :: any).Source, pattern) then
					set(s, "Source", (string.gsub((s :: any).Source, pattern, (string.gsub(work.saves, "%%", "%%%%")))))
				end
			end)
		end
	end

	-- models: the real ones, made from the game's files only for this copy
	if stands then
		local before = HttpService.HttpEnabled
		local function put(m: any, p: any)
			m:ScaleTo(p.scale)
			m:PivotTo(CFrame.new(table.unpack(p.cf)))
		end
		local function putAgain(m: any, p: any)
			local scale, cf = m:GetScale(), m:GetPivot()
			put(m, p)
			later(function()
				m:ScaleTo(scale)
				m:PivotTo(cf)
			end)
		end
		local folder = workspace:FindFirstChild("PlacedModels")
		local wanted = {}
		for i, p in stands.placed do
			wanted[p.name] = true
			if not folder then
				folder = Instance.new("Folder")
				folder.Name = "PlacedModels"
				new(folder, workspace)
			end
			local have: any, block: any = nil, nil
			for _, c in folder:GetChildren() do
				if c:GetAttribute("GameMakerPlaced") == p.name then have = c elseif c.Name == p.name and c:FindFirstChild("StandIn") then block = c end
			end
			if have and have:GetAttribute("GameMakerModel") == p.key then
				if have:GetAttribute("GameMakerPlacedAs") ~= p.as then putAgain(have, p) end
				if block then away(block) end
			else
				if made[p.key] == nil then step(string.format("model %d of %d", i, #stands.placed)) end
				local source = modelOf(p.key)
				if source then
					local fresh = source:Clone()
					blocks = blocks or fresh:GetAttribute("BrickForemanEditOnly") == true
					fresh.Name = p.name
					put(fresh, p)
					new(fresh, folder)
					if have then away(have) end
					if block then away(block) end
				elseif have then
					putAgain(have, p)
				end
			end
		end
		if folder then
			for _, c in folder:GetChildren() do
				local name = c:GetAttribute("GameMakerPlaced")
				if name and not wanted[name] then away(c) end
			end
		end
		-- models the game's code takes from ReplicatedStorage.Models, which the owner has not added yet
		local storage: any = game:GetService("ReplicatedStorage")
		for _, m in stands.shelf do
			local shelf = storage:FindFirstChild("Models")
			local old = shelf and shelf:FindFirstChild(m.name)
			if old and old:GetAttribute("GameMakerModel") == m.key then continue end
			local source = modelOf(m.key)
			if not source then continue end
			if not shelf then
				shelf = Instance.new("Folder")
				shelf.Name = "Models"
				new(shelf, storage)
			end
			if old then away(old) end
			local fresh = source:Clone()
			fresh.Name = m.name
			fresh:SetAttribute("GameMakerModel", m.key)
			new(fresh, shelf)
			if fresh:GetAttribute("BrickForemanEditOnly") then ServerStorage:SetAttribute("BrickForemanBlocks", true) end
		end
		-- Studio forgets shapes that are not on Roblox when Play starts: then they are plain blocks
		if blocks then
			local s: any = Instance.new("Script")
			s.Name = "BrickForemanBlocks"
			s.Source = 'for _, m in workspace:WaitForChild("PlacedModels"):GetChildren() do if m:GetAttribute("BrickForemanEditOnly") then for _, p in m:GetDescendants() do if p:IsA("MeshPart") then p.TextureContent = Content.none p.Color = Color3.fromRGB(140, 153, 173) p.Material = Enum.Material.SmoothPlastic end end end end'
			new(s, game:GetService("ServerScriptService"))
			ServerStorage:SetAttribute("BrickForemanBlocks", true)
		end
		-- models that go in as parts, such as a car with its doors: the ones this copy does not have yet
		for _, m in stands.parts do
			if arrange.look(m.to, m.key) == #m.to then continue end
			local ok, err = pcall(function()
				local kit = kitOf(m)
				for _, x in kit.ready do later(arrange.put(x[1], x[2], m.key)) end
				if not kit.lasting then ServerStorage:SetAttribute("BrickForemanBlocks", true) end
			end)
			if not ok then
				warn("[Brick Foreman] The parts of " .. m.name .. " are not in this copy: " .. tostring(err))
				problems += 1
			end
		end
		HttpService.HttpEnabled = before
	end
	-- the game's own animations, under ids that only this Studio window knows
	if work.anims then
		local storage: any = game:GetService("ReplicatedStorage")
		local folder = storage:FindFirstChild("Animations")
		if not folder then
			folder = Instance.new("Folder")
			folder.Name = "Animations"
			new(folder, storage)
		end
		for _, a in work.anims do
			local ok, id = pcall(function() return game:GetService("KeyframeSequenceProvider"):RegisterKeyframeSequence(makeAnimation(a)) end)
			if not ok then
				warn("[Brick Foreman] The animation " .. a.name .. " could not be made: " .. tostring(id))
				problems += 1
				continue
			end
			local anim = folder:FindFirstChild(a.name)
			if not anim then
				anim = Instance.new("Animation")
				anim.Name = a.name
				new(anim, folder)
			end
			set(anim, "AnimationId", id)
		end
	end
	if work.quiet then
		local s: any = Instance.new("LocalScript")
		s.Name = "BrickForemanMute"
		s.Source = work.quiet
		new(s, game:GetService("ReplicatedFirst"))
	end
	ServerStorage:SetAttribute("BrickForemanStep", nil)
	ServerStorage:SetAttribute("BrickForemanReady", if problems > 0 then problems .. " things could not be made" else "ok")
	print("[Brick Foreman] Ready: " .. work.name .. ". Press Play to try it. This is a copy, so nothing you do here changes your game." .. (if problems > 0 then " " .. problems .. " things could not be made." else ""))
end

local first = HttpService:JSONDecode(__WORK__)
run(first)
-- An agent's window waits here for its next version. The app says when there is one and under which number.
if first.home then
	ServerStorage:GetAttributeChangedSignal("BrickForemanNext"):Connect(function()
		local id = ServerStorage:GetAttribute("BrickForemanNext")
		if type(id) ~= "string" then return end
		ServerStorage:SetAttribute("BrickForemanNext", nil)
		local ok, err = pcall(function()
			local before = HttpService.HttpEnabled
			HttpService.HttpEnabled = true
			local r = HttpService:RequestAsync({ Url = first.home.url .. "?next=" .. HttpService:UrlEncode(id), Method = "GET", Headers = { ["X-Test-Data"] = first.home.key } })
			HttpService.HttpEnabled = before
			if not r.Success then error(r.Body, 0) end
			print("[Brick Foreman] The next version comes in.")
			run(HttpService:JSONDecode(r.Body))
		end)
		if not ok then ServerStorage:SetAttribute("BrickForemanReady", "failed: " .. tostring(err)) end
	end)
end
