-- Just enough of Roblox Studio to run the real plugin: instances, attributes, undo recordings and uploads.
local host = ...
local json = host.json
local calls = { uploads = {}, records = 0, open = false, busy = false, buttons = {}, warnings = {} }
local function signal()
	local s = { fns = {} }
	function s:Connect(f) table.insert(s.fns, f) return { Disconnect = function() end } end
	return s
end
local KINDS = { Script = true, LocalScript = true, ModuleScript = true }
local KNOWN = {}
for _, c in { "Folder", "Script", "LocalScript", "ModuleScript", "Part", "SpawnLocation", "RemoteEvent", "IntValue", "Model", "MeshPart", "SurfaceAppearance", "ScrollingFrame", "UIPadding", "UIListLayout", "TextLabel", "TextButton", "Widget" } do KNOWN[c] = true end
local make
local methods = {}
function methods:GetChildren() return table.clone(rawget(self, "_kids")) end
function methods:FindFirstChild(n) for _, c in rawget(self, "_kids") do if c.Name == n then return c end end return nil end
function methods:GetAttribute(k) return rawget(self, "_attrs")[k] end
function methods:SetAttribute(k, v) assert(v == nil or type(v) == "string" or type(v) == "boolean" or type(v) == "number" or (type(v) == "table" and v.list)) rawget(self, "_attrs")[k] = v end
function methods:GetAttributes() return table.clone(rawget(self, "_attrs")) end
function methods:IsA(c) return self.ClassName == c or (c == "LuaSourceContainer" and KINDS[self.ClassName] == true) or (c == "BasePart" and (self.ClassName == "Part" or self.ClassName == "MeshPart")) end
function methods:Destroy() self.Parent = nil rawset(self, "_dead", true) end
function methods:Clone()
	local c = make(self.ClassName)
	for k, v in pairs(rawget(self, "_props")) do if k ~= "Parent" then rawget(c, "_props")[k] = v end end
	for k, v in pairs(rawget(self, "_attrs")) do rawget(c, "_attrs")[k] = v end
	for _, k in rawget(self, "_kids") do k:Clone().Parent = c end
	return c
end
function methods:GetPivot() assert(self.ClassName == "Model") return self.WorldPivot end
function methods:PivotTo(cf) assert(self.ClassName == "Model") self.WorldPivot = cf end
function methods:GetScale() return rawget(self, "_props").Scale or 1 end
function methods:ScaleTo(s) assert(self.ClassName == "Model" and s > 0) self.Scale = s end
function methods:GetPropertyChangedSignal() return signal() end
local meta = {
	__index = function(self, k)
		if methods[k] then return methods[k] end
		return rawget(self, "_props")[k]
	end,
	__newindex = function(self, k, v)
		if k == "Parent" then
			assert(not rawget(self, "_dead"), "The Parent property is locked")
			local old = rawget(self, "_props").Parent
			if old then table.remove(rawget(old, "_kids"), table.find(rawget(old, "_kids"), self)) end
			if v then table.insert(rawget(v, "_kids"), self) end
		elseif k == "Source" then assert(KINDS[self.ClassName], "Source is not a member")
		elseif k == "Nonsense" then error("Nonsense is not a valid member") end
		rawget(self, "_props")[k] = v
	end,
}
make = function(class, name)
	local i = setmetatable({ _kids = {}, _attrs = {}, _props = { ClassName = class, Name = name or class } }, meta)
	if KINDS[class] then rawget(i, "_props").Source = "" end
	if class == "TextButton" then rawget(i, "_props").Activated = signal() end
	return i
end
local function new(class) if not KNOWN[class] then error("Unable to create an Instance of type " .. class) end return make(class) end

local services = {}
for _, s in { "Workspace", "ReplicatedStorage", "ReplicatedFirst", "ServerScriptService", "ServerStorage", "StarterGui", "StarterPack", "StarterPlayer", "Lighting", "SoundService", "Teams" } do services[s] = make(s) end
make("StarterPlayerScripts").Parent = services.StarterPlayer
make("StarterCharacterScripts").Parent = services.StarterPlayer
services.HttpService = {
	UrlEncode = function(_, s) return host.encode(s) end,
	JSONDecode = function(_, s) return json.decode(s) end,
	JSONEncode = function(_, t) return json.encode(t) end,
	RequestAsync = function(_, r) assert(r.Method == "GET" or (r.Method == "POST" and r.Body)) local body, code = host.fetch(r.Url, r.Headers["X-Game-Maker-Key"], r.Method, r.Body or "") if not body then error("HttpError: ConnectFail") end return { Body = body, StatusCode = code } end,
}
services.RunService = { IsRunning = function() return false end }
services.ScriptEditorService = { GetEditorSource = function(_, i) return i.Source end, UpdateSourceAsync = function(_, i, f) i.Source = f(i.Source) end }
services.StudioService = { GetUserId = function() return 42 end }
services.ChangeHistoryService = {
	TryBeginRecording = function() if calls.busy or calls.open then return nil end calls.open = true return "id" end,
	FinishRecording = function(_, _, how) calls.open = false if how == "Commit" then calls.records += 1 end end,
}
services.AssetService = {
	CreateEditableMesh = function()
		local n, m = 0, { tris = 0, verts = {} }
		local function id() n += 1 return n end
		function m:AddVertex(v) local i = id() m.verts[i] = v return i end
		function m:AddUV() return id() end
		function m:AddNormal() return id() end
		function m:AddTriangle(a, b, c) assert(m.verts[a] and m.verts[b] and m.verts[c]) m.tris += 1 return id() end
		function m:SetFaceUVs(_, t) assert(#t == 3) end
		function m:SetFaceNormals(_, t) assert(#t == 3) end
		function m:Destroy() end
		return m
	end,
	CreateEditableImage = function(_, o) return { WritePixelsBuffer = function(_, _, size, b) assert(buffer.len(b) == size.X * size.Y * 4) calls.pixel = (calls.pixel or "") .. " " .. buffer.readu8(b, 0) .. "," .. buffer.readu8(b, 1) .. "," .. buffer.readu8(b, 2) .. "," .. buffer.readu8(b, 3) end, Destroy = function() end } end,
	CreateAssetAsync = function(_, o, kind, p) local during = calls.during calls.during = nil if during then during() end if calls.refuse then return "ModerationRejected", nil end table.insert(calls.uploads, { kind = kind, name = p.Name, tris = o.tris }) return "Success", 1000 + #calls.uploads end,
	CreateMeshPartAsync = function(_, content, how) local p = make("MeshPart") p.MeshId = content p.Shape = how and how.CollisionFidelity return p end,
}
local vec
local between = { __sub = function(a, b) return vec(a.X - b.X, a.Y - b.Y, a.Z - b.Z) end }
vec = function(...)
	local a = { ... }
	return setmetatable({ X = a[1], Y = a[2], Z = a[3], list = a, Magnitude = if type(a[3]) == "number" then math.sqrt(a[1] ^ 2 + a[2] ^ 2 + a[3] ^ 2) else nil }, between)
end
local function frame(...)
	local a = { ... }
	for i, v in { 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1 } do a[i] = a[i] or v end
	local f = vec(table.unpack(a))
	function f:GetComponents() return table.unpack(self.list) end
	return f
end
local env = {
	game = setmetatable({ CreatorType = "User", CreatorId = 0, GetService = function(_, n) return services[n] or error("no service " .. n) end }, {}),
	plugin = { GetSetting = function() return calls.settings end, SetSetting = function(_, _, v) calls.settings = v end, Unloading = signal(),
		CreateToolbar = function() return { CreateButton = function() return { Click = signal(), SetActive = function() end } end } end,
		CreateDockWidgetPluginGuiAsync = function() local w = make("Widget") w.Enabled = true calls.widget = w return w end },
	settings = function() return { Studio = { Theme = { GetColor = function() return "color" end } } } end,
	Instance = { new = new }, Vector3 = { new = vec }, Vector2 = { new = vec, zero = vec(0, 0) }, Color3 = { new = vec }, CFrame = { new = frame }, UDim2 = { new = vec, fromScale = vec }, UDim = { new = vec }, DockWidgetPluginGuiInfo = { new = vec },
	Content = { fromAssetId = function(i) return "asset:" .. i end, fromUri = function(u) return u end },
	Enum = setmetatable({}, { __index = function() return setmetatable({}, { __index = function(_, k) return k end }) end }),
	task = { spawn = function() end, wait = function() end }, -- the test turns the crank itself
	warn = function(m) table.insert(calls.warnings, m) end,
}
return env, calls, services, make
