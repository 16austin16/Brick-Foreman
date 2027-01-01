-- Puts one map change into the open place. Used by the Studio plugin and by test copies. A change is only data; these are all the things it can do.
local HttpService = game:GetService("HttpService")
local world: any = game:GetService("Workspace")
local fromStore: (id: string) -> (any, any) = (function() __STORE__
end)()
local FIELDS = { Color = true, Material = true, Transparency = true, Reflectance = true, CanCollide = true, CastShadow = true, Size = true, Name = true, LevelOfDetail = true, ModelStreamingMode = true, RenderFidelity = true }
local WORLD = { StreamingTargetRadius = true, StreamingMinRadius = true, StreamingIntegrityMode = true, StreamOutBehavior = true, PredictiveStreamingMode = true, StreamingEnabled = true }
local CHOICES = { Material = "Material", LevelOfDetail = "ModelLevelOfDetail", ModelStreamingMode = "ModelStreamingMode", RenderFidelity = "RenderFidelity", StreamingIntegrityMode = "StreamingIntegrityMode", StreamOutBehavior = "StreamOutBehavior", PredictiveStreamingMode = "PredictiveStreamingMode" }
-- what can have a setting; everything else belongs to parts
local HAS = { LevelOfDetail = "Model", ModelStreamingMode = "Model", RenderFidelity = "MeshPart" }

local function v3(v: any): Vector3 return Vector3.new(v[1], v[2], v[3]) end
local function frame(v: any): CFrame return CFrame.new(table.unpack(v)) end
-- How to take a change back, for test copies; the plugin leaves that to Studio's own Undo.
local log = nil :: ((() -> ()) -> ())?
local function later(f: () -> ()) if log then log(f) end end
local function fresh(inst: any, parent: any)
	inst.Parent = parent
	later(function() inst:Destroy() end)
end
-- keeps the ground as it is now between two corners
local function ground(lo: Vector3, hi: Vector3)
	if not log then return end
	local terrain = world.Terrain
	local a = Vector3int16.new(math.floor(lo.X / 4) - 1, math.floor(lo.Y / 4) - 1, math.floor(lo.Z / 4) - 1)
	local kept = terrain:CopyRegion(Region3int16.new(a, Vector3int16.new(math.ceil(hi.X / 4) + 1, math.ceil(hi.Y / 4) + 1, math.ceil(hi.Z / 4) + 1)))
	later(function() terrain:PasteRegion(kept, a, true) end)
end

local function value(k: string, v: any): any
	if k == "Color" then return Color3.new(v[1], v[2], v[3]) elseif k == "Size" then return v3(v) end
	return if CHOICES[k] then (Enum :: any)[CHOICES[k]][v] else v
end
local function has(inst: any, k: string): boolean return inst:IsA(HAS[k] or "BasePart") end
-- The things inside something that a setting is for, each with what it gets.
local function inside(inst: any, props: any, was: any): { any }
	local all = {}
	for _, p in inst:GetDescendants() do
		local mine, fits = {}, false
		for k, v in pairs(props) do if has(p, k) then mine[k], fits = v, true end end
		for k, v in pairs(was or {}) do if (k ~= "Name" and not has(p, k)) or p[k] ~= value(k, v) then fits = false end end
		if fits then table.insert(all, { p, mine }) end
	end
	return all
end
local function setAll(inst: any, props: any, fields: any?)
	for k, v in pairs(props) do
		if (fields or FIELDS)[k] then
			local old = inst[k]
			later(function() inst[k] = old end)
			inst[k] = value(k, v)
		end
	end
end
local function spot(inst: any): Vector3?
	if inst:IsA("BasePart") then return inst.Position elseif inst:IsA("Model") then return inst:GetPivot().Position end
	return nil
end
-- everything with this path; names in a map are often used many times
local function named(path: any, root: any): { any }
	local at: { any } = { root }
	for _, name in path do
		local next = {}
		for _, p in at do for _, c in p:GetChildren() do if c.Name == name then table.insert(next, c) end end end
		at = next
	end
	return at
end
-- The parts a light goes on: the thing itself, or the pieces in it with that name.
local function pieces(inst: any, light: any): { any }
	local all = {}
	for _, p in if light.part then inst:GetDescendants() else {} do if p:IsA("BasePart") and p.Name == light.part then table.insert(all, p) end end
	if inst:IsA("BasePart") and (not light.part or inst.Name == light.part) then table.insert(all, inst) end
	return all
end
-- Lights, tags and attributes. A light that is there already under that name is changed instead of adding a second one.
local function dress(inst: any, op: any)
	for _, tag in op.tags or {} do
		if not inst:HasTag(tag) then
			inst:AddTag(tag)
			later(function() inst:RemoveTag(tag) end)
		end
	end
	for k, v in pairs(op.attributes or {}) do
		local old = inst:GetAttribute(k)
		later(function() inst:SetAttribute(k, old) end)
		inst:SetAttribute(k, v)
	end
	local function child(home: any, class: string, name: string): (any, boolean)
		for _, c in home:GetChildren() do if c.Name == name and c.ClassName == class then return c, false end end
		local new: any = Instance.new(class :: any)
		new.Name = name
		return new, true
	end
	for _, light in op.lights or {} do
		for _, p in pieces(inst, light) do
			local home = p
			if light.offset then
				local spot, new = child(p, "Attachment", light.name .. "Spot")
				local old = spot.Position
				later(function() spot.Position = old end)
				spot.Position = v3(light.offset)
				if new then fresh(spot, p) end
				home = spot
			end
			local l, new = child(home, light.class, light.name)
			for k, v in pairs(light.properties) do
				local old = l[k]
				later(function() l[k] = old end)
				l[k] = if k == "Color" then Color3.new(v[1], v[2], v[3]) elseif k == "Face" then (Enum :: any).NormalId[v] else v
			end
			if new then fresh(l, home) end
		end
	end
end
-- What each axis of a piece gets when the whole is stretched along its own axes; nil when the piece leans between them.
local function along(rel: CFrame, s: Vector3): Vector3?
	if s.X == s.Y and s.Y == s.Z then return s end
	local out = {}
	for i, v in { rel.RightVector, rel.UpVector, rel.LookVector } do
		out[i] = if math.abs(v.X) > 0.999 then s.X elseif math.abs(v.Y) > 0.999 then s.Y elseif math.abs(v.Z) > 0.999 then s.Z else 0
		if out[i] == 0 then return nil end
	end
	return Vector3.new(out[1], out[2], out[3])
end
local function whole(inst: any): { any }
	local all = inst:GetDescendants()
	table.insert(all, inst)
	return all
end
local function cannotStretch(inst: any, scale: any): string?
	local pivot, s = inst:GetPivot(), v3(scale)
	for _, p in whole(inst) do
		if not p:IsA("BasePart") then continue end
		local f = along(pivot:ToObjectSpace(p.CFrame), s)
		if not f then return "has pieces in it that stand at an angle, so it can only be scaled evenly, with one number" end
		local size = p.Size * f
		if math.max(size.X, size.Y, size.Z) > 2048 then return "would get larger than 2048 studs" end
	end
	return nil
end
-- Makes it longer, wider or higher along its own axes. Its pivot stays where it is.
local function stretch(inst: any, scale: any)
	local s = v3(scale)
	if inst:IsA("Model") and s.X == s.Y and s.Y == s.Z then inst:ScaleTo(inst:GetScale() * s.X) return end
	local pivot, todo = inst:GetPivot(), {}
	for _, p in whole(inst) do
		if p:IsA("BasePart") then
			local rel, off = pivot:ToObjectSpace(p.CFrame), p.PivotOffset
			local f = along(rel, s) :: Vector3
			local size, cf = p.Size * f, pivot * CFrame.new(rel.Position * s) * rel.Rotation
			table.insert(todo, function()
				p.Size = size
				p.CFrame = cf
				p.PivotOffset = CFrame.new(off.Position * f) * off.Rotation
				for _, c in p:GetChildren() do
					if c:IsA("Attachment") then c.Position = c.Position * f elseif c:IsA("SpecialMesh") and c.MeshType == Enum.MeshType.FileMesh then c.Scale = c.Scale * f end
				end
			end)
		elseif p ~= inst and p:IsA("Model") and not p.PrimaryPart then
			local rel = pivot:ToObjectSpace(p.WorldPivot)
			table.insert(todo, function() p.WorldPivot = pivot * CFrame.new(rel.Position * s) * rel.Rotation end)
		end
	end
	for _, f in todo do f() end
end

local function target(op: any, ours: ((path: { string }) -> any)?): (any, string?)
	local root: any = if op.root then game:GetService(op.root) else world
	local name = (op.root or "Workspace") .. "." .. table.concat(op.path, ".")
	-- a test copy can make the game's own models that are not in the place yet
	local own = if ours and op.op == "copy" and op.root == "ReplicatedStorage" then ours(op.path) else nil
	local all = if own then { own } else named(op.path, root)
	if #all == 0 then return nil, name .. " is not in this place" .. (if op.op == "copy" and op.root == "ReplicatedStorage" then ". If it is one of the game's models, add that model first" else "") end
	local inst = all[1]
	if op.near then
		local best = 60
		inst = nil
		for _, c in all do
			local at = spot(c)
			local d = if at then (at - v3(op.near)).Magnitude else math.huge
			if d <= best then best, inst = d, c end
		end
		if not inst then return nil, name .. " does not stand near " .. table.concat(op.near, ", ") end
	elseif #all > 1 then
		return nil, #all .. " things are called " .. name .. ", so the change has to say near which spot"
	end
	if inst:IsA("Terrain") or inst:IsA("Camera") then return nil, name .. " cannot be changed like this" end
	if op.root and inst:IsA("LuaSourceContainer") then return nil, name .. " is a script, which a map change leaves alone" end
	if (op.op == "move" or op.op == "copy") and not spot(inst) then return nil, name .. " is a " .. inst.ClassName .. ", which has no place to move from" end
	for _, light in op.lights or {} do
		local n = #pieces(inst, light)
		if n == 0 then return nil, if light.part then name .. " has no part called " .. light.part .. " for the light" else name .. " is a " .. inst.ClassName .. ", so the light has to say with \"part\" on which piece in it it goes" end
		if n > 200 then return nil, name .. " has " .. n .. " parts called " .. tostring(light.part) .. ", and 200 lights at once is the most" end
	end
	if op.op == "copy" then
		-- a copy leaves the original as it is, so it may also be one of the game's own models
		for _, p in whole(inst) do if p:IsA("LuaSourceContainer") and p:GetAttribute("GameMakerPath") then return nil, name .. " has scripts of the game in it, which must not run twice" end end
		local why = if op.scale then cannotStretch(inst, op.scale) else nil
		if why then return nil, name .. " " .. why end
		for k in pairs(op.properties or {}) do if HAS[k] == "Model" and not inst:IsA("Model") then return nil, name .. " is a " .. inst.ClassName .. ", and only a model has " .. k end end
		if op.properties and op.properties.RenderFidelity then
			local mesh = false
			for _, p in whole(inst) do mesh = mesh or p:IsA("MeshPart") end
			if not mesh then return nil, name .. " has no MeshPart in it, and only those have RenderFidelity" end
		end
		return inst
	end
	if op.op == "set" and op.inside then
		local new = op.was ~= nil
		for k in pairs(op.properties) do new = new or HAS[k] ~= nil end
		if new and #inside(inst, op.properties, op.was) == 0 then return nil, "nothing inside " .. name .. " can get this change" .. (if op.was then ", or nothing there is like \"was\" says" else "") end
	elseif op.op == "set" then
		for k in pairs(op.properties) do if HAS[k] and not has(inst, k) then return nil, name .. " is a " .. inst.ClassName .. ", which has no " .. k .. ". With inside = true it goes to every " .. HAS[k] .. " in it" end end
	end
	local up = inst
	while up and up ~= root do
		if up:GetAttribute("GameMakerPath") or up:GetAttribute("GameMakerPlaced") or up:GetAttribute("GameMakerModel") then return nil, name .. " comes from the game's files, so it has to be changed there. A map change can only copy it" end
		up = up.Parent
	end
	return inst
end

-- Lets Studio draw now and then. A pause after every piece made a large map wait for thousands of frames.
local rested, step = os.clock(), nil :: (() -> ())?
local function rest()
	if os.clock() - rested < 0.1 then return end
	if step then step() end
	task.wait()
	rested = os.clock()
end

local function heights(op: any)
	local rows, step, cx, cz = op.rows, op.step, op.corner[1], op.corner[2]
	local nx, nz = #rows[1], #rows
	local x0, x1 = math.floor(cx / 4), math.ceil((cx + (nx - 1) * step) / 4)
	local z0, z1 = math.floor(cz / 4), math.ceil((cz + (nz - 1) * step) / 4)
	local top, low = op.clear or op.base, op.base
	for _, r in rows do for _, h in r do if h then top = math.max(top, h) end end end
	local y0, y1 = math.floor((low - 2) / 4), math.ceil(top / 4) + 1
	ground(Vector3.new(x0 * 4, y0 * 4, z0 * 4), Vector3.new(x1 * 4, y1 * 4, z1 * 4))
	local over, under, air = (Enum.Material :: any)[op.material], (Enum.Material :: any)[op.under or op.material], Enum.Material.Air
	-- the height in the middle of a column, between the four points around it; false outside, or where one of them is left alone
	local function at(x: number, z: number): any
		local fx, fz = (x * 4 + 2 - cx) / step, (z * 4 + 2 - cz) / step
		if fx < 0 or fz < 0 or fx > nx - 1 or fz > nz - 1 then return false end
		local i, k = math.min(math.floor(fx), nx - 2), math.min(math.floor(fz), nz - 2)
		local a, b, c, d = rows[k + 1][i + 1], rows[k + 1][i + 2], rows[k + 2][i + 1], rows[k + 2][i + 2]
		if not (a and b and c and d) then return false end
		local u, v = fx - i, fz - k
		return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v - 2 -- Roblox draws the ground about 2 studs above what is filled
	end
	for bx = x0, x1 - 1, 32 do
		for bz = z0, z1 - 1, 32 do
			local ex, ez = math.min(bx + 32, x1), math.min(bz + 32, z1)
			local region = Region3.new(Vector3.new(bx * 4, y0 * 4, bz * 4), Vector3.new(ex * 4, y1 * 4, ez * 4))
			local mats, occs = world.Terrain:ReadVoxels(region, 4)
			for x = 1, ex - bx do
				for z = 1, ez - bz do
					local h = at(bx + x - 1, bz + z - 1)
					if h then
						for y = 1, y1 - y0 do
							local full = math.clamp((h - (y0 + y - 1) * 4) / 4, 0, 1)
							if op.mode ~= "raise" then
								mats[x][y][z] = if full > 0 then (if h - (y0 + y) * 4 > 8 then under else over) else air
								occs[x][y][z] = full
							elseif full > 0 and (mats[x][y][z] == air or mats[x][y][z] == Enum.Material.Water or occs[x][y][z] < full) then
								mats[x][y][z] = if h - (y0 + y) * 4 > 8 then under else over
								occs[x][y][z] = full
							end
						end
					end
				end
			end
			world.Terrain:WriteVoxels(region, 4, mats, occs)
			rest()
		end
	end
end

-- Everything it needs is looked up first, so a change that does not fit this place changes nothing.
return function(change: any, tell: ((number) -> ())?, undo: ((() -> ()) -> ())?, ours: ((path: { string }) -> any)?)
	log = undo
	local wrong, found, models, at = {}, {}, {}, 0
	rested, step = os.clock(), function() if tell then tell(at / #change.changes) end end
	for i, op in change.changes do
		rest()
		if op.op == "store" and models[op.id] == nil then
			local ok, m, info = pcall(fromStore, op.id)
			models[op.id] = if ok then m else false
			if not ok then table.insert(wrong, tostring(m)) elseif info.mark ~= op.same then table.insert(wrong, "The Creator Store model " .. op.id .. " is not the same any more: its maker changed it. Ask for the change to be made again") end
		end
		if op.path then
			local inst, why = target(op, ours)
			if inst then found[i] = inst elseif #wrong < 8 then table.insert(wrong, why :: string) end
		end
	end
	if #wrong > 0 then error(table.concat(wrong, "; "), 0) end
	local folder: any = nil
	local function into(shelf: string?): any
		if shelf then
			local own = into()
			for _, c in own:GetChildren() do if c.Name == shelf and c.ClassName == "Folder" then return c end end
			local new: any = Instance.new("Folder")
			new.Name = shelf
			fresh(new, own)
			return new
		end
		if folder then return folder end
		local all: any = world:FindFirstChild("MapChanges")
		if not all then
			all = Instance.new("Folder")
			all.Name = "MapChanges"
			fresh(all, world)
		end
		folder = Instance.new("Folder")
		folder.Name = change.name
		fresh(folder, all)
		return folder
	end
	local terrain = world.Terrain
	for i, op in change.changes do
		local inst = found[i]
		at = i
		if op.op == "fill" then
			local m = (Enum.Material :: any)[op.material]
			if log then
				local reach = Vector3.one * (v3(op.size).Magnitude / 2)
				if op.shape == "block" and frame(op.cf).Rotation == CFrame.identity then reach = v3(op.size) / 2 end
				ground(frame(op.cf).Position - reach, frame(op.cf).Position + reach)
			end
			if op.shape == "ball" then terrain:FillBall(v3(op.cf), op.size[1] / 2, m)
			elseif op.shape == "cylinder" then terrain:FillCylinder(frame(op.cf), op.size[2], op.size[1] / 2, m)
			elseif op.shape == "wedge" then terrain:FillWedge(frame(op.cf), v3(op.size), m)
			else terrain:FillBlock(frame(op.cf), v3(op.size), m) end
		elseif op.op == "heights" then heights(op)
		elseif op.op == "repaint" then
			ground(v3(op.lo), v3(op.hi))
			terrain:ReplaceMaterial(Region3.new(v3(op.lo), v3(op.hi)):ExpandToGrid(4), 4, (Enum.Material :: any)[op.from], (Enum.Material :: any)[op.material])
		elseif op.op == "remove" then
			local parent = inst.Parent
			inst.Parent = nil -- not Destroy, which Undo could not bring back
			later(function() inst.Parent = parent end)
		elseif op.op == "move" then
			local old = inst:GetPivot()
			later(function() inst:PivotTo(old) end)
			inst:PivotTo(if op.cf then frame(op.cf) else inst:GetPivot() + v3(op.by))
		elseif op.op == "copy" then
			local new = inst:Clone()
			new.Name = op.name or op.path[#op.path]
			-- the copy belongs to the map: nothing keeps it the same as the model from now on
			for _, p in whole(new) do for k in pairs(p:GetAttributes()) do if string.find(k, "^GameMaker") or string.find(k, "^BrickForeman") then p:SetAttribute(k, nil) end end end
			if op.scale then stretch(new, op.scale) end
			if op.properties then
				for _, x in inside(new, op.properties, nil) do
					for k in HAS do if HAS[k] == "Model" then x[2][k] = nil end end -- those are for the copy as a whole
					setAll(x[1], x[2])
				end
				local own = {}
				for k, v in pairs(op.properties) do if has(new, k) then own[k] = v end end
				setAll(new, own)
			end
			dress(new, op)
			new:PivotTo(frame(op.cf))
			fresh(new, into(op.folder))
		elseif op.op == "store" then
			local new = models[op.id]:Clone()
			new.Name = op.name
			if op.scale ~= 1 then new:ScaleTo(op.scale) end
			if op.shelf then
				local storage: any = game:GetService("ReplicatedStorage")
				local shelf = storage:FindFirstChild("StoreModels")
				if not shelf then
					shelf = Instance.new("Folder")
					shelf.Name = "StoreModels"
					fresh(shelf, storage)
				end
				fresh(new, shelf)
			else
				new:PivotTo(frame(op.cf))
				fresh(new, into(op.folder))
			end
		elseif op.op == "set" then
			if op.inside then for _, x in inside(inst, op.properties, op.was) do setAll(x[1], x[2]) end else setAll(inst, op.properties) end
			dress(inst, op)
		elseif op.op == "world" then setAll(world, op.properties, WORLD)
		elseif op.op == "part" then
			local new: any = Instance.new(if op.shape == "Wedge" then "WedgePart" elseif op.shape == "CornerWedge" then "CornerWedgePart" else "Part")
			new.Name = op.name
			new.Anchored = true
			if op.shape == "Ball" or op.shape == "Cylinder" then new.Shape = (Enum.PartType :: any)[op.shape] end
			new.TopSurface, new.BottomSurface = Enum.SurfaceType.Smooth, Enum.SurfaceType.Smooth
			setAll(new, op.properties)
			new.CFrame = frame(op.cf)
			dress(new, op)
			fresh(new, into(op.folder))
		end
		rest()
	end
	-- written down in the place itself, so Undo also takes this back
	local storage, done = game:GetService("ServerStorage"), {}
	pcall(function() done = HttpService:JSONDecode(storage:GetAttribute("GameMakerMaps") or "{}") end)
	done[change.name] = change.key
	local old = storage:GetAttribute("GameMakerMaps")
	later(function() storage:SetAttribute("GameMakerMaps", old) end)
	storage:SetAttribute("GameMakerMaps", HttpService:JSONEncode(done))
end
