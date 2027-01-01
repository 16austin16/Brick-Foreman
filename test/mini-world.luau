-- A small Roblox with real positions and rotations, to see where map changes and models end up.
local json = ...
local V, C = {}, {}
local function vec(x, y, z) return setmetatable({ X = x or 0, Y = y or 0, Z = z or 0 }, V) end
V.__index = function(a, k) if k == "Magnitude" then return math.sqrt(a.X ^ 2 + a.Y ^ 2 + a.Z ^ 2) end error("no " .. tostring(k) .. " on Vector3") end
V.__add = function(a, b) return vec(a.X + b.X, a.Y + b.Y, a.Z + b.Z) end
V.__sub = function(a, b) return vec(a.X - b.X, a.Y - b.Y, a.Z - b.Z) end
V.__mul = function(a, b) if type(a) == "number" then a, b = b, a end if type(b) == "number" then b = vec(b, b, b) end return vec(a.X * b.X, a.Y * b.Y, a.Z * b.Z) end
local function cf(...)
	local a = { ... }
	if type(a[1]) == "table" then a = { a[1].X, a[1].Y, a[1].Z } end
	for i, v in { 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1 } do a[i] = a[i] or v end
	return setmetatable({ n = a }, C)
end
local function apply(n, v) return vec(n[4] * v.X + n[5] * v.Y + n[6] * v.Z + n[1], n[7] * v.X + n[8] * v.Y + n[9] * v.Z + n[2], n[10] * v.X + n[11] * v.Y + n[12] * v.Z + n[3]) end
C.__mul = function(a, b)
	if getmetatable(b) == V then return apply(a.n, b) end
	local n, m, p = a.n, b.n, apply(a.n, vec(b.n[1], b.n[2], b.n[3]))
	local o = { p.X, p.Y, p.Z }
	for r = 0, 2 do for c = 0, 2 do o[4 + r * 3 + c] = n[4 + r * 3] * m[4 + c] + n[5 + r * 3] * m[7 + c] + n[6 + r * 3] * m[10 + c] end end
	return cf(table.unpack(o))
end
local function inverse(a)
	local n = a.n
	local t = cf(0, 0, 0, n[4], n[7], n[10], n[5], n[8], n[11], n[6], n[9], n[12])
	local p = apply(t.n, vec(-n[1], -n[2], -n[3]))
	t.n[1], t.n[2], t.n[3] = p.X, p.Y, p.Z
	return t
end
C.__index = function(a, k)
	local n = a.n
	if k == "Position" then return vec(n[1], n[2], n[3]) elseif k == "Rotation" then return cf(0, 0, 0, table.unpack(n, 4)) elseif k == "RightVector" then return vec(n[4], n[7], n[10]) elseif k == "UpVector" then return vec(n[5], n[8], n[11]) elseif k == "LookVector" then return vec(-n[6], -n[9], -n[12])
	elseif k == "ToObjectSpace" then return function(_, b) return inverse(a) * b end end
	error("no " .. tostring(k) .. " on CFrame")
end

local PART = { Part = true, MeshPart = true, WedgePart = true }
local M, make = {}, nil
function M:GetChildren() return table.clone(rawget(self, "_kids")) end
function M:GetDescendants() local out = {} for _, k in rawget(self, "_kids") do table.insert(out, k) for _, d in k:GetDescendants() do table.insert(out, d) end end return out end
function M:FindFirstChild(n) for _, k in rawget(self, "_kids") do if k.Name == n then return k end end return nil end
function M:IsA(c) return self.ClassName == c or (c == "BasePart" and PART[self.ClassName] == true) or (c == "LuaSourceContainer" and string.find(self.ClassName, "Script$") ~= nil) end
function M:GetAttribute(k) return rawget(self, "_attrs")[k] end
function M:GetAttributes() return table.clone(rawget(self, "_attrs")) end
function M:SetAttribute(k, v) rawget(self, "_attrs")[k] = v end
function M:GetAttributeChangedSignal(k) return { Connect = function(_, f) rawget(self, "_heard")[k] = f end } end
function M:HasTag(t) return rawget(self, "_attrs")["#" .. t] == true end
function M:AddTag(t) rawget(self, "_attrs")["#" .. t] = true end
function M:RemoveTag(t) rawget(self, "_attrs")["#" .. t] = nil end
function M:Destroy() self.Parent = nil end
function M:Clone() local c = make(self.ClassName) for k, v in pairs(rawget(self, "_props")) do if k ~= "Parent" then rawget(c, "_props")[k] = v end end for k, v in pairs(rawget(self, "_attrs")) do rawget(c, "_attrs")[k] = v end for _, k in rawget(self, "_kids") do k:Clone().Parent = c end return c end
function M:GetPivot() return if self:IsA("BasePart") then self.CFrame * self.PivotOffset else self.WorldPivot end
function M:PivotTo(to)
	local move = to * inverse(self:GetPivot())
	local all = self:GetDescendants()
	table.insert(all, self)
	for _, p in all do if p:IsA("BasePart") then p.CFrame = move * p.CFrame elseif p:IsA("Model") then p.WorldPivot = move * p.WorldPivot end end
end
function M:GetScale() return self.Scale end
function M:ScaleTo(s)
	assert(self.ClassName == "Model")
	local pivot, f = self:GetPivot(), s / self.Scale
	for _, p in self:GetDescendants() do if p:IsA("BasePart") then local rel = inverse(pivot) * p.CFrame p.Size = p.Size * f p.CFrame = pivot * cf(rel.Position * f) * rel.Rotation end end
	self.Scale = s
end
local meta = {
	__index = function(self, k) if M[k] then return M[k] end if k == "Position" and PART[self.ClassName] then return self.CFrame.Position end return rawget(self, "_props")[k] end,
	__newindex = function(self, k, v)
		if k == "Parent" then
			local old = rawget(self, "_props").Parent
			if old then table.remove(rawget(old, "_kids"), table.find(rawget(old, "_kids"), self)) end
			if v then table.insert(rawget(v, "_kids"), self) end
		end
		rawget(self, "_props")[k] = v
	end,
}
make = function(class, name, parent)
	local i = setmetatable({ _kids = {}, _attrs = {}, _heard = {}, _props = { ClassName = class, Name = name or class } }, meta)
	if PART[class] then i.Size, i.CFrame, i.PivotOffset = vec(1, 1, 1), cf(), cf() elseif class == "Model" then i.WorldPivot, i.Scale = cf(), 1 end
	if parent then i.Parent = parent end
	return i
end

local services, said = {}, {}
for _, s in { "Workspace", "ReplicatedStorage", "ServerStorage", "ServerScriptService", "ReplicatedFirst" } do services[s] = make(s) end
services.Workspace.Terrain = {}
services.HttpService = { HttpEnabled = false, JSONDecode = function(_, s) return if type(s) == "string" then json.decode(s) else s end, JSONEncode = function(_, t) return json.encode(t) end, UrlEncode = function(_, s) return s end, RequestAsync = function(_, o) return { Success = true, Body = services.answer(o.Url) } end }
-- a shape is as large as the test says
services.AssetService = { CreateMeshPartAsync = function(_, uri) local p = make("MeshPart") p.MeshId = uri p.Size = services.sizes[string.match(uri, "([^/]+)%.mesh$") or uri] or vec(2, 2, 2) services.meshes = (services.meshes or 0) + 1 return p end }
local game = { GetService = function(_, n) return services[n] or error("no service " .. n) end, GetDescendants = function() return {} end }
return {
	game = game, services = services, said = said, make = make, workspace = services.Workspace,
	Vector3 = { new = vec, one = vec(1, 1, 1) }, CFrame = { new = cf, identity = cf() }, Color3 = { new = function(...) return { ... } end }, Instance = { new = function(c) return make(c) end },
	Content = { fromUri = function(u) return u end }, Enum = setmetatable({}, { __index = function() return setmetatable({}, { __index = function(_, k) return k end }) end }),
	task = { spawn = function(f) f() end, wait = function() end }, print = function(...) table.insert(said, table.concat({ ... }, " ")) end, warn = function(...) table.insert(said, table.concat({ ... }, " ")) end,
}
