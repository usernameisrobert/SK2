
function _init()
    p = {x=100, y=100, d="U"}

    load_spr("GU","./GreenU.png","nearest")
    load_spr("GD","./GreenD.png","nearest")
    load_spr("GL","./GreenL.png","nearest")
    load_spr("GR","./GreenR.png","nearest")
end

function _update()
    cls()
    if btn("KeyW") then
        p.y = p.y - 3
    end
    if btn("KeyA") then
        p.x = p.x - 3
    end
    if btn("KeyS") then
        p.y = p.y + 3
    end
    if btn("KeyD") then
        p.x = p.x + 3
    end
    spr("G" .. p.d,p.x,p.y,5,5)
end