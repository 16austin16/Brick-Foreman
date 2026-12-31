-- Moves the camera of the player while a shot is filmed. It waits at the first point until FilmStart is set.
local keys, follow, hide, plain = __KEYS__, __FOLLOW__, __HIDE__, __PLAIN__
local Run, Tags, Starter = game:GetService("RunService"), game:GetService("CollectionService"), game:GetService("StarterGui")
local me = game:GetService("Players").LocalPlayer
local target = nil
if follow then
	target = game
	for _, name in follow do
		target = target and target:FindFirstChild(name)
	end
	if not target or not target:IsA("PVInstance") then return "There is no model or part " .. table.concat(follow, ".") .. " on the player's side" end
end
pcall(function() Run:UnbindFromRenderStep("BrickForemanFilm") end)
workspace:SetAttribute("FilmStart", nil)
if hide then
	local off = {}
	for _, kind in { "PlayerList", "Health", "Backpack", "Chat", "EmotesMenu" } do
		local which = (Enum.CoreGuiType :: any)[kind]
		if Starter:GetCoreGuiEnabled(which) then table.insert(off, kind) Starter:SetCoreGuiEnabled(which, false) end
	end
	workspace:SetAttribute("FilmHid", table.concat(off, ","))
	for _, gui in me.PlayerGui:GetChildren() do
		if gui:IsA("ScreenGui") and gui.Enabled then Tags:AddTag(gui, "BrickForemanFilmHid") gui.Enabled = false end
	end
end
-- what the player sees
if plain then return "ok" end
-- smooth through all points, at an even speed between two
local function between(t: number, part: number)
	local n = #keys
	if n == 1 or t <= keys[1][1] then return keys[1][part] end
	if t >= keys[n][1] then return keys[n][part] end
	local i = 1
	while t > keys[i + 1][1] do i += 1 end
	local a, b = keys[i], keys[i + 1]
	local long = b[1] - a[1]
	local x = (t - a[1]) / long
	local function slope(k: number)
		local l, r = keys[math.max(1, k - 1)], keys[math.min(n, k + 1)]
		return (r[part] - l[part]) / (r[1] - l[1])
	end
	local x2, x3 = x * x, x * x * x
	return a[part] * (2 * x3 - 3 * x2 + 1) + slope(i) * (long * (x3 - 2 * x2 + x)) + b[part] * (3 * x2 - 2 * x3) + slope(i + 1) * (long * (x3 - x2))
end
workspace:SetAttribute("FilmFov", workspace.CurrentCamera.FieldOfView)
local yaw = nil
-- last in every frame, so the game's own camera goes on as it was and is simply not seen
Run:BindToRenderStep("BrickForemanFilm", Enum.RenderPriority.Last.Value, function(dt)
	local cam, began = workspace.CurrentCamera, workspace:GetAttribute("FilmStart")
	local t = if began then os.clock() - began else 0
	local base = CFrame.identity
	if target and target.Parent then
		-- it turns along with the object, but does not shake with it
		local pivot = target:GetPivot()
		local ahead = pivot.LookVector
		local now = math.atan2(-ahead.X, -ahead.Z)
		if yaw then
			local turn = (now - yaw + math.pi) % (2 * math.pi) - math.pi
			yaw += turn * (1 - math.exp(-6 * dt))
		else
			yaw = now
		end
		base = CFrame.new(pivot.Position) * CFrame.Angles(0, yaw, 0)
	end
	cam.FieldOfView = between(t, 4)
	cam.CFrame = CFrame.lookAt(base * between(t, 2), base * between(t, 3))
	cam.Focus = cam.CFrame * CFrame.new(0, 0, -20)
end)
return "ok"
