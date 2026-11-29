
function _init()
    load_spr("GU","./GreenU.png","nearest")
    load_spr("GD","./GreenD.png","nearest")
    load_spr("GL","./GreenL.png","nearest")
    load_spr("GR","./GreenR.png","nearest")
end

function _update()
    cls()
    spr("GU",100,100,5,5)
    spr("GD",100,150,5,5)
    spr("GL",75,125,5,5)
    spr("GR",125,125,5,5)
end