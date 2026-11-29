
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
    elseif btn("KeyA") then
        p.x = p.x - 3
    elseif btn("KeyS") then
        p.y = p.y + 3
    elseif btn("KeyD") then
        p.x = p.x + 3
    end
    spr("G" .. p.d,200,100,5,5)
end