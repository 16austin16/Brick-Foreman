-- Run by Studio in an agent's copy while nobody plays: looks for the mistakes that are easy to make in a map and hard to see in a picture.
-- Goes over the squares it was given until its time is up, and says how far it got.
local HttpService = game:GetService("HttpService")
local ask: any = HttpService:JSONDecode(__ASK__)
local SIDE = ask.side
local world: any = workspace
local terrain: any = world.Terrain
local until_ = os.clock() + ask.seconds
local UP = Vector3.yAxis
local found: { any } = {}
local function round(v: number, by: number): number return math.floor(v * by + 0.5) / by end
local function tell(kind: string, at: Vector3, what: string, says: string, size: number?)
	table.insert(found, { kind = kind, at = { round(at.X, 10), round(at.Y, 10), round(at.Z, 10) }, what = what, says = says, size = size or 0 })
end

local ground = RaycastParams.new()
ground.FilterType = Enum.RaycastFilterType.Include
ground.FilterDescendantsInstances = { terrain }
local changes, placed = world:FindFirstChild("MapChanges"), world:FindFirstChild("PlacedModels")
local mine: { [Instance]: boolean } = {}
if ask.own[1] == "*" then mine[world] = true end
if changes then for _, name in ask.own do local f = changes:FindFirstChild(name) if f then mine[f] = true end end end
if placed then for _, name in ask.placed do local m = placed:FindFirstChild(name) if m then mine[m] = true end end end

local shaped: { any } = {} -- where the ground was changed in and around this square
local function grown(at: Vector3): boolean
	for _, b in shaped do if at.X >= b[1] and at.X <= b[3] and at.Z >= b[2] and at.Z <= b[4] then return true end end
	return false
end
local owned: { [Instance]: boolean } = {}
local function own(p: any): boolean
	local parent = p
	if mine[world] then return true end
	while parent and parent ~= world do
		if owned[parent] ~= nil then return owned[parent] end
		if mine[parent] then return true end
		parent = parent.Parent
	end
	if p.Parent then owned[p.Parent] = false end
	return false
end
-- what somebody would call one thing: the outermost model, or a part that is in none
local things: { [Instance]: any } = {}
local function thing(p: any): any
	if things[p] then return things[p] end
	local best, at = p, p.Parent
	while at and at ~= world do
		if at.ClassName == "Model" then best = at end
		at = at.Parent
	end
	things[p] = best
	return best
end
local function called(inst: any): string
	local path = inst.Name
	local at = inst.Parent
	while at and at ~= world and at ~= changes and #path < 70 do
		path = at.Name .. "." .. path
		at = at.Parent
	end
	return path
end
local function seen(p: any): boolean return p.Transparency < 0.95 end
local function block(p: any): boolean return p.ClassName == "Part" and p.Shape == Enum.PartType.Block end
local function reach(p: any): Vector3 -- half the size of its box along the world's axes
	local c, s = p.CFrame, p.Size / 2
	return Vector3.new(
		math.abs(c.RightVector.X) * s.X + math.abs(c.UpVector.X) * s.Y + math.abs(c.LookVector.X) * s.Z,
		math.abs(c.RightVector.Y) * s.X + math.abs(c.UpVector.Y) * s.Y + math.abs(c.LookVector.Y) * s.Z,
		math.abs(c.RightVector.Z) * s.X + math.abs(c.UpVector.Z) * s.Y + math.abs(c.LookVector.Z) * s.Z)
end

---------------------------------------------------------------- two faces in one place
local AXES = { Vector3.xAxis, Vector3.yAxis, Vector3.zAxis }
local function faces(p: any): { any }
	local out = {}
	for i, a in AXES do
		for _, sign in { 1, -1 } do
			local n = p.CFrame:VectorToWorldSpace(a * sign)
			local u, v = AXES[i % 3 + 1], AXES[(i + 1) % 3 + 1]
			table.insert(out, { n = n, at = p.Position + n * (p.Size:Dot(a) / 2), u = p.CFrame:VectorToWorldSpace(u), v = p.CFrame:VectorToWorldSpace(v), hu = p.Size:Dot(u) / 2, hv = p.Size:Dot(v) / 2 })
		end
	end
	return out
end
local paired: { [any]: { [any]: boolean } } = {}
local function once(a: any, b: any): boolean
	if (paired[a] and paired[a][b]) or (paired[b] and paired[b][a]) then return false end
	paired[a] = paired[a] or {}
	paired[a][b] = true
	return true
end
local function flicker(p: any, near: { any })
	local own_ = nil :: any
	for _, q in near do
		if q == p or not block(q) or not seen(q) or (q.Color == p.Color and q.Material == p.Material and q.Transparency == p.Transparency) or not once(p, q) then continue end
		own_ = own_ or faces(p)
		for _, a in own_ do
			for _, b in faces(q) do
				if a.n:Dot(b.n) < 0.9998 or math.abs((b.at - a.at):Dot(a.n)) > 0.012 then continue end
				-- the part of the second face that lies on the first one, along the first one's sides
				local d = b.at - a.at
				local eu = math.abs(b.u:Dot(a.u)) * b.hu + math.abs(b.v:Dot(a.u)) * b.hv
				local ev = math.abs(b.u:Dot(a.v)) * b.hu + math.abs(b.v:Dot(a.v)) * b.hv
				local u0, u1 = math.max(-a.hu, d:Dot(a.u) - eu), math.min(a.hu, d:Dot(a.u) + eu)
				local v0, v1 = math.max(-a.hv, d:Dot(a.v) - ev), math.min(a.hv, d:Dot(a.v) + ev)
				if u1 - u0 < 0.15 or v1 - v0 < 0.15 or (u1 - u0) * (v1 - v0) < 0.8 then continue end
				local at = a.at + a.u * ((u0 + u1) / 2) + a.v * ((v0 + v1) / 2)
				-- turned parts: the middle has to be on both
				local on = at - b.at
				if math.abs(on:Dot(b.u)) > b.hu or math.abs(on:Dot(b.v)) > b.hv then continue end
				-- can anybody see it?
				if a.n.Y < -0.7 and world:Raycast(at + a.n * 0.05, a.n * 3) then continue end
				local covered = false -- by a part that goes on right there
				for _, o in world:GetPartBoundsInRadius(at + a.n * 0.06, 0.02) do if o ~= p and o ~= q and o.Transparency < 0.05 then covered = true end end
				if covered then continue end
				local hit = world:Raycast(at + a.n * 2, a.n * -2.1)
				if hit and hit.Instance ~= p and hit.Instance ~= q then continue end
				tell("flicker", at, called(p) .. " and " .. called(q), string.format("faces of %.1f by %.1f studs lie exactly in the same place", u1 - u0, v1 - v0), (u1 - u0) * (v1 - v0))
				break
			end
		end
	end
end

---------------------------------------------------------------- nothing under it
local held: { [any]: boolean } = {}
local function pieces(t: any): { any }
	if t:IsA("BasePart") then return { t } end
	local out = {}
	for _, p in t:GetDescendants() do if p:IsA("BasePart") and (seen(p) or p.CanCollide) then table.insert(out, p) end end
	return out
end
local function onGround(p: any): boolean
	local r = reach(p)
	local far = Vector3.new(0, -2 * r.Y - 0.6, 0)
	for _, s in { { 0, 0 }, { 0.8, 0.8 }, { -0.8, 0.8 }, { 0.8, -0.8 }, { -0.8, -0.8 } } do
		if world:Raycast(p.Position + Vector3.new(r.X * s[1], r.Y, r.Z * s[2]), far, ground) then return true end
	end
	-- deep in the ground, where a line that starts inside meets nothing
	local m = terrain:ReadVoxels(Region3.new(p.Position - Vector3.one, p.Position + Vector3.one):ExpandToGrid(4), 4)
	return m[1][1][1] ~= Enum.Material.Air and m[1][1][1] ~= Enum.Material.Water
end
local function stands(first: any): boolean
	local line, known, i = { first }, { [first] = true }, 1
	local ok = false
	while line[i] and not ok do
		local t = line[i]
		i += 1
		if held[t] ~= nil then ok = held[t] break end
		if i > 60 then ok = true break end
		local all = pieces(t)
		if #all > 400 then ok = true break end
		for _, p in all do
			if not p.Anchored or onGround(p) then ok = true break end
			for _, q in world:GetPartBoundsInBox(p.CFrame, p.Size + Vector3.one * 0.3) do
				local other = thing(q)
				if not known[other] and (seen(q) or q.CanCollide) then
					known[other] = true
					table.insert(line, other)
				end
			end
		end
	end
	for t in known do if ok == false or t == first then held[t] = ok end end
	return ok
end
local told: { [any]: boolean } = {}
local function floating(p: any)
	local t = thing(p)
	if told[t] then return end
	told[t] = true
	if not p.Anchored or stands(t) then return end
	local box, size = p.CFrame, p.Size
	if t:IsA("Model") then box, size = t:GetBoundingBox() end
	local under = world:Raycast(box.Position - UP * (size.Y / 2), UP * -500)
	if not under and size.Y > 100 then return end
	tell("floating", box.Position, called(t), if under then string.format("touches nothing; %.1f studs of air under it", under.Distance) else "touches nothing, and there is nothing under it", if under then under.Distance else 500)
end

---------------------------------------------------------------- one thing inside another
local function stuck(p: any)
	local t = thing(p)
	if not p.CanCollide or not seen(p) or p.Size.Magnitude < 0.8 then return end
	for _, q in world:GetPartsInPart(p) do
		local o = thing(q)
		if o == t or not q.CanCollide or not seen(q) or not q.Anchored then continue end
		if t:IsA("BasePart") and o:IsA("BasePart") then continue end -- walls that cross at a corner
		-- how far it would have to move to be out, along the sides of the simpler one
		local a, b = p, q
		if block(p) and not block(q) then a, b = q, p end
		local d, least, way = b.CFrame:PointToObjectSpace(a.Position), math.huge, UP
		for _, axis in AXES do
			local dir = b.CFrame:VectorToWorldSpace(axis)
			local half = (math.abs(a.CFrame.RightVector:Dot(dir)) * a.Size.X + math.abs(a.CFrame.UpVector:Dot(dir)) * a.Size.Y + math.abs(a.CFrame.LookVector:Dot(dir)) * a.Size.Z) / 2
			local out = half + b.Size:Dot(axis) / 2 - math.abs(d:Dot(axis))
			if out < least then least, way = out, dir end
		end
		if least < 0.4 or math.abs(way.Y) > 0.7 or not once(t, o) then continue end -- standing deep in the floor is how things are built
		tell("stuck", (p.Position + q.Position) / 2, called(p) .. " and " .. called(q), string.format("one is %.1f studs inside the other", least), least)
	end
end

---------------------------------------------------------------- floors, roads and sidewalks
local SOFT: { [Enum.Material]: boolean } = {}
for _, m in { "Grass", "LeafyGrass", "Ground", "Mud", "Sand", "Rock", "Snow", "Water", "Sandstone", "Slate", "Basalt", "Limestone", "Glacier", "Ice", "Salt" } do SOFT[(Enum.Material :: any)[m]] = true end
local function flat(p: any): boolean return block(p) and p.CanCollide and seen(p) and p.CFrame.UpVector.Y > 0.9 and p.Size.Y <= 4 and math.min(p.Size.X, p.Size.Z) >= math.max(2, p.Size.Y * 1.5) and math.max(p.Size.X, p.Size.Z) >= 4 end
local function level(p: any, at: Vector3): number -- how high its top would be there, if it went on
	local n = p.CFrame.UpVector
	local top = p.Position + n * (p.Size.Y / 2)
	return top.Y - ((at.X - top.X) * n.X + (at.Z - top.Z) * n.Z) / n.Y
end
local function down(at: Vector3, y: number): any
	return world:Raycast(Vector3.new(at.X, y + 1.5, at.Z), UP * -8)
end
local function edges(p: any)
	local c, s = p.CFrame, p.Size / 2
	for _, e in { { Vector3.xAxis, s.X, Vector3.zAxis, s.Z }, { -Vector3.xAxis, s.X, Vector3.zAxis, s.Z }, { Vector3.zAxis, s.Z, Vector3.xAxis, s.X }, { -Vector3.zAxis, s.Z, Vector3.xAxis, s.X } } do
		local holes, first, wide, steps, high, stepAt, stepTo = 0, nil :: any, 0, 0, 0, nil :: any, nil :: any
		local n = math.clamp(math.floor(e[4] :: number), 1, 24)
		local every = 2 * (e[4] :: number) / n
		for i = 1, n do
			local along = -(e[4] :: number) + every * (i - 0.5)
			local function point(out: number): Vector3 return c * ((e[1] :: any) * ((e[2] :: number) + out) + (e[3] :: any) * along + UP * s.Y) end
			local a = point(0.25)
			local hit = down(a, level(p, a))
			if hit and hit.Instance ~= terrain then
				local q = hit.Instance
				local off = hit.Position.Y - level(p, a)
				if q ~= p and q.Material == p.Material and q.Color == p.Color and flat(q) and math.abs(off) > 0.3 and math.abs(off) < 4 then
					steps += 1
					if math.abs(off) > math.abs(high) then high, stepAt, stepTo = off, hit.Position, q end
				end
				continue
			end
			if hit and not SOFT[hit.Material] then continue end
			-- soft ground or nothing next to it: does the same surface go on behind it?
			for out = 0.75, 10, 0.5 do
				local b = point(out)
				local on = down(b, level(p, b))
				if not on or (on.Instance == terrain and SOFT[on.Material]) then continue end
				local q = on.Instance
				if q ~= p and q ~= terrain and q.Material == p.Material and q.Color == p.Color and flat(q) and math.abs(on.Position.Y - level(p, b)) < 0.6 then
					holes += 1
					wide = math.max(wide, out)
					first = first or { point(out / 2), q, if hit then hit.Material.Name else "nothing" }
				end
				break
			end
		end
		-- one short and wide is the corner where two roads part, not a hole
		if first and (holes * every > 2.5 or wide <= 4) and once(p, first[2]) then tell("gap", first[1], called(p) .. " and " .. called(first[2]), string.format("%s shows between them, about %.1f studs wide and %.0f long", first[3], wide, holes * every), wide * holes * every) end
		if stepTo and once(p, stepTo) then tell("step", stepAt, called(p) .. " and " .. called(stepTo), string.format("the same surface goes on %.2f studs %s", math.abs(high), if high > 0 then "higher" else "lower"), math.abs(high)) end
	end
end
local function poked(p: any)
	local c, s = p.CFrame, p.Size / 2
	local nx, nz = math.clamp(math.floor(s.X), 1, 12), math.clamp(math.floor(s.Z), 1, 12)
	local count, high, where = 0, 0, nil :: any
	for x = 1, nx do
		for z = 1, nz do
			local top = c * Vector3.new(-s.X + 2 * s.X * (x - 0.5) / nx, s.Y, -s.Z + 2 * s.Z * (z - 0.5) / nz)
			local hit = world:Raycast(top + UP * 6, UP * -5.93, ground)
			if hit then
				count += 1
				if hit.Position.Y - top.Y > high then high, where = hit.Position.Y - top.Y, hit.Position end
			end
		end
	end
	if where then tell("ground", where, called(p), string.format("the ground comes up to %.1f studs above it, on about %.0f%% of it", high, 100 * count / (nx * nz)), count) end
end
-- narrow slots in the ground, as they appear where two pieces of ground do not meet
local function slots(x0: number, z0: number)
	local n = SIDE // 4
	local h: { { any } } = {}
	for i = -2, n + 2 do
		h[i] = {}
		for k = -2, n + 2 do
			local at = Vector3.new(x0 + i * 4 + 2, 2000, z0 + k * 4 + 2)
			local hit = if grown(at) then world:Raycast(at, UP * -3000, ground) else nil
			h[i][k] = if hit and hit.Material ~= Enum.Material.Water then hit.Position.Y else nil
		end
	end
	local count, deep, where = 0, 0, nil :: any
	for i = 0, n - 1 do
		for k = 0, n - 1 do
			local y = h[i][k]
			if not y then continue end
			for _, w in { { h[i - 1][k], h[i + 1][k], h[i + 2][k] }, { h[i][k - 1], h[i][k + 1], h[i][k + 2] } } do
				if not w[1] then continue end
				local other = math.max(w[2] or -math.huge, w[3] or -math.huge)
				local less = math.min(w[1], other) - y
				if less > 3 and math.abs(w[1] - other) < 6 then
					count += 1
					if less > deep then deep, where = less, Vector3.new(x0 + i * 4 + 2, y, z0 + k * 4 + 2) end
					break
				end
			end
		end
	end
	if where then
		local cover = world:Raycast(where + UP * (deep + 3), UP * -(deep + 2))
		if not cover or cover.Instance == terrain then tell("slot", where, "the ground", string.format("a narrow slot, up to %.1f studs deep and about %d studs long", deep, count * 4), deep * count) end
	end
end

local done = ask.from
while done < #ask.tiles and os.clock() < until_ do
	done += 1
	local x0, z0 = ask.tiles[done][1], ask.tiles[done][2]
	shaped = {}
	for _, b in ask.ground do if b[1] < x0 + SIDE + 12 and b[3] > x0 - 12 and b[2] < z0 + SIDE + 12 and b[4] > z0 - 12 then table.insert(shaped, b) end end
	if #shaped > 0 then slots(x0, z0) end
	for _, p in world:GetPartBoundsInBox(CFrame.new(x0 + SIDE / 2, 1000, z0 + SIDE / 2), Vector3.new(SIDE, 4000, SIDE)) do
		local at = p.Position
		if p == terrain or at.X < x0 or at.X >= x0 + SIDE or at.Z < z0 or at.Z >= z0 + SIDE then continue end -- the next square has it
		local new = own(p)
		if (new or grown(at)) and seen(p) then floating(p) end
		if new or grown(at) then if flat(p) then poked(p) end end
		if not new then continue end
		if block(p) and seen(p) then flicker(p, world:GetPartBoundsInBox(p.CFrame, p.Size + Vector3.one * 0.1)) end
		stuck(p)
		if flat(p) then edges(p) end
	end
end
return HttpService:JSONEncode({ done = done, found = found })
