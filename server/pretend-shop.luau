-- Stands in for MarketplaceService in the copy of an agent that plays as a stranger (server/player.ts). Everybody starts without passes, a window asks like
-- Roblox's own, and what is bought arrives. No call that could buy something ever reaches the real one.
local Players, Run, Http = game:GetService("Players"), game:GetService("RunService"), game:GetService("HttpService")
local real = game:GetService("MarketplaceService")
local line = script:WaitForChild("Line")
local server = Run:IsServer()
local owned, mine, fire, receipt = {}, {}, {}, nil

for _, n in { "PromptGamePassPurchaseFinished", "PromptProductPurchaseFinished", "PromptPurchaseFinished", "PromptBundlePurchaseFinished", "PromptSubscriptionPurchaseFinished", "PromptPremiumPurchaseFinished" } do
	local b = Instance.new("BindableEvent")
	fire[n], mine[n] = b, b.Event
end
local function closed(player, kind, id, bought)
	if kind == "pass" then
		if bought then
			owned[player.UserId] = owned[player.UserId] or {}
			owned[player.UserId][id] = true
		end
		fire.PromptGamePassPurchaseFinished:Fire(player, id, bought)
	else
		fire.PromptProductPurchaseFinished:Fire(player.UserId, id, bought)
	end
end

local open = {}
local function ask(player, kind, id)
	if open[player] then return end
	local mark = {}
	open[player] = mark
	task.spawn(function()
		if kind == "pass" and owned[player.UserId] and owned[player.UserId][id] then
			line:FireClient(player, "say", "You already own this item.")
			open[player] = nil
			closed(player, kind, id, false)
			line:FireClient(player, "closed", kind, id, false)
			return
		end
		local ok, info = pcall(function()
			return real:GetProductInfoAsync(id, if kind == "pass" then Enum.InfoType.GamePass else Enum.InfoType.Product)
		end)
		local name, price = ok and info.Name or nil, ok and info.PriceInRobux or nil
		mark.key, mark.kind, mark.id, mark.price = Http:GenerateGUID(false), kind, id, price
		line:FireClient(player, "ask", mark.key, name, price)
	end)
end
local function answered(player, key, yes)
	local mark = open[player]
	if not mark or mark.key ~= key then return end
	open[player] = nil
	local bought = yes == true
	if bought and mark.kind == "product" then
		-- Like Roblox: the game is asked until it says that the player has it.
		local bill = { PlayerId = player.UserId, ProductId = mark.id, PurchaseId = Http:GenerateGUID(false), PlaceIdWherePurchased = game.PlaceId, CurrencySpent = mark.price or 0, CurrencyType = Enum.CurrencyType.Robux }
		task.spawn(function()
			for _ = 1, 5 do
				local ok, said = pcall(function() return receipt and receipt(bill) end)
				if not ok then warn(said) end
				if said == Enum.ProductPurchaseDecision.PurchaseGranted then return end
				task.wait(3)
			end
		end)
	end
	closed(player, mark.kind, mark.id, bought)
	line:FireClient(player, "closed", mark.kind, mark.id, bought)
end

local function prompt(kind)
	return function(_, player, id)
		if server then ask(player, kind, id) else line:FireServer("want", kind, id) end
	end
end
mine.PromptGamePassPurchase = prompt("pass")
mine.PromptProductPurchase = prompt("product")
function mine.UserOwnsGamePassAsync(_, user, id) return owned[user] ~= nil and owned[user][id] == true end
for _, n in { "PlayerOwnsAsset", "PlayerOwnsAssetAsync", "PlayerOwnsBundle", "PlayerOwnsBundleAsync" } do mine[n] = function() return false end end
function mine.GetUserSubscriptionStatusAsync() return { IsSubscribed = false, IsRenewing = false } end
-- Other things that cost something are closed at once, as if the player had said no.
for n, ended in { PromptPurchase = "PromptPurchaseFinished", PromptBundlePurchase = "PromptBundlePurchaseFinished", PromptSubscriptionPurchase = "PromptSubscriptionPurchaseFinished" } do
	mine[n] = function(_, player, id) task.defer(function() fire[ended]:Fire(player, id, false) end) end
end
mine.PromptPremiumPurchase = function() task.defer(function() fire.PromptPremiumPurchaseFinished:Fire() end) end
for _, n in { "PromptBulkPurchase", "PromptCancelSubscription", "PromptRobloxPurchase" } do mine[n] = function() end end

if server then
	line.OnServerEvent:Connect(function(player, what, a, b)
		if what == "want" and (a == "pass" or a == "product") and type(b) == "number" then ask(player, a, b) elseif what == "answer" then answered(player, a, b) end
	end)
	Players.PlayerRemoving:Connect(function(p) open[p] = nil end)
else
	local gui
	local function make(class, props, parent)
		local x = Instance.new(class)
		for k, v in props do x[k] = v end
		x.Parent = parent
		return x
	end
	local function card(title, body)
		if gui then gui:Destroy() end
		gui = make("ScreenGui", { Name = "Purchase", DisplayOrder = 1000000, ResetOnSpawn = false, IgnoreGuiInset = true }, Players.LocalPlayer:WaitForChild("PlayerGui"))
		make("TextButton", { Text = "", AutoButtonColor = false, Size = UDim2.fromScale(1, 1), BackgroundColor3 = Color3.new(), BackgroundTransparency = 0.5, BorderSizePixel = 0 }, gui)
		local f = make("Frame", { AnchorPoint = Vector2.new(0.5, 0.5), Position = UDim2.fromScale(0.5, 0.5), Size = UDim2.fromOffset(340, 180), BackgroundColor3 = Color3.fromRGB(39, 41, 48), BorderSizePixel = 0 }, gui)
		make("UICorner", { CornerRadius = UDim.new(0, 10) }, f)
		local text = { BackgroundTransparency = 1, TextColor3 = Color3.new(1, 1, 1), Font = Enum.Font.BuilderSans, TextXAlignment = Enum.TextXAlignment.Left }
		local head = make("TextLabel", text, f)
		head.Text, head.TextSize, head.Font, head.Position, head.Size = title, 22, Enum.Font.BuilderSansBold, UDim2.fromOffset(20, 14), UDim2.new(1, -40, 0, 28)
		local says = make("TextLabel", text, f)
		says.Text, says.TextSize, says.TextWrapped, says.TextYAlignment, says.Position, says.Size = body, 18, true, Enum.TextYAlignment.Top, UDim2.fromOffset(20, 48), UDim2.new(1, -40, 0, 70)
		return f
	end
	local function button(f, text, x, w, color, run)
		local b = make("TextButton", { Text = text, TextSize = 18, Font = Enum.Font.BuilderSansBold, TextColor3 = Color3.new(1, 1, 1), BackgroundColor3 = color, BorderSizePixel = 0, Position = UDim2.new(x, if x == 0 then 20 else 5, 1, -56), Size = UDim2.new(w, -25, 0, 40) }, f)
		make("UICorner", { CornerRadius = UDim.new(0, 8) }, b)
		b.Activated:Once(run)
	end
	local GREY, BLUE = Color3.fromRGB(74, 77, 88), Color3.fromRGB(51, 95, 255)
	local function say(text)
		local f = card("Purchase", text)
		local this = gui
		button(f, "OK", 0, 1, GREY, function() this:Destroy() end)
	end
	line.OnClientEvent:Connect(function(what, a, b, c)
		if what == "say" then
			say(a)
		elseif what == "closed" then
			closed(Players.LocalPlayer, a, b, c)
		elseif what == "ask" then
			local name = b or "this item"
			local f = card("Buy item", if c then `Do you want to buy {name} for {c} Robux?` else `Do you want to buy {name}?`)
			local this = gui
			button(f, "Cancel", 0, 0.5, GREY, function() this:Destroy() line:FireServer("answer", a, false) end)
			button(f, if c then `Buy for {c}` else "Buy", 0.5, 0.5, BLUE, function() line:FireServer("answer", a, true) say(`You bought {name}.`) end)
		end
	end)
end

return setmetatable({}, {
	__index = function(_, k)
		if mine[k] ~= nil then return mine[k] end
		local v = (real :: any)[k]
		return if type(v) == "function" then function(_, ...) return v(real, ...) end else v
	end,
	__newindex = function(_, k, v)
		if k == "ProcessReceipt" then receipt = v else (real :: any)[k] = v end
	end,
})
