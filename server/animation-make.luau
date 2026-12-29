-- Makes a real animation out of the poses that a file of the game describes.
local RIG: { [string]: string } = __RIG__
return function(a: any): any
	local seq = Instance.new("KeyframeSequence")
	seq.Name = a.name
	seq.Loop = a.loop
	seq.Priority = (Enum.AnimationPriority :: any)[a.priority]
	for _, f in a.frames do
		local key = Instance.new("Keyframe")
		key.Time = f[1]
		local poses: { [string]: any } = {}
		local function pose(part: string): any
			if poses[part] then return poses[part] end
			local p = Instance.new("Pose")
			p.Name = part
			local v = f[2][part]
			if v then p.CFrame = CFrame.new(table.unpack(v)) else p.Weight = 0 end
			poses[part] = p
			p.Parent = if RIG[part] then pose(RIG[part]) else key
			return p
		end
		for part in f[2] do pose(part) end
		key.Parent = seq
	end
	return seq
end
