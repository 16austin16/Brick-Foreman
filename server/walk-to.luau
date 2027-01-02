-- Runs in the player's own game while an agent tests it: walks to a place, a thing, or a spot on the screen, the way a person does who sees where they go.
-- Roblox's own tool for this says "Success" wherever the player ends up. This one says where that is and what was in the way.
local Ask = game:GetService("HttpService"):JSONDecode(__ASK__)
local Paths, Run, Players = game:GetService("PathfindingService"), game:GetService("RunService"), game:GetService("Players")
local me = Players.LocalPlayer
local char = me and me.Character
local hum = char and char:FindFirstChildOfClass("Humanoid")
local root = hum and hum.RootPart
if not hum or not root then return "NO body" end
if hum.Health <= 0 then return "NO dead" end
if hum.Sit then return "NO sits " .. (if hum.SeatPart then hum.SeatPart:GetFullName() else "") end
if root.Anchored or hum.WalkSpeed <= 0 then return "NO held" end

local FLAT, UP = Vector3.new(1, 0, 1), Vector3.yAxis
local params = RaycastParams.new()
params.FilterType = Enum.RaycastFilterType.Exclude
local function solid(p: BasePart): boolean return (1 - p.Transparency) * (1 - p.LocalTransparencyModifier) > 0.55 end
-- The frame of a window is often one mesh, and for a ray its hole is closed. Where glass is right there, people see through.
local function glassAt(at: Vector3): boolean
	for _, p in workspace:GetPartBoundsInRadius(at, 1) do if p.Transparency < 0.95 and not solid(p) and not p:IsDescendantOf(char) then return true end end
	return false
end
-- seen: goes through what people see through, such as glass. Otherwise through what nobody bumps into.
local function cast(from: Vector3, way: Vector3, seen: boolean): RaycastResult?
	local skip: { Instance } = { char }
	for _ = 1, 20 do
		params.FilterDescendantsInstances = skip
		local hit = workspace:Raycast(from, way, params)
		if not hit then return nil end
		local p = hit.Instance
		if p:IsA("Terrain") or (if seen then solid(p) and not (p:IsA("MeshPart") and math.abs(hit.Normal.Y) < 0.5 and glassAt(hit.Position)) else p.CanCollide) then return hit end
		table.insert(skip, p)
	end
	return nil
end
local function floorAt(p: Vector3): Vector3
	local hit = cast(p + UP * 2, UP * -40, false)
	return if hit then hit.Position else p
end
local function feet(): Vector3 return root.Position - UP * (hum.HipHeight + root.Size.Y / 2) end

-- Where to: a point to stand on, or a thing to stand in front of.
local goals: { Vector3 }, left: () -> number = {}, function() return 0 end
local near = 2.5
local function toPoint(p: Vector3)
	goals = { p }
	left = function() local d = p - feet() return if math.abs(d.Y) > 5 then d.Magnitude else (d * FLAT).Magnitude end
end
local function toThing(x: Instance)
	local cf, size
	if x:IsA("Model") then cf, size = x:GetBoundingBox() elseif x:IsA("BasePart") then cf, size = x.CFrame, x.Size elseif x:IsA("Attachment") then cf, size = x.WorldCFrame, Vector3.one else
		local p = x:FindFirstAncestorWhichIsA("BasePart") or x:FindFirstAncestorWhichIsA("Model") or x:FindFirstChildWhichIsA("BasePart", true)
		if p then toThing(p) end
		return
	end
	local half = size / 2
	local function closest(from: Vector3): Vector3
		local p = cf:PointToObjectSpace(from)
		return cf:PointToWorldSpace(Vector3.new(math.clamp(p.X, -half.X, half.X), math.clamp(p.Y, -half.Y, half.Y), math.clamp(p.Z, -half.Z, half.Z)))
	end
	left = function()
		local d = closest(root.Position) - root.Position
		return if math.abs(d.Y) > 7 then d.Magnitude else (d * FLAT).Magnitude
	end
	near = 4
	-- Flat enough to stand on, such as a plate or a floor.
	if size.Y < 2.5 and size.X > 3 and size.Z > 3 then table.insert(goals, cf.Position + UP * half.Y) end
	local around: { Vector3 } = {}
	for i = 0, 11 do
		local a = i * math.pi / 6
		local out = Vector3.new(math.cos(a), 0, math.sin(a))
		local edge = closest(cf.Position + out * (size.Magnitude + 10))
		table.insert(around, floorAt(Vector3.new(edge.X, cf.Position.Y, edge.Z) + out * 2.5))
	end
	table.sort(around, function(a, b) return (a - root.Position).Magnitude < (b - root.Position).Magnitude end)
	for _, p in around do table.insert(goals, p) end
end

if Ask.x then
	local cam = workspace.CurrentCamera
	local ray = cam:ViewportPointToRay(Ask.x * cam.ViewportSize.X, Ask.y * cam.ViewportSize.Y)
	local hit = cast(ray.Origin, ray.Direction * 1000, true)
	if not hit then return "NO nothing" end
	if hit.Normal.Y > 0.6 then toPoint(hit.Position) else
		toPoint(floorAt(hit.Position + ((hit.Normal * FLAT).Magnitude > 0.1 and (hit.Normal * FLAT).Unit or Vector3.zero) * 2.5))
	end
elseif Ask.to then
	toPoint(floorAt(Vector3.new(Ask.to[1], Ask.to[2], Ask.to[3])))
else
	local at: Instance?, parts = game, string.split(Ask.path, ".")
	local i = if parts[1] == "game" then 2 else 1
	if parts[i] == "LocalPlayer" then at = me i += 1 elseif parts[i] == "workspace" then at = workspace i += 1 end
	while at and i <= #parts do
		local found, name = nil, ""
		-- A name can have dots in it.
		for j = i, #parts do
			name = if j == i then parts[j] else name .. "." .. parts[j]
			found = (at :: Instance):FindFirstChild(name)
			if found then i = j + 1 break end
		end
		at = found
	end
	if not at or at == game then return "NO thing" end
	toThing(at)
	if #goals == 0 then return "NO place" end
end

local began, from = os.clock(), root.Position
local function late(): boolean return os.clock() - began > Ask.seconds end
local function there(): boolean return left() <= near end
local function gone(): boolean return not root.Parent or hum.Health <= 0 or hum.Sit end

-- A person turns their view to where they walk. Only where the game leaves the view to the player.
local TURN = "BrickForemanTurn"
if Ask.turn then
	Run:BindToRenderStep(TURN, Enum.RenderPriority.Camera.Value + 1, function(dt)
		local cam = workspace.CurrentCamera
		local go = root.AssemblyLinearVelocity * FLAT
		if cam.CameraType ~= Enum.CameraType.Custom or go.Magnitude < 4 then return end
		local look = cam.CFrame.LookVector * FLAT
		if look.Magnitude < 0.05 then return end
		local off = math.atan2(look.Unit:Cross(go.Unit).Y, look.Unit:Dot(go.Unit))
		if math.abs(off) < 0.15 then return end
		local f = CFrame.new(cam.Focus.Position)
		cam.CFrame = f * CFrame.Angles(0, math.sign(off) * math.min(math.abs(off), dt * 2.6), 0) * f:Inverse() * cam.CFrame
	end)
end

-- Roblox leads people straight through thin glass and some meshes (seen with a shop window 0.1 thick, right beside the door). So each way is looked at before anybody walks it, and where it goes through a wall, a solid wall is put into it in this player's game for as long as the walk takes, and Roblox looks again. (A PathfindingModifier in that place changes nothing.)
local CLOSED, marks = "BrickForemanWall", {} :: { Part }
local function unmark() for _, m in marks do m:Destroy() end table.clear(marks) end
-- Too high to jump: in the way at the chest and far above it.
local function wall(from: Vector3, way: Vector3): RaycastResult?
	local hit = cast(from + UP * 3, way, false)
	return if hit and cast(from + UP * 7.6, way.Unit * (way.Magnitude + 1), false) then hit else nil
end
local function mark(hit: RaycastResult, way: Vector3)
	local out = hit.Normal * FLAT
	out = if out.Magnitude > 0.1 then out.Unit else -way.Unit
	local along, foot, ends = UP:Cross(out).Unit, hit.Position - UP * 3, {}
	-- As wide as the wall goes on without a gap, so that one look is enough for a whole front.
	for i, dir in { -1, 1 } do
		local k = 0
		while k < 40 and wall(foot + along * dir * (k + 0.5) + out * 1.5, out * -3) do k += 0.5 end
		ends[i] = k * dir
	end
	local p = Instance.new("Part")
	p.Name, p.Anchored, p.CanCollide, p.CanQuery, p.CanTouch, p.Transparency = CLOSED, true, true, false, false, 1
	p.Size = Vector3.new(math.max(1, ends[2] - ends[1]), 9, 1.5)
	p.CFrame = CFrame.fromMatrix(foot + along * (ends[1] + ends[2]) / 2 + UP * 4, along, UP)
	p.Parent = workspace
	table.insert(marks, p)
end
-- Looking for the way takes this long at most. After that Roblox's own way has to do.
local LOOK, until_ = 6, math.huge
local function wayTo(goal: Vector3, widths: { number }, trust: boolean?): { PathWaypoint }?
	for _, r in widths do
		for _ = 1, 10 do
			if not trust and os.clock() > until_ then return nil end
			local path = Paths:CreatePath({ AgentRadius = r, AgentHeight = 5, AgentCanJump = true, AgentCanClimb = true, WaypointSpacing = 4 })
			local ok = pcall(function() path:ComputeAsync(root.Position, goal) end)
			if not ok or path.Status ~= Enum.PathStatus.Success then break end
			local points, through = path:GetWaypoints(), false
			if trust then return points end
			for i = 2, #points do
				local way = (points[i].Position - points[i - 1].Position) * FLAT
				local hit = if way.Magnitude > 0.1 then wall(points[i - 1].Position, way) else nil
				if hit then through = true mark(hit, way) task.wait(0.1) break end
			end
			if not through then return points end
		end
	end
	return nil
end
-- Nothing in between and floor all the way. Roblox's way can make a curve over things that lie beside a free straight one.
local function free(goal: Vector3): boolean
	local here = feet()
	local way = (goal - here) * FLAT
	if way.Magnitude < 0.5 or way.Magnitude > 200 or math.abs(goal.Y - here.Y) > 4 then return false end
	local out = UP:Cross(way.Unit)
	for _, side in { 0, -1.2, 1.2 } do
		for _, h in { 1.2, 3, 4.6 } do if cast(here + out * side + UP * h, way, false) then return false end end
	end
	local y = here.Y
	for k = 1, math.ceil(way.Magnitude / 1.5) do
		local hit = cast(Vector3.new(here.X, y, here.Z) + way.Unit * math.min(k * 1.5, way.Magnitude) + UP * 1.3, UP * -2.8, false)
		if not hit then return false end
		y = hit.Position.Y
	end
	return math.abs(y - goal.Y) < 1.5
end
-- Roblox's own controls take a Humanoid.Jump back in the same frame, because nobody holds the key.
local function inAir(): boolean local s = hum:GetState() return s == Enum.HumanoidStateType.Jumping or s == Enum.HumanoidStateType.Freefall end
local function jump() if not inAir() then hum.Jump = true hum:ChangeState(Enum.HumanoidStateType.Jumping) end end
-- "there", "stuck" or "end" of the way
local function follow(points: { { at: Vector3, jump: boolean } }): string
	for i, p in points do
		hum:MoveTo(p.at)
		local up = not p.jump
		local mark, since, told = root.Position, os.clock(), os.clock()
		while ((p.at - root.Position) * FLAT).Magnitude > (if i == #points then 0.7 else 1.1) do
			-- It does not always take the first time.
			if not up then if inAir() then up = true else jump() end end
			task.wait()
			if gone() or late() then return "end" end
			if i == #points and there() and left() < 1.5 then return "there" end
			local now = os.clock()
			-- Anything else in the game can end a MoveTo, and it also ends by itself a little before the spot.
			if now - told > 0.15 then told = now hum:MoveTo(p.at) end
			if now - since > 0.2 and ((p.at - root.Position) * FLAT).Magnitude < (if i < #points then 2 else 1.5) then break end
			if ((root.Position - mark) * FLAT).Magnitude > 0.8 or math.abs(root.Position.Y - mark.Y) > 1.5 then mark, since = root.Position, now elseif now - since > 0.7 then return "stuck" end
		end
	end
	return if there() then "there" else "end"
end
local function steps(w: { PathWaypoint }) local l = {} for i = 2, #w do table.insert(l, { at = w[i].Position, jump = w[i].Action == Enum.PathWaypointAction.Jump }) end return l end

-- Straight at it, and a jump at whatever stops it, as people get over a fence.
local function straight(goal: Vector3)
	local jumps, mark, since = 0, root.Position, os.clock()
	hum:MoveTo(goal)
	local told = since
	while not there() and ((goal - root.Position) * FLAT).Magnitude > 0.7 and not gone() and not late() do
		task.wait()
		local now = os.clock()
		if now - told > 0.15 then told = now hum:MoveTo(goal) end
		if ((root.Position - mark) * FLAT).Magnitude > 0.8 then mark, since = root.Position, now elseif now - since > 0.3 and not inAir() then
			jumps += 1
			if jumps > 2 then return end
			jump()
			since = now + 0.5
		end
	end
end
local noWay, stuck, tight, door = false, 0, false, false
local ok, bad = pcall(function()
	local widths = { 2, 1.5, 1 }
	if free(goals[1]) then follow({ { at = goals[1], jump = false } }) end
	while stuck < 5 and not there() and not late() and not gone() do
		local w: { PathWaypoint }? = nil
		until_ = os.clock() + LOOK
		for _, r in widths do
			for _, g in goals do w = wayTo(g, { r }) if w then break end end
			if w then if r < 2 and widths[1] == 2 then tight = true end break end
		end
		if not w then
			local hurry = os.clock() > until_
			-- Perhaps what closes the way is a door that opens for whoever comes near.
			unmark()
			for _, g in goals do w = wayTo(g, { 2, 1 }, true) if w then break end end
			if w then
				if door and not hurry then w = nil else door = true end
			end
		end
		if not w then
			-- Nobody gets there. So as near as it goes, like somebody who tries.
			noWay = true
			until_ = os.clock() + LOOK
			local goal, here = goals[1], feet()
			for k = 9, 1, -1 do w = wayTo(floorAt(here:Lerp(goal, k / 10)), widths) if w then break end end
			if w then follow(steps(w)) end
			if not there() then straight(goal) end
			break
		end
		local how = follow(steps(w))
		if how == "there" then break end
		if how == "end" and not there() and not late() then stuck += 1 elseif how == "stuck" then
			stuck += 1
			-- A little jump and a step aside, then another look for the way, closer to the walls each time.
			local side = root.CFrame.RightVector * (if stuck % 2 == 0 then 3 else -3) - root.CFrame.LookVector * 1.5
			if stuck > 1 then jump() end
			hum:MoveTo(root.Position + side)
			task.wait(0.35)
			if stuck == 2 then straight(goals[1]) end
			if stuck > 1 then widths = { 1.5, 1 } end
		end
	end
end)
unmark()
if Ask.turn then Run:UnbindFromRenderStep(TURN) end
if root.Parent then hum:MoveTo(root.Position) end
if not ok then return "NO error " .. tostring(bad) end
local at, block = root.Position, nil
if not there() and not gone() then
	local goal = goals[1]
	local d = (goal - at) * FLAT
	for _, h in { 0, -1.8, 1.5 } do
		local hit = if d.Magnitude > 0.5 then cast(at + UP * h, d.Unit * math.min(d.Magnitude, 8), false) else nil
		if hit then block = hit.Instance:GetFullName() break end
	end
end
return game:GetService("HttpService"):JSONEncode({
	there = there(), at = { at.X, at.Y, at.Z }, left = left(), moved = (at - from).Magnitude, seconds = os.clock() - began, late = late(), noWay = noWay, stuck = stuck, tight = tight,
	block = block, gone = if gone() then (if hum.Sit then "sat down" else "died or got a new body") else nil,
})
