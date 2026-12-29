local json = {}
function json.encode(v)
	local t = type(v)
	if t == "table" then
		local out = {}
		if #v > 0 then for _, x in v do table.insert(out, json.encode(x)) end return "[" .. table.concat(out, ",") .. "]" end
		local keys = {} for k in pairs(v) do table.insert(keys, k) end table.sort(keys)
		for _, k in keys do table.insert(out, json.encode(k) .. ":" .. json.encode(v[k])) end
		return "{" .. table.concat(out, ",") .. "}"
	elseif t == "string" then return '"' .. string.gsub(v, '[%c"\\]', function(c) return string.format("\\u%04x", string.byte(c)) end) .. '"' end
	return tostring(v)
end
function json.decode(s)
	local i, value = 1, nil
	local ESC = { n = "\n", t = "\t", r = "\r", b = "\b", f = "\f" }
	local function skip() i = string.find(s, "[^ \n\r\t]", i) or #s + 1 end
	local function str()
		local out = {} i += 1
		while true do
			local j = string.find(s, '["\\]', i) table.insert(out, string.sub(s, i, j - 1))
			if string.sub(s, j, j) == '"' then i = j + 1 return table.concat(out) end
			local e = string.sub(s, j + 1, j + 1)
			if e == "u" then table.insert(out, utf8.char(tonumber(string.sub(s, j + 2, j + 5), 16))) i = j + 6 else table.insert(out, ESC[e] or e) i = j + 2 end
		end
	end
	value = function()
		skip() local c = string.sub(s, i, i)
		if c == "{" or c == "[" then
			local out, close = {}, if c == "{" then "}" else "]" i += 1 skip()
			while string.sub(s, i, i) ~= close do
				if c == "{" then local k = str() skip() i += 1 out[k] = value() else table.insert(out, value()) end
				skip() if string.sub(s, i, i) == "," then i += 1 skip() end
			end
			i += 1 return out
		elseif c == '"' then return str() end
		local a, b = string.find(s, "^[%w%.%+%-]+", i) if not a then error("bad json") end i = b + 1
		local w = string.sub(s, a, b) if w == "true" then return true elseif w == "false" then return false elseif w == "null" then return nil end return tonumber(w)
	end
	return value()
end
