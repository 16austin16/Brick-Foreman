-- Turns the view of the player like a person with a mouse or a finger, and zooms as far as the game lets them.
local Ask = game:GetService("HttpService"):JSONDecode(__ASK__)
local me, cam = game:GetService("Players").LocalPlayer, workspace.CurrentCamera
if not me or cam.CameraType ~= Enum.CameraType.Custom then return "NO held" end
if Ask.zoom then
	local low, high = me.CameraMinZoomDistance, me.CameraMaxZoomDistance
	local want = math.clamp(if Ask.zoom == "first_person" then 0.5 elseif Ask.zoom == "close" then 7 else 18, low, high)
	-- The camera stays where these two let it be, also once they are back as the game had them.
	if want > high - 0.01 then me.CameraMinZoomDistance = want task.wait(0.3) me.CameraMinZoomDistance = low else
		me.CameraMaxZoomDistance = math.max(want, low) me.CameraMinZoomDistance = math.min(want, high)
		task.wait(0.3)
		me.CameraMinZoomDistance = low me.CameraMaxZoomDistance = high
	end
end
local right, up, took = math.rad(Ask.right or 0), math.rad(Ask.up or 0), 0.35
if right ~= 0 or up ~= 0 then
	local done, name, over = 0, "BrickForemanView", false
	game:GetService("RunService"):BindToRenderStep(name, Enum.RenderPriority.Camera.Value + 1, function(dt)
		if over then return end
		local part = math.min(dt / took, 1 - done)
		done += part
		over = done >= 0.9999
		local f = CFrame.new(cam.Focus.Position)
		local cf = f * CFrame.Angles(0, -right * part, 0) * f:Inverse() * cam.CFrame
		local _, pitch = nil, math.asin(math.clamp(cf.LookVector.Y, -1, 1))
		local tilt = math.clamp(pitch + up * part, math.rad(-75), math.rad(75)) - pitch
		cam.CFrame = f * CFrame.fromAxisAngle(cf.RightVector, tilt) * f:Inverse() * cf
	end)
	local began = os.clock()
	repeat task.wait() until over or os.clock() - began > 2
	task.wait(0.1)
	game:GetService("RunService"):UnbindFromRenderStep(name)
end
return "OK"
