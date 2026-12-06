local noise = require("perlin")

function _init()
    load_font("main","./Tiny5-Regular.ttf",false)

    cls(0x008800)

    scrprint("LOADING!!", 90, 90, 90, 0xffffff, "main")

    p = {
        x=100, 
        y=100, 
        vx=0,
        vy=0,
        d="M",
        cx=0,
        cy=0,
        cool=0,
        h=4,
        inv=0,
        sh=0
    }

    mustimer = -1

    lastlmb = false

    s = {}

    e = {}
    
    b = {}

    etx = {}

    g = {}

    blink = false

    blcount = 6

    config = {
        friction = 0.8,
        speed = 0.3,
        runspeed = 1
    }

    load_spr("GU","./GreenU.png","nearest")
    load_spr("GD","./GreenD.png","nearest")
    load_spr("GL","./GreenL.png","nearest")
    load_spr("GR","./GreenR.png","nearest")
    load_spr("BU","./BlueU.png","nearest")
    load_spr("BD","./BlueD.png","nearest")
    load_spr("BL","./BlueL.png","nearest")
    load_spr("BR","./BlueR.png","nearest")
    load_spr("RU","./RockU.png","nearest")
    load_spr("RD","./RockD.png","nearest")
    load_spr("RL","./RockL.png","nearest")
    load_spr("RR","./RockR.png","nearest")
    load_spr("RM","./RockM.png","nearest")
    load_spr("G","./pistol.png","nearest")
    load_spr("B","./bullet.png","nearest")
    load_spr("TG","./grass.png","nearest")
    load_spr("TS","./sand.png","nearest")
    load_spr("H0","./00_SlimeHeart.png","nearest")
    load_spr("H1","./01_SlimeHeart.png","nearest")
    load_spr("H2","./02_SlimeHeart.png","nearest")
    load_spr("H3","./03_SlimeHeart.png","nearest")
    load_spr("H4","./04_SlimeHeart.png","nearest")
    load_spr("H5","./05_SlimeHeart.png","nearest")
    load_spr("PH0","./00_playerhearts.png","nearest")
    load_spr("PH1","./01_playerhearts.png","nearest")
    load_spr("PH2","./02_playerhearts.png","nearest")
    load_snd("SH","./gunshot.wav")
    load_snd("son1","./SKOST.mp3")

    for i = 1, 50 do
        c=math.random(2)
        if c==2 then
            table.insert(s, {x=math.random()*6000-3000, y=math.random()*6000-3000, d="D", h=7, mh=7, c=c, sh=0})
        else
            table.insert(s, {x=math.random()*6000-3000, y=math.random()*6000-3000, d="D", h=3, mh=3, c=c, sh=0})
        end
    end
end

function lerp(a, b, t)
    return a + (b - a) * t
end

function _update(dt)
    dt = dt or 1
    if dt > 6 then dt = 6 end
    if blink then
        tempblink = "true"
    else
        tempblink = "false"
    end
    table.insert(etx,{t="position = "..math.floor(p.x)..", "..math.floor(p.y),x=16,y=80,c=0xffffff,ol=true,s=32})
    table.insert(etx,{t="slimes count = "..#s,x=16,y=120,c=0xffffff,ol=true,s=32})
    table.insert(etx,{t="blink = "..tempblink,x=16,y=180,c=0xffffff,ol=true,s=32})
    table.insert(etx,{t="blcount = "..blcount,x=16,y=220,c=0xffffff,ol=true,s=32})
    cls()
    if mustimer <= 0 and mustimer > -1 then
        snd("son1", 0.5)
        mustimer = 3141
    end
    if mustimer > 0 then
        mustimer = mustimer - dt
    end
    for i=0,math.floor(width()/80)+1 do
        for j=0,math.floor(height()/80)+1 do
            if not g[((i))+(math.floor(p.cx/80))] then
                g[((i))+(math.floor(p.cx/80))] = {}
            end
            if not g[((i))+(math.floor(p.cx/80))][((j))+(math.floor(p.cy/80))] then
                if noise((((i))+(math.floor(p.cx/80)))*0.03,(((j))+(math.floor(p.cy/80)))*0.03,0) > 0 then
                    g[((i))+(math.floor(p.cx/80))][((j))+(math.floor(p.cy/80))] = {d=math.random(4)*(math.pi/2),t="S"}
                else
                    g[((i))+(math.floor(p.cx/80))][((j))+(math.floor(p.cy/80))] = {d=math.random(4)*(math.pi/2),t="G"}
                end
            end
            spr("T" .. g[((i))+(math.floor(p.cx/80))][((j))+(math.floor(p.cy/80))].t,((i*80)-p.cx)+(math.floor(p.cx/80)*80),((j*80)-p.cy)+(math.floor(p.cy/80)*80),5,5,g[((i))+(math.floor(p.cx/80))][((j))+(math.floor(p.cy/80))].d)
        end
    end
    p.cx = lerp(p.cx, p.x - (width()/2), 1 - ((1 - 0.25) ^ dt))
    p.cy = lerp(p.cy, p.y - (height()/2), 1 - ((1 - 0.25) ^ dt))
    p.d="M"
    p.x = p.x + p.vx * dt
    p.y = p.y + p.vy * dt
    p.vy = p.vy * (config.friction ^ dt)
    p.vx = p.vx * (config.friction ^ dt)
    if btn("KeyW") then
        p.vy = p.vy - config.speed * dt
        p.d="U"
        if btn("shift") then p.vy = p.vy - config.runspeed * dt end
    end
    if btn("KeyA") then
        p.vx = p.vx - config.speed * dt
        p.d="L"
        if btn("shift") then p.vx = p.vx - config.runspeed * dt end
    end
    if btn("KeyS") then
        p.vy = p.vy + config.speed * dt
        p.d="D"
        if btn("shift") then p.vy = p.vy + config.runspeed * dt end
    end
    if btn("KeyD") then
        p.vx = p.vx + config.speed * dt
        p.d="R"
        if btn("shift") then p.vx = p.vx + config.runspeed * dt end
    end
    if btn("lmb") and mustimer<0 then
        mustimer = 5
    end
    if btn("lmb") then
        if (not lastlmb) and (not (p.cool > 0)) then
            table.insert(b, {
            x=(p.x)+(0-(math.cos(math.atan(((p.y-p.cy)+20)-mouse_y(), (p.x-p.cx)-mouse_x()))*60)),
            y=((p.y)+20)+(0-(math.sin(math.atan(((p.y-p.cy)+20)-mouse_y(), (p.x-p.cx)-mouse_x()))*60)),
            d=math.pi+math.atan((p.y-p.cy)-mouse_y(), (p.x-p.cx)-mouse_x()),
            t=300
            })
            p.vx=(p.vx)-(0-(math.cos(math.atan(((p.y-p.cy)+20)-mouse_y(), (p.x-p.cx)-mouse_x()))*16))
            p.vy=((p.vy))-(0-(math.sin(math.atan(((p.y-p.cy)+20)-mouse_y(), (p.x-p.cx)-mouse_x()))*16))
            snd("SH")
            p.cool = 20
        end
        lastlmb = true
    else
        lastlmb = false
    end
    p.cool = p.cool - dt
    if blcount == 0 then
        blcount = 6
        if blink then
            blink = false
        else
            blink = true
        end
    end
    blcount = blcount - 1
    if (not blink) or (p.inv <= 0) then
        table.insert(e, {x=p.x-p.cx,y=p.y-p.cy,s="R" .. p.d,d=0})
    end
    p.inv = p.inv - (1 * dt)
    for i = 1, #s do
        ssx=s[i].x-p.cx -- so fucking close to sex
        ssy=s[i].y-p.cy -- SUSSYYYY
        if not (ssx < -40 or ssx > width()+40 or ssy < -40 or ssy > height()+80) then
            if s[i].c == 2 then
                table.insert(e, {x=ssx,y=ssy,s="B" .. s[i].d,d=0})
            else
                table.insert(e, {x=ssx,y=ssy,s="G" .. s[i].d,d=0})
            end
        end
    end
    for i = #b, 1, -1 do
        table.insert(e, {x=b[i].x-p.cx,y=b[i].y-p.cy,s="B",d=b[i].d})
        b[i].x = b[i].x + ((math.cos(b[i].d)*16)) * dt
        b[i].y = b[i].y + ((math.sin(b[i].d)*16)) * dt
        b[i].t = b[i].t - dt
        for j = #s, 1, -1 do
            if ((b[i].x > s[j].x-40) and (b[i].x < s[j].x+40)) and ((b[i].y > s[j].y-40) and (b[i].y < s[j].y+40)) then
                b[i].t = 0
                s[j].h = s[j].h - 1
                s[j].sh = 16
                if s[j].h == 0 then
                    table.remove(s,j)
                end
            end
        end
        if b[i].t <= 0 then
            table.remove(b,i)
        end
    end
    for i = 1, #e do
        mx = 0
        mxv = math.huge
        for i = 1, #e do
            if e[i].y < mxv then
                mxv = e[i].y
                mx = i
            end
        end
        spr(e[mx].s,e[mx].x,e[mx].y,5,5,e[mx].d)
        table.remove(e,mx)
    end
    if math.random() < (1 - ((1 - (1/80)) ^ dt)) and #s < 100 then
        d=math.random()*(math.pi*2)
        c=math.random(2)
        if c==2 then
            table.insert(s, {x=p.x+math.sin(d)*3000, y=p.y+math.cos(d)*3000, d="D", h=7, mh=7, c=c})
        else
            table.insert(s, {x=p.x+math.sin(d)*3000, y=p.y+math.cos(d)*3000, d="D", h=3, mh=3, c=c})
        end
    end -- fine one comment for you pookie (im talking about absolutely aaden btw)
    for i = 1, #s do
        slimedir = math.atan(s[i].y-p.y, s[i].x-p.x)
        if s[i].c == 2 then
            s[i].x = s[i].x - math.cos(slimedir) * dt * 1.5
            s[i].y = s[i].y - math.sin(slimedir) * dt * 1.5
        else
            s[i].x = s[i].x - math.cos(slimedir) * dt
            s[i].y = s[i].y - math.sin(slimedir) * dt
        end
        if math.deg(slimedir) < 45 and math.deg(slimedir) > -45 then
            s[i].d = "L"
        elseif math.deg(slimedir) < 135 and math.deg(slimedir) > 45 then
            s[i].d = "U"
        elseif math.deg(slimedir) < 135 and math.deg(slimedir) > -135 then
            s[i].d = "D"
        else
            s[i].d = "R"
        end
        if (((s[i].x  < p.x+70) and (s[i].x  > p.x-70)) and ((s[i].y  < p.y+70) and (s[i].y  > p.y-70))) and p.inv <= 0 then
            p.vx=(p.vx)-(0-(math.cos(math.atan(((p.y)+20)-s[i].y, (p.x)-s[i].x))*16))
            p.vy=((p.vy))-(0-(math.sin(math.atan(((p.y)+20)-s[i].y, (p.x)-s[i].x))*16))
            p.h = p.h - 1
            p.inv = 60
            p.sh = 30
        end
        if not s[i].sh then
            s[i].sh = 0
        end
        spr("H"..math.floor(((0-(s[i].h/s[i].mh))+1)*5), (s[i].x - p.cx) + ((math.random()-0.5)*s[i].sh),(s[i].y - p.cy) - 60 + ((math.random()-0.5)*s[i].sh),5,5)
        if s[i].sh > 0 then
            s[i].sh = s[i].sh - 1
        end
    end
    if p.h <= 0 then
        rectfill(0,0,width(),height(),0xff0000)
    end
    spr("G",
    (p.x-p.cx)+(0-(math.cos(math.atan(((p.y-p.cy)+20)-mouse_y(), (p.x-p.cx)-mouse_x()))*60)), 
    ((p.y-p.cy)+20)+(0-(math.sin(math.atan(((p.y-p.cy)+20)-mouse_y(), (p.x-p.cx)-mouse_x()))*60)), 
    4, 
    4, 
    math.pi+math.atan((p.y-p.cy)-mouse_y(), (p.x-p.cx)-mouse_x()))
    for i = #etx, 1, -1 do
        if etx[i].ol then
            scrprint(etx[i].t,(etx[i].x)+(etx[i].s*0.125),etx[i].y,etx[i].s,0x000000,"main")
            scrprint(etx[i].t,etx[i].x,(etx[i].y)+(etx[i].s*0.125),etx[i].s,0x000000,"main")
            scrprint(etx[i].t,(etx[i].x)-(etx[i].s*0.125),etx[i].y,etx[i].s,0x000000,"main")
            scrprint(etx[i].t,etx[i].x,(etx[i].y)-(etx[i].s*0.125),etx[i].s,0x000000,"main")
        end
        scrprint(etx[i].t,etx[i].x,etx[i].y,etx[i].s,etx[i].c,"main")
        table.remove(etx,i)
    end
    spr("PH"..math.max(math.min(math.floor(((0-(p.h)*2)+1)*5),2),0),48 + ((math.random()-0.5)*p.sh),48 + ((math.random()-0.5)*p.sh),5,5)
    spr("PH"..math.max(math.min(math.floor(((0-(p.h-1)*2)+1)*5),2),0),148 + ((math.random()-0.5)*p.sh),48 + ((math.random()-0.5)*p.sh),5,5)
    spr("PH"..math.max(math.min(math.floor(((0-(p.h-2)*2)+1)*5),2),0),248 + ((math.random()-0.5)*p.sh),48 + ((math.random()-0.5)*p.sh),5,5)
    spr("PH"..math.max(math.min(math.floor(((0-(p.h-3)*2)+1)*5),2),0),348 + ((math.random()-0.5)*p.sh),48 + ((math.random()-0.5)*p.sh),5,5)
    if p.sh > 0 then
        p.sh = p.sh - 1
    end
end