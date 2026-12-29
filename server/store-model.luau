-- Loads a free model from the Creator Store and keeps only what a thing is built from. Scripts, menus, sounds, tools and everything else are gone before it is put anywhere.
local KEEP = { "BasePart", "DataModelMesh", "Decal", "SurfaceAppearance", "Attachment", "JointInstance", "WeldConstraint", "Constraint", "Light", "ParticleEmitter", "Beam", "Trail", "Fire", "Smoke", "Sparkles", "BodyColors", "Shirt", "Pants" }
local function keeps(d: any): boolean
	if d.ClassName == "Model" or d.ClassName == "Folder" then return true end
	if d:IsA("SpawnLocation") or d:IsA("Terrain") then return false end
	for _, c in KEEP do if d:IsA(c) then return true end end
	return false
end
-- The same model gives the same mark. If its maker changes it on the store, the mark is another one.
local function mark(all: { any }): string
	local sum = 0
	for _, d in all do
		local s = d.ClassName
		for _, p in { "MeshId", "TextureID", "TextureId", "Texture", "ColorMap", "Color", "Size", "Transparency" } do
			local ok, v = pcall(function() return d[p] end)
			if ok and v ~= nil then s ..= "|" .. (if typeof(v) == "Vector3" then string.format("%.2f,%.2f,%.2f", v.X, v.Y, v.Z) elseif typeof(v) == "number" then string.format("%.2f", v) else tostring(v)) end
		end
		local h = 7
		for i = 1, #s do h = (h * 31 + string.byte(s, i)) % 4294967296 end
		sum = (sum + h) % 4294967296
	end
	return string.format("%08x", sum)
end
return function(id: string): (any, any)
	local ok, roots = pcall(function() return (game :: any):GetObjects("rbxassetid://" .. id) end)
	if not ok then error("The Creator Store model " .. id .. " could not be loaded: " .. tostring(roots), 0) end
	local model: any = Instance.new("Model")
	for _, r in roots do r.Parent = model end
	local all = model:GetDescendants()
	if #all > 20000 then error("The Creator Store model " .. id .. " has " .. #all .. " things in it, which is too much", 0) end
	local scripts, others = 0, 0
	for _, d in all do
		if keeps(d) then continue end
		if d:IsA("LuaSourceContainer") then scripts += 1 else others += 1 end
		for _, c in d:GetChildren() do c.Parent = d.Parent end -- what is inside is looked at by itself
		d:Destroy()
	end
	local parts, kept = 0, model:GetDescendants()
	for _, d in kept do
		for _, t in d:GetTags() do d:RemoveTag(t) end
		for k in d:GetAttributes() do d:SetAttribute(k, nil) end
		if d:IsA("BasePart") then
			parts += 1
			d.Anchored = true
			d.Locked = false
		end
		if d:IsA("Model") then d.PrimaryPart = nil end
	end
	if parts == 0 then error("The Creator Store model " .. id .. " has nothing in it that can be seen", 0) end
	if parts > 3000 then error("The Creator Store model " .. id .. " has " .. parts .. " parts, which is too heavy for one thing", 0) end
	-- its origin is the middle of its underside, whatever its maker chose
	model.WorldPivot = CFrame.new()
	local box, size = model:GetBoundingBox()
	model.WorldPivot = CFrame.new(box.Position - Vector3.new(0, size.Y / 2, 0))
	return model, { mark = mark(kept), parts = parts, scripts = scripts, others = others, size = { size.X, size.Y, size.Z } }
end
