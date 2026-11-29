local Player = {}

function Player.new(x, y)
  return {
    x = x,
    y = y,
    speed = 5,
    angle = 0
  }
end

function Player.update(p, dt)
  if btn("KeyA") or btn("ArrowLeft") then p.x = p.x - p.speed * dt end
  if btn("KeyD") or btn("ArrowRight") then p.x = p.x + p.speed * dt end
  if btn("KeyW") or btn("ArrowUp") then p.y = p.y - p.speed * dt end
  if btn("KeyS") or btn("ArrowDown") then p.y = p.y + p.speed * dt end

  -- Rotate toward mouse cursor
  p.angle = math.atan(mouse_y() - p.y, mouse_x() - p.x)
end

function Player.draw(p)
  -- Draw sprite with crisp nearest-neighbor filtering even on an HD canvas
  spr("hero", p.x, p.y, 3, 3, p.angle, "nearest")
end

return Player