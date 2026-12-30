-- Puts the parts of one model where the game's code looks for them. The app worked out and checked every value; this only builds.
-- Used by the plugin and in test copies. `meshPart` makes one MeshPart with its shape, which the two do differently.
local MODEL, PIECE = "GameMakerModel", "GameMakerPiece"
local function value(v: any): any
	if v[1] == "cf" then return CFrame.new(table.unpack(v[2])) end
	if v[1] == "v3" then return Vector3.new(v[2][1], v[2][2], v[2][3]) end
	if v[1] == "c3" then return Color3.new(v[2][1], v[2][2], v[2][3]) end
	return v[2]
end
local function build(g: any, meshPart: (any) -> any): any
	local model: any = Instance.new("Model")
	model.Name = g.name
	for _, pc in g.pieces do
		local part = meshPart(pc)
		part.Name = pc.name
		part.Anchored = true
		part.CFrame = CFrame.new(pc.at[1], pc.at[2], pc.at[3])
		part.PivotOffset = CFrame.new(pc.pivot[1], pc.pivot[2], pc.pivot[3])
		part.Color = Color3.new(pc.color[1], pc.color[2], pc.color[3])
		part.Material = (Enum.Material :: any)[pc.material]
		part.Transparency = pc.transparency
		pcall(function() part.DoubleSided = pc.doubleSided end)
		part.CanCollide = pc.collide
		part.CanTouch = false
		for k, v in pairs(pc.attributes) do part:SetAttribute(k, value(v)) end
		part:SetAttribute(PIECE, true)
		part.Parent = model
	end
	for _, c in g.models do
		local child = build(c, meshPart)
		child:SetAttribute(PIECE, true)
		child.Parent = model
	end
	model.WorldPivot = CFrame.new()
	for k, v in pairs(g.attributes) do model:SetAttribute(k, value(v)) end
	return model
end
local function folderOf(path: { string }, make: boolean): any
	local at: any = game:GetService(path[1])
	for i = 2, #path do
		local nextOne = at:FindFirstChild(path[i])
		if not nextOne then
			if not make then return nil end
			nextOne = Instance.new("Folder")
			nextOne.Name = path[i]
			nextOne.Parent = at
		end
		at = nextOne
	end
	return at
end
-- What the owner put on the old version, or inside one of its parts, moves to the same place in the new one. Gives back what moved, and from where.
local function carry(old: any, new: any, moved: { { any } })
	for _, c in old:GetChildren() do
		if c:GetAttribute(PIECE) then
			local twin = new:FindFirstChild(c.Name)
			carry(c, if twin and twin:GetAttribute(PIECE) then twin else new, moved)
		elseif not (old:GetAttribute(PIECE) and c.ClassName == "SurfaceAppearance") then
			table.insert(moved, { c, old })
			c.Parent = new
		end
	end
end
-- Gives back how to take it out again.
local function put(g: any, model: any, key: string): () -> ()
	local folder = folderOf(g.path, true)
	local old, moved = folder:FindFirstChild(g.name), {}
	if old then
		-- things the owner added to a version from here move along; a model that was never from here is replaced as a whole
		if old:GetAttribute(MODEL) then carry(old, model, moved) end
		old.Parent = nil -- not Destroy, which Undo could not bring back
	end
	model:SetAttribute(MODEL, key)
	model.Parent = folder
	return function()
		model.Parent = nil
		if old then
			for _, c in moved do c[1].Parent = c[2] end
			old.Parent = folder
		end
	end
end
-- `to` is a list of paths that end in the model's name: how many are there in this version, and how many are there from somewhere else
local function look(to: { { string } }, key: string): (number, number)
	local here, others = 0, 0
	for _, path in to do
		local folder = folderOf({ table.unpack(path, 1, #path - 1) }, false)
		local have = folder and folder:FindFirstChild(path[#path])
		if have then if have:GetAttribute(MODEL) == key then here += 1 elseif not have:GetAttribute(MODEL) then others += 1 end end
	end
	return here, others
end
return { build = build, put = put, carry = carry, look = look }
