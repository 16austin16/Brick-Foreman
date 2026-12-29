-- Run once by Studio in a throwaway copy of the owner's place: puts one version of the game's files over what is in it.
local HttpService = game:GetService("HttpService")
local ServerStorage = game:GetService("ServerStorage")
ServerStorage:SetAttribute("GameMakerGame", nil) -- so the Brick Foreman plugin leaves this copy alone
local work = HttpService:JSONDecode(__WORK__)
local MAKE: { [string]: (v: any) -> any } = {
	v = function(v) return v end,
	enum = function(v) return v end,
	v3 = function(v) return Vector3.new(v[1], v[2], v[3]) end,
	v2 = function(v) return Vector2.new(v[1], v[2]) end,
	c3 = function(v) return Color3.new(v[1], v[2], v[3]) end,
	cf = function(v) return CFrame.new(table.unpack(v)) end,
	udim2 = function(v) return UDim2.new(v[1], v[2], v[3], v[4]) end,
}
local function find(parent: Instance, item: any, used: { [Instance]: boolean }): Instance?
	for _, c in parent:GetChildren() do
		if not used[c] and c.Name == item.n and c.ClassName == item.c then return c end
	end
	return nil
end
local problems = 0
local function walk(parent: Instance, list: { any })
	local used = {}
	for _, item in list do
		local inst = find(parent, item, used)
		if inst and item.k[1] and item.k[1].n == "StandIn" then used[inst] = true continue end -- the real model stands here already
		if not inst then
			-- a script that became another kind of script: the old one must not run as well
			if item.s then for _, c in parent:GetChildren() do if c.Name == item.n and c:IsA("LuaSourceContainer") and not used[c] then c:Destroy() break end end end
			local ok, made = pcall(function() return Instance.new(item.c) end)
			if not ok then problems += 1 continue end
			inst = made
			made.Name = item.n
			for name, p in pairs(item.p or {}) do pcall(function() made[name] = MAKE[p[1]](p[2]) end) end
			made.Parent = parent
		end
		used[inst :: Instance] = true
		if item.s then (inst :: any).Source = item.s end
		walk(inst :: Instance, item.k)
	end
end
-- scripts of the approved game that this version took out
for _, path in work.gone do
	local at: Instance? = game:GetService(path[1])
	for i = 2, #path do at = at and at:FindFirstChild(path[i]) end
	if at and at:IsA("LuaSourceContainer") then at:Destroy() end
end
for _, service in work.items do walk(game:GetService(service.c), service.k) end
if work.saves then
	(HttpService :: any).HttpEnabled = true
	-- scripts that are only in the place, not in the game's files
	local pattern = "game%s*:%s*GetService%s*%(%s*[\"']DataStoreService[\"']%s*%)"
	for _, s in game:GetDescendants() do
		pcall(function()
			if s:IsA("LuaSourceContainer") and s.Name ~= "BrickForemanTestData" and string.find((s :: any).Source, pattern) then
				(s :: any).Source = string.gsub((s :: any).Source, pattern, (string.gsub(work.saves, "%%", "%%%%")))
			end
		end)
	end
end
-- models standing in the world: the real ones, made from the game's files only for this copy
local stands = work.stands
if stands then
	local AssetService = game:GetService("AssetService")
	local http: any = HttpService
	local before = http.HttpEnabled
	http.HttpEnabled = true
	local function get(model: string, part: string): any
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
	-- one shape: the one on Roblox when the owner added it, or made here from the file. Those are forgotten when Play starts.
	local function meshPart(key: string, pc: any): (any, boolean)
		local how = { CollisionFidelity = (Enum.CollisionFidelity :: any)[pc.shape or "Default"] }
		if pc.asset then
			local ok, part = pcall(function() return AssetService:CreateMeshPartAsync((Content :: any).fromAssetId(pc.asset), how) end)
			if ok then return part, true end
		end
		local part: any = AssetService:CreateMeshPartAsync((Content :: any).fromObject(meshOf(get(key, pc.key))), how)
		return part, false
	end
	local function paint(key: string, part: any, pc: any)
		local color = pc.maps.color
		if not color then return end
		if not images[key .. color] then
			local d = get(key, color)
			local size = Vector2.new(d.w, d.h)
			local im: any = AssetService:CreateEditableImage({ Size = size })
			im:WritePixelsBuffer(Vector2.zero, size, (game:GetService("EncodingService") :: any):Base64Decode(buffer.fromstring(d.rgba)))
			images[key .. color] = im
		end
		part.TextureContent = (Content :: any).fromObject(images[key .. color])
	end
	local made: { [string]: any } = {}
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
			local model, lasting = Instance.new("Model"), true
			for _, pc in get(key, "").pieces do
				local part, stays = meshPart(key, pc)
				lasting = lasting and stays
				part.Name = pc.name
				part.Anchored = true
				part.CFrame = CFrame.new(pc.at[1], pc.at[2], pc.at[3])
				part.Color = Color3.new(pc.color[1], pc.color[2], pc.color[3])
				part.Material = if pc.metal then Enum.Material.Metal else Enum.Material.SmoothPlastic
				part.Transparency = pc.transparency
				pcall(function() part.DoubleSided = pc.doubleSided end)
				paint(key, part, pc)
				part.Parent = model
			end
			model.WorldPivot = CFrame.new()
			if not lasting then model:SetAttribute("BrickForemanEditOnly", true) end
			return model
		end)
		if not ok then
			warn("[Brick Foreman] A model is shown as a plain block: " .. tostring(result))
			problems += 1
		end
		made[key] = if ok then result else false
		return made[key]
	end
	local function put(m: any, p: any)
		m:ScaleTo(p.scale)
		m:PivotTo(CFrame.new(table.unpack(p.cf)))
	end
	local folder = workspace:FindFirstChild("PlacedModels")
	local wanted, blocks = {}, false
	for _, p in stands.placed do
		wanted[p.name] = true
		if not folder then
			folder = Instance.new("Folder")
			folder.Name = "PlacedModels"
			folder.Parent = workspace
		end
		local have: any, block: any = nil, nil
		for _, c in folder:GetChildren() do
			if c:GetAttribute("GameMakerPlaced") == p.name then have = c elseif c.Name == p.name and c:FindFirstChild("StandIn") then block = c end
		end
		if have and have:GetAttribute("GameMakerModel") == p.key then
			if have:GetAttribute("GameMakerPlacedAs") ~= p.as then put(have, p) end
			if block then block:Destroy() end
		else
			local source = modelOf(p.key)
			if source then
				local new = source:Clone()
				blocks = blocks or new:GetAttribute("BrickForemanEditOnly") == true
				new.Name = p.name
				put(new, p)
				new.Parent = folder
				if have then have:Destroy() end
				if block then block:Destroy() end
			elseif have then
				put(have, p)
			end
		end
	end
	if folder then
		for _, c in folder:GetChildren() do
			local name = c:GetAttribute("GameMakerPlaced")
			if name and not wanted[name] then c:Destroy() end
		end
	end
	-- Studio forgets shapes that are not on Roblox when Play starts: then they are plain blocks
	if blocks then
		local s: any = Instance.new("Script")
		s.Name = "BrickForemanBlocks"
		s.Source = 'for _, m in workspace:WaitForChild("PlacedModels"):GetChildren() do if m:GetAttribute("BrickForemanEditOnly") then for _, p in m:GetDescendants() do if p:IsA("MeshPart") then p.TextureContent = Content.none p.Color = Color3.fromRGB(140, 153, 173) p.Material = Enum.Material.SmoothPlastic end end end end'
		s.Parent = game:GetService("ServerScriptService")
		ServerStorage:SetAttribute("BrickForemanBlocks", true)
	end
	-- models that go in as parts, such as a car with its doors: the ones this copy does not have yet
	if stands.parts then
		local arrange = (function() __ARRANGE__ end)()
		for _, m in stands.parts do
			if arrange.look(m.to, m.key) == #m.to then continue end
			local lasting = true
			local ok, err = pcall(function()
				local ready = {}
				for _, g in get(m.file, "").groups do
					table.insert(ready, { g, arrange.build(g, function(pc)
						local part, stays = meshPart(m.file, pc)
						lasting = lasting and stays
						paint(m.file, part, pc)
						return part
					end) })
				end
				for _, x in ready do arrange.put(x[1], x[2], m.key) end
			end)
			if not ok then
				warn("[Brick Foreman] The parts of " .. m.name .. " are not in this copy: " .. tostring(err))
				problems += 1
			elseif not lasting then
				ServerStorage:SetAttribute("BrickForemanBlocks", true)
			end
		end
	end
	if not work.saves then http.HttpEnabled = before end
end
-- changes to the map that are not in this copy yet
if work.maps and #work.maps > 0 then
	local applyMap = (function() __MAPS__ end)()
	local done: any = {}
	pcall(function() done = HttpService:JSONDecode(ServerStorage:GetAttribute("GameMakerMaps") or "{}") end)
	for i, m in work.maps do
		if done[m.name] then continue end
		local function tell(part: number) ServerStorage:SetAttribute("BrickForemanStep", string.format("map change %d of %d, %d%%", i, #work.maps, math.floor(part * 100))) end
		tell(0)
		task.wait()
		local ok, err = pcall(applyMap, m, tell)
		if ok then print("[Brick Foreman] The map change " .. m.name .. " is in.") else
			warn("[Brick Foreman] The map change " .. m.name .. " did not work: " .. tostring(err))
			problems += 1
		end
	end
end
-- the game's own animations, under ids that only this Studio window knows
if work.anims then
	local makeAnimation = (function() __ANIMATE__ end)()
	local storage: any = game:GetService("ReplicatedStorage")
	local folder = storage:FindFirstChild("Animations")
	if not folder then
		folder = Instance.new("Folder")
		folder.Name = "Animations"
		folder.Parent = storage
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
			anim.Parent = folder
		end
		anim.AnimationId = id
	end
end
if work.quiet then
	local s: any = Instance.new("LocalScript")
	s.Name = "BrickForemanMute"
	s.Source = work.quiet
	s.Parent = game:GetService("ReplicatedFirst")
end
ServerStorage:SetAttribute("BrickForemanStep", nil)
ServerStorage:SetAttribute("BrickForemanReady", if problems > 0 then problems .. " things could not be made" else "ok")
print("[Brick Foreman] Ready: " .. work.name .. ". Press Play to try it. This is a copy, so nothing you do here changes your game." .. (if problems > 0 then " " .. problems .. " things could not be made." else ""))
