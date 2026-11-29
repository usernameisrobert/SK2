
function _init()
    load_spr("GU","./GreenU.png","nearest")
    load_spr("GD","./GreenD.png","nearest")
    load_spr("GL","./GreenL.png","nearest")
    load_spr("GR","./GreenR.png","nearest")
end

function _update()
    cls()
    spr("GU",200,100,5,5)
    spr("GD",200,300,5,5)
    spr("GL",300,200,5,5)
    spr("GR",100,200,5,5)
end