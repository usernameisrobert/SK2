
function _init()
    p = {
        x=100, 
        y=100, 
        vx=0,
        vy=0,
        d="M"}
    
    config = {
        friction = 0.3
    }

    load_spr("GU","./GreenU.png","nearest")
    load_spr("GD","./GreenD.png","nearest")
    load_spr("GL","./GreenL.png","nearest")
    load_spr("GR","./GreenR.png","nearest")
    load_spr("RU","./RockU.png","nearest")
    load_spr("RD","./RockD.png","nearest")
    load_spr("RL","./RockL.png","nearest")
    load_spr("RR","./RockR.png","nearest")
    load_spr("RM","./RockM.png","nearest")
end

function _update()
    cls()
    p.d="M"
    p.x = p.x + p.vx
    p.y = p.y + p.vy
    p.vy = p.vy * config.friction
    p.vx = p.vx * config.friction
    if btn("KeyW") then
        p.vy = p.vy - 3
        p.d="U"
    end
    if btn("KeyA") then
        p.vx = p.vx - 3
        p.d="L"
    end
    if btn("KeyS") then
        p.vy = p.vy + 3
        p.d="D"
    end
    if btn("KeyD") then
        p.vx = p.vx + 3
        p.d="R"
    end
    spr("R" .. p.d,p.x,p.y,5,5)
end