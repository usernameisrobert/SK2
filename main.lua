
function _init()
    p = {
        x=100, 
        y=100, 
        vx=0,
        vy=0,
        d="M"}
    
    config = {
        friction = 0.8,
        speed = 0.2,
        runspeed = 0.5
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
        p.vy = p.vy - config.speed
        p.d="U"
        if btn("shift") then p.vy = p.vy - config.runspeed end
    end
    if btn("KeyA") then
        p.vx = p.vx - config.speed
        p.d="L"
        if btn("shift") then p.vx = p.vx - config.runspeed end
    end
    if btn("KeyS") then
        p.vy = p.vy + config.speed
        p.d="D"
        if btn("shift") then p.vy = p.vy + config.runspeed end
    end
    if btn("KeyD") then
        p.vx = p.vx + config.speed
        p.d="R"
        if btn("shift") then p.vx = p.vx + config.runspeed end
    end
    spr("R" .. p.d,p.x,p.y,5,5)
end