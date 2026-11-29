local Player = require("player")
local hero

function _init()
  -- Defaults to full-window dynamic resolution.
  -- Uncomment below to lock to a fixed resolution:
  -- set_resolution(320, 180)
  -- set_scale_mode("fit")        -- "fit" | "fill" | "stretch" | "original"
  -- set_canvas_filter("nearest") -- "nearest" | "bilinear"

  load_spr("hero", "https://pixijs.com/assets/bunny.png", "nearest")
  hero = Player.new(width() / 2, height() / 2)
end

function _update(dt)
  -- Press 1-4 to test scaling modes live, or 0 to return to full dynamic screen
  if btn("Digit1") then set_resolution(320, 180); set_scale_mode("fit") end
  if btn("Digit2") then set_resolution(320, 180); set_scale_mode("fill") end
  if btn("Digit3") then set_resolution(320, 180); set_scale_mode("stretch") end
  if btn("Digit4") then set_resolution(320, 180); set_scale_mode("original") end
  if btn("Digit0") then set_resolution(nil, nil) end

  Player.update(hero, dt)
end

function _draw()
  cls(0x181825)

  -- Anti-Aliased (true) vs Non-AA Pixel Crisp (false) shapes side by side
  circfill(140, 120, 50, 0xf38ba8, true)    -- Smooth AA circle
  circfill(260, 120, 50, 0xf38ba8, false)   -- Crisp non-AA circle

  rect(90, 200, 100, 70, 0xa6e3a1, true, 2) -- Smooth AA outline
  rect(210, 200, 100, 70, 0xa6e3a1, false)  -- Crisp 1px non-AA outline

  -- Line from player to mouse cursor (hold mouse1 for crisp non-AA line)
  local useAA = not btn("mouse1")
  line(hero.x, hero.y, mouse_x(), mouse_y(), 0x89b4fa, useAA, 2)

  Player.draw(hero)
end