-- Run by Studio in the player's client while playing: drives the car the player sits in along a route and writes down what happens to it.
-- It goes on by itself after this returns; the app asks for BrickForemanDrive until it is over.
local HttpService = game:GetService("HttpService")
local RunService = game:GetService("RunService")
local ask: any = HttpService:JSONDecode(__ASK__)
local world: any = workspace
local G: any = _G
if G.BrickForemanStopDrive then G.BrickForemanStopDrive("stopped") end
local me: any = game:GetService("Players").LocalPlayer
local human = me.Character and me.Character:FindFirstChildOfClass("Humanoid")
local seat: any = human and human.SeatPart
if not seat or not seat:IsA("VehicleSeat") then
	return "NO " .. (if seat then "The player sits on " .. seat:GetFullName() .. ", which is no VehicleSeat." else "The player sits in no car.")
end

if seat.AssemblyRootPart.Anchored then return "NO The car is held in place (anchored), as if it were parked, so it cannot drive." end

local route: { Vector3 } = {}
for _, p in ask.route do table.insert(route, Vector3.new(p[1], p[2], p[3])) end
local total, before = 0, { 0 }
for i = 2, #route do
	total += (route[i] - route[i - 1]).Magnitude
	before[i] = total
end

-- the car and everything that hangs on it, such as a trailer: whatever is joined by constraints
local links: { [any]: { any } } = {}
for _, c in world:GetDescendants() do
	if c:IsA("Constraint") and c.Attachment0 and c.Attachment1 then
		local a, b = c.Attachment0.Parent, c.Attachment1.Parent
		if a and b and a:IsA("BasePart") and b:IsA("BasePart") and not a.Anchored and not b.Anchored then
			local x, y = a.AssemblyRootPart, b.AssemblyRootPart
			if x and y and x ~= y then
				links[x], links[y] = links[x] or {}, links[y] or {}
				table.insert(links[x], y)
				table.insert(links[y], x)
			end
		end
	end
end
local all, line = {}, { seat.AssemblyRootPart }
all[line[1]] = true
local i = 1
while line[i] do
	for _, other in links[line[i]] or {} do if not all[other] then all[other] = true table.insert(line, other) end end
	i += 1
end
local heaviest = 0
for root in all do heaviest = math.max(heaviest, root.AssemblyMass) end
local params = RaycastParams.new()
params.RespectCanCollide = true
local skip = { me.Character }
for root in all do for _, p in root:GetConnectedParts(true) do table.insert(skip, p) end table.insert(skip, root) end
params.FilterDescendantsInstances = skip
local bodies: { any } = {}
for _, root in line do
	if root == seat.AssemblyRootPart or root.AssemblyMass > heaviest * 0.15 then
		local model = root:FindFirstAncestorOfClass("Model")
		table.insert(bodies, { root = root, up = root.CFrame:VectorToObjectSpace(Vector3.yAxis), name = if root == seat.AssemblyRootPart then "car" else (if model then model.Name else root.Name), high = {}, air = 0, vy = {} })
	end
end

local events: { any } = {}
local function note(kind: string, body: any, size: number, extra: string?)
	local at = body.root.Position
	for _, e in events do
		if e.kind == kind and e.who == body.name and (Vector3.new(e.at[1], e.at[2], e.at[3]) - at).Magnitude < 14 then
			if size > e.size then e.size, e.speed, e.extra = size, body.root.AssemblyLinearVelocity.Magnitude, extra or e.extra end
			return
		end
	end
	if #events >= 60 then return end
	local hit = world:Raycast(at + Vector3.yAxis * 2, Vector3.yAxis * -40, params)
	table.insert(events, { kind = kind, who = body.name, at = { at.X, at.Y, at.Z }, size = size, speed = body.root.AssemblyLinearVelocity.Magnitude, extra = extra, on = if hit then hit.Instance.Name else "nothing" })
end
local function under(body: any): number?
	local hit = world:Raycast(body.root.Position + Vector3.yAxis * 2, Vector3.yAxis * -60, params)
	return if hit then body.root.Position.Y - hit.Position.Y else nil
end

local state: any = { over = false, how = "", at = 1, metres = 0, total = total, top = 0 }
G.BrickForemanDrive = function(): string
	return HttpService:JSONEncode({ over = state.over, how = state.how, percent = math.floor(100 * math.min(1, state.metres / math.max(1, total)) + 0.5), studs = state.metres, total = total, top = state.top, seconds = os.clock() - state.since, events = events, bodies = (function() local l = {} for _, b in bodies do table.insert(l, b.name) end return l end)(), here = { seat.Position.X, seat.Position.Y, seat.Position.Z } })
end
state.since = os.clock()

local throttle, steer = 0, 0
local ending = false
local NAME = "BrickForemanDrive"
local link: any
local function put()
	pcall(function()
		seat.ThrottleFloat, seat.SteerFloat = throttle, steer
		seat:SetAttribute("TestThrottle", throttle)
		seat:SetAttribute("TestSteer", steer)
	end)
end
local function over(how: string)
	if ending then return end
	ending = true
	RunService:UnbindFromRenderStep(NAME)
	if link then link:Disconnect() end
	throttle, steer = 0, 0
	put()
	pcall(function()
		seat:SetAttribute("TestThrottle", nil)
		seat:SetAttribute("TestSteer", nil)
	end)
	state.over, state.how = true, how
end
G.BrickForemanStopDrive = over

local slow, back, tries, goal = 0, 0, 0, 1
local begun = 0
RunService:BindToRenderStep(NAME, Enum.RenderPriority.Last.Value, put)
link = RunService.Heartbeat:Connect(function(dt: number)
	if not seat.Parent or human.SeatPart ~= seat then return over("the player is no longer in the car") end
	if os.clock() - state.since > ask.seconds then return over("the time was up") end
	local at, v = seat.Position, seat.AssemblyLinearVelocity
	local speed = Vector3.new(v.X, 0, v.Z).Magnitude
	state.top = math.max(state.top, speed)
	begun += dt
	-- how far along: the nearest place on this piece of the route or the next ones
	local best, where = math.huge, nil :: any
	for k = goal, math.min(goal + 3, #route - 1) do
		local a, b = route[k], route[k + 1]
		local ab = Vector3.new(b.X - a.X, 0, b.Z - a.Z)
		local t = math.clamp(Vector3.new(at.X - a.X, 0, at.Z - a.Z):Dot(ab) / math.max(0.01, ab:Dot(ab)), 0, 1)
		local p = a:Lerp(b, t)
		local far = Vector3.new(p.X - at.X, 0, p.Z - at.Z).Magnitude
		if far < best - 0.5 then best, where = far, { k, t } end
	end
	goal = where[1]
	state.metres = math.max(state.metres, before[goal] + (before[goal + 1] - before[goal]) * where[2])
	if goal == #route - 1 and where[2] >= 0.98 then return over("arrived") end
	if best > 60 then return over(string.format("it came %d studs off the route", best)) end
	-- aim at a point further along
	local left, k, aim = math.max(14, speed * 0.7), goal, route[#route]
	local from = route[goal]:Lerp(route[goal + 1], where[2])
	while k < #route do
		local d = (route[k + 1] - from).Magnitude
		if d >= left then aim = from + (route[k + 1] - from).Unit * left break end
		left -= d
		k += 1
		from = route[k]
	end
	local look = seat.CFrame:VectorToObjectSpace(Vector3.new(aim.X - at.X, 0, aim.Z - at.Z))
	local angle = math.atan2(look.X, -look.Z)
	if back > 0 then
		back -= dt
		throttle, steer = -1, -math.sign(angle)
	else
		steer = math.clamp(angle * 1.8, -1, 1)
		local want = ask.speed * math.clamp(1.15 - math.abs(angle) / 1.2, 0.25, 1)
		local rest = total - state.metres
		want = math.min(want, 12 + rest * 0.6)
		throttle = if speed < want then math.clamp((want - speed) / 6, 0.25, 1) elseif speed > want + 8 then -0.6 else 0
		slow = if speed < 2 and begun > 3 then slow + dt else 0
		if slow > 3 then
			slow = 0
			tries += 1
			local ahead = world:Raycast(at + Vector3.yAxis, seat.CFrame.LookVector * 20, params)
			note("stuck", bodies[1], tries, if ahead then "in front of " .. ahead.Instance:GetFullName() else nil)
			if tries >= 3 then return over("it got stuck") end
			back = 1.6
		end
	end
	for _, b in bodies do
		if not b.root.Parent then continue end
		local vel = b.root.AssemblyLinearVelocity
		local high = under(b)
		-- how high it normally rides: the middle of what was measured in the first seconds
		if not b.usual then
			if high then table.insert(b.high, high) end
			if begun > 1.5 and #b.high > 20 then table.sort(b.high) b.usual = b.high[#b.high // 2 + 1] end
			continue
		end
		-- a knock: the up and down speed changes suddenly
		table.insert(b.vy, { vel.Y, dt })
		if #b.vy > 5 then table.remove(b.vy, 1) end
		if #b.vy == 5 then
			local time = 0
			for n = 2, 5 do time += b.vy[n][2] end
			local jolt = math.abs(vel.Y - b.vy[1][1])
			if jolt > 7 and time < 0.12 and jolt > speed * 0.1 then note("bump", b, jolt) end
		end
		local extra = if high then high - b.usual else 40
		if extra > 1.2 then
			b.air += dt
			b.top = math.max(b.top or 0, extra)
			if b.air > 0.2 then note("air", b, b.top) end
		else
			b.air, b.top = 0, 0
		end
		if extra < -1.2 then note("low", b, -extra) end
		local lean = math.deg(math.acos(math.clamp(b.root.CFrame:VectorToWorldSpace(b.up).Y, -1, 1)))
		if lean > 38 then note("tilt", b, lean) end
		if lean > 80 then b.over = (b.over or 0) + dt if b.over > 3 then return over("the " .. b.name .. " lies on its side or roof") end else b.over = 0 end
	end
end)
return "OK"
