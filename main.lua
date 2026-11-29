t = 0
x = 0
y = 0

function _update()
    t = t + 1
    y=math.cos(t/20)*10
    x=math.sin(t/20)*10
end

function _draw()
    cls(0xff0000)
    rectfill(10,10, t, 10)
    circfill(100+x,100+y,100,0xFFFFFF)
    line(80+x,170+y,90+x,180+y,0x000000)
    line(90+x,180+y,100+x,170+y,0x000000)
    line(100+x,170+y,110+x,180+y,0x000000)
    line(110+x,180+y,120+x,170+y,0x000000)
    circfill(80+x,140+y,5,0x000000)
    circfill(120+x,140+y,5,0x000000)
end