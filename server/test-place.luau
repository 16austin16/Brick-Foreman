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
print("[Brick Foreman] Ready: " .. work.name .. ". Press Play to try it. This is a copy, so nothing you do here changes your game." .. (if problems > 0 then " " .. problems .. " things could not be made." else ""))
