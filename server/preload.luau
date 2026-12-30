-- Uploads the shapes and pictures of approved models from a small empty place of its own, while the owner's place is closed.
-- It changes nothing else. The app reads how far it is from an attribute, and asks it to stop with another.
local place = game
local HttpService: any = place:GetService("HttpService")
local AssetService: any = place:GetService("AssetService")
local StudioService: any = place:GetService("StudioService")
local board = place:GetService("ServerStorage")
local WORK = HttpService:JSONDecode(__WORK__)

-- what the plugin's code below looks at
local MARK = "game"
local ServerStorage: any = { GetAttribute = function() return WORK.game end }
local plugin: any = { GetSetting = function() return nil end }
local game: any = { CreatorType = if WORK.group then Enum.CreatorType.Group else Enum.CreatorType.User, CreatorId = WORK.group or 0 }

local state = { done = 0, failed = 0, total = #WORK.todo, over = false, why = "", slow = false }
local function tell() board:SetAttribute("BrickForemanUpload", HttpService:JSONEncode(state)) end
local function progress() state.slow = true tell() end -- only said when Roblox asks to slow down
local function get(path: string, query: { [string]: string }): (any, string?)
	local list = {}
	for k, v in pairs(query) do table.insert(list, k .. "=" .. HttpService:UrlEncode(v)) end
	local ok, res = pcall(function() return HttpService:RequestAsync({ Url = WORK.url .. path .. "?" .. table.concat(list, "&"), Method = "GET", Headers = { ["X-Game-Maker-Key"] = WORK.key } }) end)
	if not ok then return nil, tostring(res) end
	local read, d = pcall(function() return HttpService:JSONDecode(res.Body) end)
	if not read then return nil, "The app gave no answer that can be read" end
	if d.error then return nil, d.error end
	return d, nil
end
__UPLOADS__
local ok, err = pcall(function()
	HttpService.HttpEnabled = true
	tell()
	if WORK.user and StudioService:GetUserId() ~= WORK.user then error("Studio is signed in to another Roblox account than the one your place belongs to.", 0) end
	recall()
	each(WORK.todo, function(x)
		if board:GetAttribute("BrickForemanStop") then return end
		local fine, why = pcall(upload, x.part, x.name, if x.image then Enum.AssetType.Image else Enum.AssetType.Mesh, function()
			local d = ask(if x.image then "/image" else "/mesh", { game = WORK.game, key = x.model, part = x.part })
			return if x.image then editableImage(d) else editableMesh(d)
		end)
		if fine then state.done += 1 else
			state.failed += 1
			state.why = tostring(why)
			if state.failed >= 6 and state.done == 0 then error(why, 0) end -- it is not about one shape
		end
		state.slow = false
		tell()
	end)
end)
pcall(remember)
if not ok then state.why = tostring(err) end
state.over = true
tell()
