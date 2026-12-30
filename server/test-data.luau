-- Made by Brick Foreman for trying a version in Studio. It is never part of the game itself.
-- Stands in for DataStoreService, which does not work in a place that is not published. What the game saves goes to
-- a file of the app, so it is still there the next time you press Play. Real players' data is never read or changed.
local HttpService = game:GetService("HttpService")
local RunService = game:GetService("RunService")
local Players = game:GetService("Players")
local REAL = game:GetService("DataStoreService" :: any)
if not RunService:IsServer() then return REAL end

local URL, KEY = "__URL__", "__KEY__"
-- entry: j the value as JSON, u user ids, m metadata, c created, t updated, n version
type Entry = { j: string, u: { number }?, m: any?, c: number, t: number, n: number }
local stores: { [string]: { [string]: Entry } } = {}
local unsent: { any } = {}
local warned = false
-- who plays this test: the first player to join
local me: { id: number, name: string }? = nil
local function player(): { id: number, name: string }?
	if not me then
		local p = Players:GetPlayers()[1]
		-- in a test with several players their ids are -1, -2 and so on, and they join in any order
		if p and p.UserId < 0 then p = Players:GetPlayerByUserId(-1) end
		if p then me = { id = p.UserId, name = p.Name } end
	end
	return me
end
Players.PlayerAdded:Connect(player)

local function ask(method: string, body: any?): any?
	local ok, r = pcall(function()
		return HttpService:RequestAsync({
			Url = URL,
			Method = method,
			Headers = { ["Content-Type"] = "application/json", ["X-Test-Data"] = KEY },
			Body = if body then HttpService:JSONEncode(body) else nil,
		})
	end)
	if ok and r.Success then
		local good, v = pcall(function() return HttpService:JSONDecode(r.Body) end)
		return if good then v else nil
	end
	if not warned then
		warned = true
		warn("[Brick Foreman] Test data is only kept until you press Stop, because the app cannot be reached.")
	end
	return nil
end
local round = "" -- which start of these saves this is, so that a late one does not land in the next
local before = ask("GET")
if before then
	stores = before.stores
	round = before.round or ""
	print("[Brick Foreman] This test uses test data instead of real datastores. It is kept between tests.")
end
-- saves of a prepared test player. They become the real player's once there is one; until then nobody sees them.
local waiting: { { store: string, key: string, entry: Entry } } = {}
for store, data in stores do
	for key, e in data do
		if string.find(key, "{player", 1, true) or string.find(e.j, "{player", 1, true) then table.insert(waiting, { store = store, key = key, entry = e }) end
	end
end
for _, w in waiting do stores[w.store][w.key] = nil end
local function settle()
	local p = if #waiting > 0 then player() else nil
	if not p then return end
	local list, id = waiting, tostring(p.id)
	waiting = {}
	local function fill(s: string): string
		s = string.gsub(s, '"{player:number}"', id)
		s = string.gsub(s, "{playerName}", p.name)
		return (string.gsub(s, "{player}", id))
	end
	for _, w in list do
		local key, e = fill(w.key), w.entry
		e.j = fill(e.j)
		if key ~= w.key then
			e.u = { p.id }
			table.insert(unsent, { store = w.store, key = w.key })
		end
		if not stores[w.store][key] then
			stores[w.store][key] = e
			table.insert(unsent, { store = w.store, key = key, entry = e })
		end
	end
	print("[Brick Foreman] You play as the test player that was picked.")
end

-- Somebody in a test with several players left and comes back. Studio gives them a new number, so everything saved
-- under the old one moves to the new one, and the game finds it as it would for a real player.
local function handOver(was: string, now: string)
	local old, id, oldName, name = "-" .. was, "-" .. now, "Player" .. was, "Player" .. now
	-- a store's key may have the number right after a word; inside a value "slot-2" is not a player
	local function swap(s: string, isKey: boolean?): string
		s = string.gsub(s, (if isKey then "%f[%-%d]" else "%f[%-%w]") .. "%-" .. was .. "%f[%D]", id)
		return (string.gsub(s, "%f[%w]" .. oldName .. "%f[%W]", name))
	end
	local function walk(v: any, key: any): any
		if type(v) == "string" then return swap(v) end
		if type(v) == "number" then
			-- a number is only a player where it is called an id, or in a list
			local named = type(key) == "number" or (type(key) == "string" and (string.find(string.lower(key), "id", 1, true) or string.find(string.lower(key), "owner", 1, true)))
			return if named and tostring(v) == old then tonumber(id) else v
		end
		if type(v) ~= "table" then return v end
		local out = {}
		for k, x in pairs(v) do out[if type(k) == "string" then swap(k) else k] = walk(x, k) end
		return out
	end
	for store, data in stores do
		local moved = {}
		for key, e in data do
			local to, j = swap(key, true), if string.find(e.j, was, 1, true) then HttpService:JSONEncode(walk(HttpService:JSONDecode(e.j), nil)) else e.j
			if to ~= key or j ~= e.j then table.insert(moved, { key = key, to = to, j = j }) end
		end
		for _, m in moved do
			local e = data[m.key]
			data[m.key] = nil
			if m.to ~= m.key then table.insert(unsent, { store = store, key = m.key }) end
			e.j = m.j
			if e.u then for i, u in e.u do if tostring(u) == old then e.u[i] = tonumber(id) :: number end end end
			data[m.to] = e
			table.insert(unsent, { store = store, key = m.to, entry = e })
		end
	end
end
if script then
	script:GetAttributeChangedSignal("HandOver"):Connect(function()
		local was, now = string.match(tostring(script:GetAttribute("HandOver")), "^(%d+)>(%d+)$")
		if not was then return end
		handOver(was :: string, now :: string)
		script:SetAttribute("HandOver", nil)
	end)
end

-- what a real datastore refuses, so a mistake shows up here too
local function check(v: any, path: string)
	local t = typeof(v)
	if t == "table" then
		local list, named = false, false
		for k, x in pairs(v) do
			if type(k) == "number" then list = true elseif type(k) == "string" then named = true else error("104: Cannot store " .. typeof(k) .. " as a key in data store" .. path, 0) end
			check(x, path .. "." .. tostring(k))
		end
		if list and named then error("104: Cannot store a table that is both a list and a dictionary in data store" .. path, 0) end
	elseif t ~= "string" and t ~= "number" and t ~= "boolean" and t ~= "buffer" then
		error("104: Cannot store " .. t .. " in data store. Data stores can only accept valid UTF-8 characters." .. path, 0)
	end
end
local function keyOk(key: any): string
	settle()
	if type(key) == "number" then key = tostring(key) end
	if type(key) ~= "string" then error("Argument 1 missing or nil", 0) end
	if key == "" then error("101: Key name can't be empty.", 0) end
	if #key > 50 then error("102: Key name exceeds the 50 character limit.", 0) end
	return key
end
local function value(e: Entry?): any
	return if e then HttpService:JSONDecode(e.j)[1] else nil
end
local function info(e: Entry?): any
	if not e then return nil end
	return {
		CreatedTime = e.c, UpdatedTime = e.t, Version = string.format("%016X", e.n),
		GetUserIds = function() return table.clone(e.u or {}) end,
		GetMetadata = function() return if e.m then table.clone(e.m) else {} end,
	}
end
local function pages(all: { any }, size: number?): any
	local n, at = math.max(1, size or 50), 1
	local p: any = { IsFinished = #all <= n }
	function p:GetCurrentPage() return table.move(all, (at - 1) * n + 1, math.min(#all, at * n), 1, {}) end
	function p:AdvanceToNextPageAsync()
		if p.IsFinished then error("No pages to advance to", 0) end
		at += 1
		p.IsFinished = at * n >= #all
	end
	return p
end

local function open(kind: string, name: any, scope: any, allScopes: boolean?): any
	if type(name) ~= "string" or name == "" then error("DataStore name can't be empty string", 0) end
	if #name > 50 then error("DataStore name can't be more than 50 characters", 0) end
	local id = kind .. "/" .. name .. "/" .. (if allScopes then "*" else scope or "global")
	stores[id] = stores[id] or {}
	local data = stores[id]
	local store: any = { Name = name }
	settle()

	local function put(key: string, v: any, users: any, meta: any): Entry
		if kind == "ordered" then
			if type(v) ~= "number" or v % 1 ~= 0 then error("103: " .. typeof(v) .. " is not allowed in ordered data stores. Only whole numbers are.", 0) end
		else
			check(v, "")
		end
		local j = HttpService:JSONEncode({ v })
		if #j > 4194304 then error("105: Serialized value exceeds the 4 MB limit.", 0) end
		local old, now = data[key], DateTime.now().UnixTimestampMillis
		data[key] = { j = j, u = users, m = meta, c = if old then old.c else now, t = now, n = if old then old.n + 1 else 1 }
		return data[key]
	end
	-- saved right away: the server is gone a moment after Stop is pressed
	local function send(key: string)
		table.insert(unsent, { store = id, key = key, entry = data[key] })
		local list = unsent
		unsent = {}
		if not ask("POST", { changes = list, player = player(), round = round }) then
			for _, x in unsent do table.insert(list, x) end
			unsent = list
		end
	end

	function store:GetAsync(key: any): (any, any)
		key = keyOk(key)
		task.wait()
		return value(data[key]), info(data[key])
	end
	function store:SetAsync(key: any, v: any, users: any, options: any): string
		key = keyOk(key)
		if v == nil then error("Argument 2 missing or nil", 0) end
		local e = put(key, v, users, if options then options:GetMetadata() else nil)
		send(key)
		return string.format("%016X", e.n)
	end
	function store:UpdateAsync(key: any, change: any): (any, any)
		key = keyOk(key)
		task.wait()
		local v, users, meta = change(value(data[key]), info(data[key]))
		if v == nil then return nil, nil end
		local e = put(key, v, users, meta)
		send(key)
		return value(e), info(e)
	end
	function store:IncrementAsync(key: any, by: number?, users: any, options: any): number
		key = keyOk(key)
		local v = value(data[key]) or 0
		if type(v) ~= "number" then error("The value of this key is not a number", 0) end
		v += by or 1
		put(key, v, users, if options then options:GetMetadata() else nil)
		send(key)
		return v
	end
	function store:RemoveAsync(key: any): (any, any)
		key = keyOk(key)
		local e = data[key]
		data[key] = nil
		if e then send(key) else task.wait() end
		return value(e), info(e)
	end
	if kind == "ordered" then
		function store:GetSortedAsync(up: boolean, size: number, low: number?, high: number?): any
			settle()
			task.wait()
			local all = {}
			for key, e in data do
				local v = value(e)
				if (not low or v >= low) and (not high or v <= high) then table.insert(all, { key = key, value = v }) end
			end
			table.sort(all, function(a, b)
				if a.value ~= b.value then return if up then a.value < b.value else a.value > b.value end
				return a.key < b.key
			end)
			return pages(all, size)
		end
	else
		function store:ListKeysAsync(prefix: string?, size: number?): any
			settle()
			task.wait()
			local all = {}
			for key in data do if not prefix or string.sub(key, 1, #prefix) == prefix then table.insert(all, { KeyName = key }) end end
			table.sort(all, function(a, b) return a.KeyName < b.KeyName end)
			return pages(all, size)
		end
		-- older versions of a value are not kept in a test
		function store:ListVersionsAsync(): any
			task.wait()
			return pages({})
		end
		function store:GetVersionAsync(): (any, any)
			task.wait()
			return nil, nil
		end
		function store:GetVersionAtTimeAsync(): (any, any)
			task.wait()
			return nil, nil
		end
	end
	return store
end

local service: any = { Name = "DataStoreService", ClassName = "DataStoreService", AutomaticRetry = true }
function service:GetDataStore(name: any, scope: any, options: any): any return open("standard", name, scope, options ~= nil and options.AllScopes) end
function service:GetGlobalDataStore(): any return open("standard", "Global", "u") end
function service:GetOrderedDataStore(name: any, scope: any): any return open("ordered", name, scope) end
function service:GetRequestBudgetForRequestType(): number return 1000 end
function service:SetRateLimitForRequestType() end
function service:ListDataStoresAsync(prefix: string?, size: number?): any
	task.wait()
	local all, had = {}, {}
	for id in stores do
		local name = string.match(id, "^standard/(.*)/[^/]*$")
		if name and not had[name] and (not prefix or string.sub(name, 1, #prefix) == prefix) then
			had[name] = true
			table.insert(all, { DataStoreName = name })
		end
	end
	return pages(all, size)
end
return service
