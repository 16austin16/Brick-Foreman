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

-- models in the world: placed by themselves, and never pulled away from where the owner put them
local function world() return ws:FindFirstChild("PlacedModels") end
local function x(name) return world():FindFirstChild(name):GetPivot().X end
app.place('{"A":{"model":"Cone","at":[10,0,0],"turn":90},"B":{"model":"Cone","at":[20,0,0],"scale":2},"C":{"model":"Late","at":[30,0,0]}}') p.tick()
eq(#world():GetChildren(), 2, "both cones stand") eq(x("A"), 10, "at its spot") eq(({ world():FindFirstChild("A"):GetPivot():GetComponents() })[6], 1, "turned") eq(world():FindFirstChild("B"):GetScale(), 2, "scaled") eq(rs:FindFirstChild("Models"):FindFirstChild("Cone"):GetPivot().X, 0, "the original stays")
local records = calls.records p.tick() eq(calls.records, records, "placed once") eq(p.missing(), "", "nothing missing")
app.model("Late", "cone") p.tick() eq(world():FindFirstChild("C"), nil, "not before it is added") click("Add 1 model") eq(x("C"), 30, "stands right after adding")
local a, b = world():FindFirstChild("A"), world():FindFirstChild("B") a:PivotTo(env.CFrame.new(11, 0, 0)) make("Script", "Mine").Parent = b
app.place('{"A":{"model":"Cone","at":[10,0,0],"turn":90},"B":{"model":"Cone","at":[25,0,0],"scale":2},"C":{"model":"Late","at":[30,0,0]}}') p.tick() eq(x("A"), 11, "moved by the owner: stays") eq(x("B"), 25, "moved in the game") eq(world():FindFirstChild("B"), b, "the same one")
app.model("Cone", "cone") p.tick() click("Add 1 model") assert(world():FindFirstChild("A") ~= a, "the new version stands there") eq(x("A"), 11, "where the owner put the old one") assert(world():FindFirstChild("B"):FindFirstChild("Mine"), "with what the owner added") eq(#world():FindFirstChild("B"):GetChildren(), #cone:GetChildren() + 2, "the shelf's own script came along once")
world():FindFirstChild("C"):Destroy() app.write("src/server/A.server.luau", "c2") p.tick() eq(world():FindFirstChild("C"), nil, "taken out: stays away") eq(p.missing(), "C", "listed") p.restart() p.tick() eq(p.missing(), "C", "also after reopening") click("Place them here") eq(x("C"), 30, "back after a click") eq(p.missing(), "", "list empty")
app.write("Assets/Placements.json", "{ broken") p.tick() eq(#world():GetChildren(), 3, "a broken list moves nothing") eq(#calls.warnings, 2, "and is reported") table.remove(calls.warnings)
calls.busy = true app.place('{}') p.tick() eq(#world():GetChildren(), 3, "waits for Studio") calls.busy = false p.tick() eq(world():FindFirstChild("C"), nil, "gone from the game, gone here") eq(#world():GetChildren(), 2, "moved and extended ones are the owner's") eq(world():FindFirstChild("A"):GetAttribute("GameMakerPlaced"), nil, "and no longer the app's")
app.place('{"D":{"model":"Cone","at":[5,0,0]}}') p.tick() -- scripts changed in Studio come back into the app when the owner says so, together with what changed in the app meanwhile
app.write("src/server/Edit.server.luau", "one\r\ntwo\r\nthree\r\nfour\r\nfive\r\n") p.tick() local e = server:FindFirstChild("Edit") local function look() for _ = 1, 7 do p.tick() end end
e.Source = "ONE\ntwo\nthree\nfour\nfive\n" look() eq(p.edited(), "ServerScriptService.Server.Edit", "noticed by itself") eq(app.offers(), "take src/server/Edit.server.luau", "the app has the text")
click("Bring them into the app") assert(string.find(panel(), "src/server/Edit.server.luau|", 1, true), panel()) eq(app.file("src/server/Edit.server.luau"), "ONE\r\ntwo\r\nthree\r\nfour\r\nfive\r\n", "in the file, which keeps its line ends") p.tick() eq(p.edited(), "", "nothing left") look() eq(app.offers(), "", "nor in the app")
e.Source = "UNO\ntwo\nthree\nfour\nfive\n" app.write("src/server/Edit.server.luau", "ONE\ntwo\nthree\nfour\nCINCO\n") look() eq(e.Source, "UNO\ntwo\nthree\nfour\nfive\n", "kept") eq(app.offers(), "merge src/server/Edit.server.luau", "both changed") click("Bring them into the app") p.tick() eq(e.Source, "UNO\ntwo\nthree\nfour\nCINCO\n", "both are here") eq(app.file("src/server/Edit.server.luau"), e.Source, "and there") eq(p.edited(), "", "settled")
e.Source = "mine\n" app.write("src/server/Edit.server.luau", "theirs\n") look() eq(app.offers(), "choose src/server/Edit.server.luau", "the same lines") click("Bring them into the app") assert(string.find(panel(), "choose", 1, true), panel()) eq(app.file("src/server/Edit.server.luau"), "theirs\n", "not without asking") eq(app.choose(), "src/server/Edit.server.luau") p.tick() eq(app.file("src/server/Edit.server.luau"), "mine\n", "chosen") eq(p.edited(), "", "done")
click("Disconnect this place") world():FindFirstChild("D"):Destroy() ss:SetAttribute("GameMakerPlacedHere", nil) click("Choose a game") click("Connect to Sync Test") eq(world():FindFirstChild("D"), nil, "connecting an own place adds nothing to its map") click("Place them here") eq(x("D"), 5, "until asked")

-- models an imported game already had count as here; new ones, changed ones and ones the app places do not
app.model("Old", "older") app.imported() app.write("src/server/A.server.luau", "c3") p.tick() eq(string.find(panel(), "Add 1 model"), nil, "not asked for") assert(string.find(panel(), "1 model was in the game when you imported it"), panel()) p.tick() eq(app.state(), "/1", "the app hears of none")
click("not in this place") button("Add 1 model") click("models from before the import are here") eq(string.find(panel(), "Add 1 model"), nil, "taken back")
app.place('{"D":{"model":"Cone","at":[5,0,0]},"O":{"model":"Old","at":[7,0,0]}}') p.tick() button("Add 1 model") app.place('{"D":{"model":"Cone","at":[5,0,0]}}') p.tick() eq(string.find(panel(), "Add 1 model"), nil, "only while it is placed")
-- one whose file changed is not new: the place keeps what it has, until the owner wants the changed one or takes the old ones as missing
app.model("Old", "textured") p.tick() assert(string.find(panel(), "Changed files: Old", 1, true), panel()) for _, no in { "New models", "Add 1 model" } do eq(string.find(panel(), no, 1, true), nil, no) end p.tick() eq(app.waits(), "", "nothing waits for the app")
click("Keep what is here") eq(string.find(panel(), "Changed files", 1, true), nil, "asked once") assert(string.find(panel(), "1 model was in the game when you imported it"), panel()) p.restart() p.tick() eq(string.find(panel(), "Changed files", 1, true), nil, "also after reopening")
click("not in this place") button("Add 1 model") click("models from before the import are here") app.model("Old", "other") p.tick() button("Add the changed model") app.place('{"D":{"model":"Cone","at":[5,0,0]},"O":{"model":"Old","at":[7,0,0]}}') p.tick() button("Add 1 model") app.place('{"D":{"model":"Cone","at":[5,0,0]}}') p.tick()
click("Add the changed model") assert(rs:FindFirstChild("Models"):FindFirstChild("Old"), "added when asked") eq(string.find(panel(), "Changed files", 1, true), nil, "and done") app.model("Old", "textured") p.tick() click("Add 1 model") eq(string.find(panel(), "when you imported it"), nil, "nothing assumed")

-- models the owner says the game does not need are no longer offered, until they change, are placed or are wanted after all
app.model("Kit", "textured") app.model("Tool", "textured") p.tick() button("Add 2 models") p.tick() eq(app.waits(), "Kit,Tool", "the app hears which")
eq(app.need("Kit", false), "Kit", "said") p.tick() button("Add 1 model") eq(string.find(panel(), "Kit", 1, true), nil, "not offered") p.tick() eq(app.waits(), "Tool", "only the other") local asked = app.requests() records = calls.records p.tick() eq(calls.records, records, "nothing synced again") eq(tonumber(app.requests()), tonumber(asked) + 1, "one question")
assert(string.find(app.need("Cone", false), "placed in the world"), "a placed one is needed") app.need("Tool", false) p.tick() eq(string.find(panel(), "Add 1 model"), nil, "none left") eq(app.need("Tool", true), "Kit", "wanted after all") p.tick() click("Add 1 model") assert(rs:FindFirstChild("Models"):FindFirstChild("Tool"), "added") eq(rs:FindFirstChild("Models"):FindFirstChild("Kit"), nil, "left out")
app.model("Kit", "other") p.tick() button("Add 1 model") app.need("Kit", false) p.tick() app.place('{"D":{"model":"Cone","at":[5,0,0]},"K":{"model":"Kit","at":[9,0,0]}}') p.tick() button("Add 1 model") app.place('{"D":{"model":"Cone","at":[5,0,0]}}') p.tick() eq(string.find(panel(), "Add 1 model"), nil, "only while it is placed")

-- a model with a list goes in as parts, where the game's code looks for them; what stands there from elsewhere is replaced, and Undo can bring it back
local assets = make("Folder", "Assets") assets.Parent = rs local vehicles = make("Folder", "Vehicles") vehicles.Parent = assets local mine = make("Model", "Car") mine.Parent = vehicles make("MeshPart", "Main").Parent = mine
local function car(color) return '{"materials":{"Paint":{"material":"SmoothPlastic","color":"' .. color .. '","attributes":{"Paint":true}}},"models":[{"name":"Car","in":"ReplicatedStorage.Assets.Vehicles","attributes":{"EngineMount":{"at":[1,2,3]}},"parts":[{"object":"Body_Shell","collision":"precise"}]},{"name":"Car_Hood","in":"ReplicatedStorage.Assets.Parts","object":"Car_Hood","collision":"none"}]}' end
app.parts("Car", car("ff0000")) p.tick() assert(string.find(panel(), "Car (2 parts)", 1, true), panel()) assert(string.find(panel(), "1 model that is there already is replaced", 1, true), panel()) p.tick() eq(app.waits(), "Car", "the app knows") records = calls.records click("Add 1 model") eq(calls.records, records + 1, "one step")
local whole, hood = vehicles:FindFirstChild("Car"), assets:FindFirstChild("Parts"):FindFirstChild("Car_Hood") assert(whole ~= mine) eq(#vehicles:GetChildren(), 1, "replaced") eq(rawget(mine, "_dead"), nil, "Undo can bring it back") eq(#mine:GetChildren(), 1, "as it was")
eq(whole:GetAttribute("EngineMount").Y, 2, "a place") local shell = whole:FindFirstChild("Body_Shell"):FindFirstChild("Main") eq(shell.Shape, "PreciseConvexDecomposition", "collisions") eq(shell.CanCollide, true, "solid") eq(shell:GetAttribute("Paint"), true, "marked as paint") eq(shell.Color.list[1], 1, "red")
eq(#hood:GetChildren(), 2, "a piece for each material") eq(hood:FindFirstChild("Piece2"):GetAttribute("Material"), "Glass", "its material") eq(hood:FindFirstChild("Main").CanCollide, false, "nothing to bump into") eq(rs:FindFirstChild("Models"):FindFirstChild("Car"), nil, "not on the shelf") eq(string.find(panel(), "Add 1 model"), nil, "done")
assert(string.find(app.uploaded(), string.match(hood:FindFirstChild("Main").MeshId, "%d+"), 1, true), "test copies can use the shape") make("Script", "Mine").Parent = hood n = #calls.uploads app.parts("Car", car("0000ff")) p.tick() button("Add 1 model") eq(string.find(panel(), "there already", 1, true), nil, "its own older version") click("Add 1 model") eq(#calls.uploads, n, "only the list changed: nothing to upload")
hood = assets:FindFirstChild("Parts"):FindFirstChild("Car_Hood") eq(hood:FindFirstChild("Main").Color.list[3], 1, "blue") assert(hood:FindFirstChild("Mine"), "with what the owner added") eq(#hood:GetChildren(), 3, "no old pieces") hood:Destroy() p.tick() button("Add 1 model") click("Add 1 model") p.tick()
app.write("Assets/Models/Car/Car.parts.json", "{ broken") p.tick() eq(string.find(panel(), "Add 1 model"), nil, "a broken list is not offered") eq(#vehicles:GetChildren(), 1, "and changes nothing") assert(string.find(table.remove(calls.warnings), "Car is not offered", 1, true)) app.write("Assets/Models/Car/Car.parts.json", car("0000ff")) p.tick()

-- a change to the map waits for two clicks, is one undo step, and does nothing at all when something in it is not here
local town = make("Folder", "Town") town.Parent = ws local shed = make("Folder", "Shed") shed.Parent = town
app.write("Assets/MapChanges/01-Shed.luau", 'return { about = "A tower instead of the shed.", changes = { { op = "remove", path = "Workspace.Town.Shed" }, { op = "part", name = "Tower", at = { 0, 10, 0 }, size = { 4, 20, 4 }, properties = { Color = { 255, 0, 0 } } } } }') p.tick()
assert(string.find(panel(), "Map change 01-Shed: A tower instead of the shed.", 1, true), panel()) p.tick() eq(app.maps(), "01-Shed", "the app knows") eq(shed.Parent, town, "nothing by itself") click("Put it in") assert(string.find(panel(), "Download a Copy", 1, true), "advice first") eq(shed.Parent, town, "still nothing") click("Not now") click("Put it in")
records = calls.records click("I have a copy") eq(calls.records, records + 1, "one step") eq(shed.Parent, nil, "removed") eq(rawget(shed, "_dead"), nil, "Undo can bring it back") local tower = ws:FindFirstChild("MapChanges"):FindFirstChild("01-Shed"):FindFirstChild("Tower") eq(tower.Size.Y, 20, "added") eq(tower.Color.X, 1, "red") eq(string.find(panel(), "Map change", 1, true), nil, "done") p.tick() eq(app.maps(), "", "and the app knows")
p.restart() p.tick() eq(string.find(panel(), "Map change", 1, true), nil, "also after reopening") ss:SetAttribute("GameMakerMaps", nil) p.tick() button("Put it in") click("Put it in") records = calls.records click("I have a copy") eq(calls.records, records, "no half change") assert(string.find(panel(), "01-Shed: the map was not changed: Workspace.Town.Shed is not in this place", 1, true), panel()) eq(#ws:FindFirstChild("MapChanges"):GetChildren(), 1, "nothing twice")
click("My map already has this") eq(string.find(panel(), "Map change", 1, true), nil, "the owner had it") table.remove(calls.warnings) p.tick()
-- things kept in storage can be changed too, but nothing there that comes from the game's files
local decor = make("Folder", "Decor") decor.Parent = ss local snow, twin = make("Part", "Snow"), make("Part", "Snow") for i, s in { snow, twin } do s.Position = Vector3.new(i * 20, 5, 0) s.Parent = decor end
app.write("Assets/MapChanges/02-Snow.luau", 'return { about = "Snow sits higher.", changes = { { op = "set", path = "ServerStorage.Decor.Snow", near = { 40, 5, 0 }, properties = { Size = { 9, 1, 9 } } } } }') p.tick() click("Put it in") click("I have a copy") eq(twin.Size.X, 9, "the one meant") assert(not snow.Size or snow.Size.X ~= 9, "not the other") eq(string.find(panel(), "Map change", 1, true), nil, "done")
-- a window that was open during an update of the app has a plugin that knows nothing of lights, tags and folders
app.write("Assets/MapChanges/02-Tags.luau", 'return { about = "A tagged post.", changes = { { op = "part", name = "Lit", at = { 0, 1, 0 }, size = { 1, 1, 1 }, folder = "Posts" } } }') app.older(true) p.tick() click("Put it in") click("I have a copy") assert(string.find(panel(), "needs the newer Brick Foreman plugin", 1, true), panel()) eq(ws:FindFirstChild("MapChanges"):FindFirstChild("02-Tags"), nil, "not put in without them") table.remove(calls.warnings)
app.older(false) p.tick() click("Put it in") click("I have a copy") assert(ws:FindFirstChild("MapChanges"):FindFirstChild("02-Tags"):FindFirstChild("Posts"):FindFirstChild("Lit"), "with the newer one") eq(string.find(panel(), "Map change", 1, true), nil, "done")
decor:SetAttribute("GameMakerPath", "x") app.write("Assets/MapChanges/03-Snow.luau", 'return { about = "No snow.", changes = { { op = "remove", path = "ServerStorage.Decor.Snow", near = { 40, 5, 0 } } } }') p.tick() click("Put it in") click("I have a copy") assert(string.find(panel(), "comes from the game's files", 1, true), panel()) eq(twin.Parent, decor, "left alone") click("My map already has this") table.remove(calls.warnings) p.tick()

-- the app closes and comes back
app.close() p.tick() assert(string.find(panel(), "Open the app"), panel()) app.open() app.write("src/server/A.server.luau", "d") p.tick() eq(server:FindFirstChild("A").Source, "d", "catches up")
-- an imported game whose client scripts were once taken for modules: the wrong copy goes, the real script gets the approved version, an edited one is kept
local client = sps:FindFirstChild("Client") if not client then client = make("Folder", "Client") client.Parent = sps end
local function was(name, text) local s = make("LocalScript", name) s.Source = text s.Parent = client return s end
app.write("src/client/Hud.local.luau", "hud 1\n") app.write("src/client/Map.local.luau", "map 1\n") app.write("src/client/Hud.local.luau", "hud 2\n") app.write("src/client/Map.local.luau", "map 2\n") app.imported()
local hud, map = was("Hud", "hud 1\n"), was("Map", "my own map")
local wrong = make("ModuleScript", "Hud.local") wrong.Source = "hud 2\n" wrong:SetAttribute("GameMakerPath", "StarterPlayer.StarterPlayerScripts:StarterPlayerScripts.Client:Folder.Hud.local:ModuleScript") wrong:SetAttribute("GameMakerSource", app.print("hud 2\n")) wrong.Parent = client
p.tick()
eq(client:FindFirstChild("Hud.local"), nil, "the wrong copy is gone") eq(hud.Source, "hud 2\n", "the real one is up to date") eq(map.Source, "my own map", "the owner's edit is kept") assert(string.find(p.edited(), "Client.Map", 1, true), p.edited()) assert(not string.find(p.edited(), "Hud", 1, true), p.edited())
-- models by themselves, once the owner turned that on
app.model("Auto", "11") p.tick() button("Add 1 model") app.auto(true) p.tick() eq(string.find(panel(), "Add 1 model"), nil, "nothing to click") local models = rs:FindFirstChild("Models") local mine = models:FindFirstChild("Auto") assert(mine, "in without a click") p.tick() eq(app.waits(), "", "nothing waits")
app.model("Auto", "12") p.tick() assert(models:FindFirstChild("Auto") ~= mine, "a new version as well") records = calls.records p.tick() eq(calls.records, records, "once")
-- refused: said once, not tried over and over, and a click tries again
local sent = #calls.uploads p.restart() for _ = 1, 3 do p.tick() end app.model("Again", "16") p.tick() assert(models:FindFirstChild("Again"), "in") eq(#calls.uploads, sent, "what was uploaded before Studio was closed is not uploaded again")
calls.refuse = true app.forget() app.model("Fresh", "13") p.restart() p.tick() p.tick() eq(models:FindFirstChild("Fresh"), nil, "a window that was just opened waits a moment") p.tick() assert(string.find(panel(), "did not take", 1, true), panel()) local warned = #calls.warnings p.tick() p.tick() eq(#calls.warnings, warned, "not tried again") assert(string.find(app.note(), "Fresh could not go in by itself: Roblox did not take", 1, true), app.note()) assert(string.find(panel(), "Fresh could not go in by itself", 1, true), panel())
calls.refuse = false click("Add 1 model") assert(models:FindFirstChild("Fresh"), "after a click") while #calls.warnings >= warned do table.remove(calls.warnings) end
-- a map change clicked while a model goes in waits for it, and then goes in by itself
app.forget() p.restart() for _ = 1, 3 do p.tick() end app.write("Assets/MapChanges/09-Post.luau", 'return { about = "A post.", changes = { { op = "part", name = "Post", at = { 0, 1, 0 }, size = { 1, 1, 1 } } } }') app.model("Slow", "17") local clicked = false
local function post() local f = ws:FindFirstChild("MapChanges") return f and f:FindFirstChild("09-Post") end
calls.during = function() assert(string.find(panel(), "only changes when you click Put it in", 1, true), panel()) click("Put it in") click("I have a copy") assert(string.find(panel(), "Goes into your map as soon as this model is done", 1, true), panel()) eq(post(), nil, "not in between") clicked = true end
p.tick() assert(clicked, "a model was going in") assert(models:FindFirstChild("Slow"), "done first") p.tick() assert(post(), "then the map") eq(string.find(panel(), "Map change", 1, true), nil, "and nothing is left to click")
-- several map changes with one click: in their order, each its own undo step, and it stops at one that fails
local function mapFile(name, more) app.write("Assets/MapChanges/" .. name .. ".luau", 'return { about = "' .. name .. '.", changes = { ' .. (more or '{ op = "part", name = "P", at = { 0, 1, 0 }, size = { 1, 1, 1 } }') .. ' } }') end
local function isIn(name) local f = ws:FindFirstChild("MapChanges") return f ~= nil and f:FindFirstChild(name) ~= nil end
mapFile("11-A") p.tick() eq(string.find(panel(), "Add all", 1, true), nil, "one needs no such button") mapFile("12-B") mapFile("13-C") p.tick() click("Add all 3 map changes") assert(string.find(panel(), "Download a Copy", 1, true), "advice first") assert(string.find(panel(), "13-C ", 1, true), panel()) eq(isIn("11-A"), false, "still nothing")
click("Not now") button("Add all 3 map changes") click("Add all 3 map changes") records = calls.records click("I have a copy, put them all in") eq(calls.records, records + 3, "three steps in Undo") assert(isIn("11-A") and isIn("12-B") and isIn("13-C"), "all in") eq(string.find(panel(), "ap change", 1, true), nil, "nothing left") p.tick() eq(app.maps(), "", "the app knows")
mapFile("14-A") mapFile("15-B", '{ op = "remove", path = "Workspace.Nowhere.Shed" }') mapFile("16-C") p.tick() click("Add all 3 map changes") click("I have a copy, put them all in") assert(isIn("14-A"), "the first") eq(isIn("16-C"), false, "not the one after the one that failed") assert(string.find(panel(), "15-B: the map was not changed", 1, true) and string.find(panel(), "the map change after it is not in yet", 1, true), panel()) table.remove(calls.warnings)
p.tick() p.tick() eq(isIn("16-C"), false, "nor later by itself") assert(string.find(panel(), "the map change after it is not in yet", 1, true), "and the panel still says why") click("Add all 2 map changes") click("Not now") click("My map already has this") eq(string.find(panel(), "Add all", 1, true), nil, "one left") click("Put it in") click("I have a copy") assert(isIn("16-C"), "by hand")
-- clicked while a model goes in: they wait, and a version nobody agreed to does not go in
app.forget() p.restart() for _ = 1, 3 do p.tick() end mapFile("17-A") mapFile("18-B") app.model("Slow2", "23") clicked = false calls.during = function() click("Add all 2 map changes") click("I have a copy, put them all in") assert(string.find(panel(), "after the ones before it", 1, true), panel()) eq(isIn("17-A"), false, "not in between") clicked = true end
p.tick() assert(clicked, "a model was going in") p.tick() assert(isIn("17-A") and isIn("18-B"), "then both") eq(string.find(panel(), "ap change", 1, true), nil, "nothing left")
app.forget() p.restart() for _ = 1, 3 do p.tick() end mapFile("19-A") mapFile("20-B") app.model("Slow3", "24") calls.during = function() click("Add all 2 map changes") click("I have a copy, put them all in") mapFile("19-A", '{ op = "part", name = "Q", at = { 0, 9, 0 }, size = { 1, 1, 1 } }') end
p.tick() p.tick() eq(isIn("19-A") or isIn("20-B"), false, "changed meanwhile") assert(string.find(panel(), "19-A changed meanwhile", 1, true), panel()) button("Add all 2 map changes") click("Add all 2 map changes") click("I have a copy, put them all in") assert(isIn("19-A") and isIn("20-B"), "after another click") while #calls.warnings > warned do table.remove(calls.warnings) end
-- the app is closed while a model goes in: it goes on by itself afterwards, and what is on Roblox already is not uploaded again
app.forget() p.restart() for _ = 1, 3 do p.tick() end local knew = app.known() app.model("Lost", "t18") n = #calls.uploads warned = #calls.warnings calls.during = function() app.close() end p.tick() eq(models:FindFirstChild("Lost"), nil, "not in yet") eq(#calls.uploads, n + 1, "only the shape") p.tick() assert(string.find(panel(), "Open the app", 1, true), panel()) app.open() p.tick() assert(models:FindFirstChild("Lost"), "in by itself") eq(#calls.uploads, n + 4, "only its three pictures, not the shape again") eq(app.known(), knew + 4, "and the shape was told later") while #calls.warnings > warned do table.remove(calls.warnings) end
-- what another window uploaded meanwhile is known, and what the owner put inside a part moves along
n = #calls.uploads app.learn(19) app.model("Known", "19") p.tick() p.tick() assert(models:FindFirstChild("Known"), "in") eq(#calls.uploads, n, "not twice") local inside, place = make("Script", "Inside"), models:FindFirstChild("Known"):GetChildren()[1] inside.Parent = place app.model("Known", "21") p.tick() p.tick() local after = models:FindFirstChild("Known"):GetChildren()[1] assert(after ~= place, "a new part") eq(inside.Parent, after, "with the owner's script")
-- something the owner made under that name is theirs
local theirs = make("Model", "Bench") theirs.Parent = models app.model("Bench", "14") p.tick() p.tick() eq(models:FindFirstChild("Bench"), theirs, "left alone") button("Add 1 model") click("Add 1 model") assert(models:FindFirstChild("Bench") ~= theirs, "replaced when asked") app.auto(false) p.tick() app.model("Auto", "15") p.tick() p.tick() button("Add 1 model")
click("Disconnect this place") app.write("src/server/A.server.luau", "e") p.tick() eq(server:FindFirstChild("A").Source, "d", "disconnected") eq(ss:GetAttribute("GameMakerGame"), nil, "mark removed") eq(#calls.warnings, 1, "warnings: " .. table.concat(calls.warnings, "; "))
