-- Only in the Studio copies agents test in, so the owner does not hear them. Everything still plays, but nothing reaches the speakers.
if not game:GetService("RunService"):IsStudio() then return end
local SoundService = game:GetService("SoundService")
local silent = Instance.new("SoundGroup")
silent.Name = "BrickForemanMute"
silent.Volume = 0
silent.Parent = SoundService

-- now, and again whenever the game sets it to something else
local function keep(d: any, property: string, fix: () -> ())
	fix()
	d:GetPropertyChangedSignal(property):Connect(fix)
end
local function quiet(d: any)
	if d:IsA("Sound") then
		-- the sound keeps its own volume, so it can still be read; groups of the game are silent themselves
		keep(d, "SoundGroup", function() if d.SoundGroup == nil then d.SoundGroup = silent end end)
	elseif d:IsA("SoundGroup") or d:IsA("VideoFrame") then
		keep(d, "Volume", function() if d.Volume > 0 then d.Volume = 0 end end)
	elseif d:IsA("Wire") then
		keep(d, "TargetInstance", function()
			local to = d.TargetInstance
			if to and to:IsA("AudioDeviceOutput") then d.TargetInstance = nil end
		end)
	end
end
for _, name in { "SoundService", "Workspace", "Players", "ReplicatedStorage", "ReplicatedFirst", "Lighting" } do
	local service = game:GetService(name)
	service.DescendantAdded:Connect(quiet)
	for _, d in service:GetDescendants() do quiet(d) end
end
