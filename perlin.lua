local floor = math.floor

-- Ken Perlin's standard 256-entry permutation table
-- Ken Perlin's full 256-entry permutation table
local base_perm = {
  151,160,137,91,90,15,131,13,201,95,96,53,194,233,7,225,140,36,103,30,69,142,8,99,37,240,21,10,23,
  190,6,148,247,120,234,75,0,26,197,62,94,252,219,203,117,35,11,32,57,177,33,88,237,149,56,87,174,20,
  125,136,171,168,68,175,74,165,71,134,139,48,27,166,77,146,158,231,83,111,229,122,60,211,133,230,220,
  105,92,41,55,46,245,40,244,102,145,51,222,104,184,83,196,138,211,200,72,34,43,119,173,205,155,143,
  108,86,232,151,11,246,120,141,113,178,10,23,206,123,196,25,165,241,138,211,141,232,123,19,25,174,
  218,52,84,222,200,101,120,189,249,23,208,162,188,202,128,113,242,22,59,183,47,226,31,208,39,147,
  216,136,213,147,237,17,182,167,165,238,248,73,219,79,109,29,95,116,34,28,77,45,156,248,226,245,121,
  66,214,193,204,222,92,147,124,95,216,47,106,158,181,244,60,251,226,22,127,23,198,249,201,5,27,44,
  17,252,1,81,222,117,138,149,67,85,125,79,202,189,69,242,23,212,82,19,123,239,7,128,168,156,48,21,
  107,185,135,112,78,61,152,172,54,126,132
}

-- Duplicate table to avoid wrap-around checks during lattice lookups
local perm = {}
for i = 0, 511 do
  perm[i] = base_perm[(i % 256) + 1]
end

local function fade(t)
  return t * t * t * (t * (t * 6 - 15) + 10)
end

local function lerp(t, a, b)
  return a + t * (b - a)
end

-- Dot product with one of 12 cube-edge gradient directions
local function grad(hash, x, y, z)
  local h = hash % 16
  local u = h < 8 and x or y
  local v = h < 4 and y or ((h == 12 or h == 14) and x or z)
  return ((h % 2) == 0 and u or -u) + (((h % 4) < 2) and v or -v)
end

--- Returns Perlin noise in [-1, 1] for 3D coordinates (x, y, z).
return function(x, y, z)
  x = x or 0
  y = y or 0
  z = z or 0

  local xi = floor(x) % 256
  local yi = floor(y) % 256
  local zi = floor(z) % 256

  local xf = x - floor(x)
  local yf = y - floor(y)
  local zf = z - floor(z)

  local u = fade(xf)
  local v = fade(yf)
  local w = fade(zf)

  local a  = perm[xi] + yi
  local aa = perm[a] + zi
  local ab = perm[a + 1] + zi
  local b  = perm[xi + 1] + yi
  local ba = perm[b] + zi
  local bb = perm[b + 1] + zi

  local x1 = lerp(u, grad(perm[aa],     xf,     yf,     zf),
                     grad(perm[ba],     xf - 1, yf,     zf))
  local x2 = lerp(u, grad(perm[ab],     xf,     yf - 1, zf),
                     grad(perm[bb],     xf - 1, yf - 1, zf))
  local y1 = lerp(v, x1, x2)

  local x3 = lerp(u, grad(perm[aa + 1], xf,     yf,     zf - 1),
                     grad(perm[ba + 1], xf - 1, yf,     zf - 1))
  local x4 = lerp(u, grad(perm[ab + 1], xf,     yf - 1, zf - 1),
                     grad(perm[bb + 1], xf - 1, yf - 1, zf - 1))
  local y2 = lerp(v, x3, x4)

  -- Standard 3D Perlin output stays within [-1, 1]
  return lerp(w, y1, y2)
end