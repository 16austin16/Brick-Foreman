-- Runs after fake-studio.luau and the real plugin: `p` holds the plugin's own functions, `app` changes the game like an approval does.
local rs, sss, ss, ws, sps = services.ReplicatedStorage, services.ServerScriptService, services.ServerStorage, services.Workspace, services.StarterPlayer:FindFirstChild("StarterPlayerScripts")
local function eq(a, b, what) if a ~= b then error(what .. ": expected " .. tostring(b) .. ", got " .. tostring(a), 2) end end
local function button(text) for _, c in calls.widget:FindFirstChild("ScrollingFrame"):GetChildren() do if c.ClassName == "TextButton" and string.find(c.Text, text, 1, true) then return c end end error("no button " .. text, 2) end
local function click(text) button(text).Activated.fns[1]() end
local function panel() local t = {} for _, c in calls.widget:FindFirstChild("ScrollingFrame"):GetChildren() do if c.Text then table.insert(t, c.Text) end end return table.concat(t, "|") end

-- a place that is not ours: nothing is asked, nothing changes
local own = make("Script", "OwnerScript") own.Source = "print('mine')" own.Parent = sss
p.tick() eq(app.requests(), "0", "an unconnected place asks nothing") eq(#rs:GetChildren(), 0, "untouched")

-- connect it by hand: code comes in, the starter ground does not
click("Choose a game") click("Connect to Sync Test")
local server = sss:FindFirstChild("Server") local main = server:FindFirstChild("Main")
eq(main.Source, "print('one <&> ]]> two')\n", "script text survives") eq(main.ClassName, "Script", "class")
eq(sps:FindFirstChild("Client"):FindFirstChild("Gui").ClassName, "LocalScript", "client script") eq(rs:FindFirstChild("Shared"):FindFirstChild("Data").ClassName, "ModuleScript", "json becomes a module")
eq(rs:FindFirstChild("Remotes"):FindFirstChild("Buy").ClassName, "RemoteEvent", "remote") eq(ws:FindFirstChild("Baseplate"), nil, "no starter ground in the owner's own place")
eq(own.Source, "print('mine')", "owner's script") eq(calls.records, 1, "one undo step")
p.tick() eq(calls.records, 1, "nothing to do") eq(p.edited(), "", "nothing edited")

-- an approval changes, adds and removes files
app.write("src/server/Main.server.luau", "print('two')\n") app.write("src/server/New.server.luau", "print('new')\n") app.remove("src/client/Gui.client.luau") p.tick()
eq(main.Source, "print('two')\n", "updated in the same script") eq(server:FindFirstChild("New").Source, "print('new')\n", "added") eq(sps:FindFirstChild("Client"):FindFirstChild("Gui"), nil, "removed")

-- the owner changes a script in Studio: it is never overwritten or removed without a click
main.Source = "print('my edit')" own.Parent = server app.write("src/server/Main.server.luau", "print('three')\n") p.tick()
eq(main.Source, "print('my edit')", "edit kept") eq(p.edited(), "ServerScriptService.Server.Main", "listed") p.tick() eq(app.state(), "ServerScriptService.Server.Main/1", "the app knows")
click("Replace with the app's version") eq(main.Source, "print('three')\n", "replaced after the click") eq(p.edited(), "", "list empty") eq(own.Source, "print('mine')", "own script inside a synced folder stays")
main.Source = "print('edit 2')" app.remove("src/server/Main.server.luau") p.tick() eq(main.Parent, server, "edited script is not deleted") assert(string.find(p.edited(), "no longer in the game"))
main.Source = "print('three')\n" app.write("src/server/New.server.luau", "print('newer')\n") p.tick() eq(server:FindFirstChild("Main"), nil, "unedited one is deleted") eq(own.Parent, server, "owner's script still there")

-- copies the owner makes are theirs
local copy = make("Script", "New") copy.Source = "print('newer')\n" for k, v in pairs(server:FindFirstChild("New"):GetAttributes()) do copy:SetAttribute(k, v) end copy.Parent = ss
app.remove("src/server/New.server.luau") p.tick() eq(copy.Parent, ss, "a copy elsewhere stays") eq(server:FindFirstChild("New"), nil, "original gone")

-- things the game adds to the world later do arrive; what the owner deletes there stays deleted
app.project("Lamp", 2) p.tick() local lamp = ws:FindFirstChild("Lamp") eq(lamp.Size.Y, 2, "lamp size") eq(ws:FindFirstChild("Baseplate"), nil, "still no ground")
lamp.Size = Vector3.new(9, 9, 9) app.write("src/server/A.server.luau", "a") p.tick() eq(lamp.Size.Y, 9, "the owner's change to it stays") app.project("Lamp", 3) p.tick() eq(lamp.Size.Y, 3, "until the game's own version changes")
lamp:Destroy() app.write("src/server/A.server.luau", "b") p.tick() eq(ws:FindFirstChild("Lamp"), nil, "deleted lamp stays away") p.restart() p.tick() eq(ws:FindFirstChild("Lamp"), nil, "also after reopening")

-- Studio busy: tried again, not lost
calls.busy = true app.write("src/server/A.server.luau", "c") p.tick() eq(server:FindFirstChild("A").Source, "b", "waits") calls.busy = false p.tick() eq(server:FindFirstChild("A").Source, "c", "then updates")

-- a game that does not build changes nothing and says why
app.write("default.project.json", "{ broken") p.tick() assert(string.find(panel(), "does not build"), panel()) eq(server:FindFirstChild("A").Source, "c", "place kept") app.project("Lamp", 3) p.tick() eq(string.find(panel(), "does not build"), nil, "recovers")

-- models: only after a click, uploaded once
app.model("Cone", "cone") p.tick() eq(#calls.uploads, 0, "no upload by itself") eq(rs:FindFirstChild("Models"), nil, "not there yet") p.tick() eq(app.state(), "/1/1", "the app sees one waiting")
calls.refuse = true click("Add 1 model") assert(string.find(panel(), "did not take"), panel()) eq(rs:FindFirstChild("Models"), nil, "a refused upload changes nothing") calls.refuse = false
click("Add 1 model") local cone = rs:FindFirstChild("Models"):FindFirstChild("Cone") eq(#cone:GetChildren(), app.pieces("cone"), "pieces") eq(cone.ClassName, "Model", "a model")
local part = cone:GetChildren()[1] eq(math.round(part.Color.list[2] * 255), 106, "orange") eq(math.round(part.CFrame.Y * 100), 154, "height") assert(part.MeshId == "asset:1001") eq(string.find(panel(), "Add 1"), nil, "nothing waiting")
local n = #calls.uploads local extra = make("Script", "Spin") extra.Parent = cone app.model("Cone", "textured") p.tick() click("Add 1 model") local newer = rs:FindFirstChild("Models"):FindFirstChild("Cone")
assert(newer ~= cone) eq(newer:FindFirstChild("Spin"), extra, "the owner's script moves to the new version") eq(#rs:FindFirstChild("Models"):GetChildren(), 1, "one version") assert(#calls.uploads > n)
assert(string.find(calls.pixel, "200,100,50,255", 1, true), calls.pixel) n = #calls.uploads app.model("Other", "cone") p.tick() click("Add 1 model") eq(#calls.uploads, n, "the same meshes are not uploaded again")

-- the app closes and comes back
app.close() p.tick() assert(string.find(panel(), "Open the app"), panel()) app.open() app.write("src/server/A.server.luau", "d") p.tick() eq(server:FindFirstChild("A").Source, "d", "catches up")
click("Disconnect this place") app.write("src/server/A.server.luau", "e") p.tick() eq(server:FindFirstChild("A").Source, "d", "disconnected") eq(ss:GetAttribute("GameMakerGame"), nil, "mark removed") eq(#calls.warnings, 1, "warnings: " .. table.concat(calls.warnings, "; "))
