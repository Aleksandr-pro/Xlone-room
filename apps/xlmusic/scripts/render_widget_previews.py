"""Render static, fictional-data launcher preview images (not emulator screenshots).
Actual live components are native RemoteViews XML + WidgetArt.kt with the same materials.
Pillow and NumPy are only needed to regenerate these preview bitmaps.
"""
from pathlib import Path
import math
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT=Path(__file__).resolve().parents[1]
DEST=ROOT/'android/app/src/main/res/drawable-nodpi'
S=2
GOLD=(233,189,132); CREAM=(249,229,195); INK=(248,244,239); SUB=(210,198,202)
FONT='/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
BOLD='/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
def f(sz,b=False):return ImageFont.truetype(BOLD if b else FONT,round(sz*S))
def xy(*v):return tuple(round(t*S) for t in v)
def label(d,x,y,s,n=12,color=INK,b=False,anchor='lt'):
    d.text(xy(x,y),s,font=f(n,b),fill=color,anchor=anchor)
def rounded(d,box,r,fill,outline=None,width=1):d.rounded_rectangle(xy(*box),radius=round(r*S),fill=fill,outline=outline,width=max(1,round(width*S)))
def base(w,h,accent=(142,93,65)):
    Y,X=np.mgrid[0:h*S,0:w*S];X=X/(w*S);Y=Y/(h*S)
    vals=np.zeros((h*S,w*S,3),np.float32)
    for ch,a,b,c in [(0,41,22,14),(1,35,23,16),(2,43,34,24)]:
        t=np.clip(.49*X+.51*Y,0,1);vals[:,:,ch]=np.interp(t,[0,.48,1],[a,b,c])
    dist=((X-.78)**2+(.75*(Y-.02))**2)**.5
    glow=np.maximum(0,1-dist/.83)**2*.52
    vals=vals*(1-glow[:,:,None])+np.array(accent)*glow[:,:,None]
    mask=Image.new('L',(w*S,h*S),0);dr=ImageDraw.Draw(mask);rounded(dr,(0,0,w-.5,h-.5),min(w,h)*.18,255)
    img=Image.fromarray(vals.clip(0,255).astype('uint8'),'RGB').convert('RGBA');img.putalpha(mask)
    dr=ImageDraw.Draw(img);rounded(dr,(.6,.6,w-.6,h-.6),min(w,h)*.18,None,(108,91,95,255),.8)
    return img
def art(size,seed='MA',record=False,accent=(142,93,65)):
    im=Image.new('RGBA',(size*S,size*S));d=ImageDraw.Draw(im,'RGBA')
    side=size*(.70 if record else .96);left=size*(.025 if record else .02);top=(size-side)/2
    if record:
        center=(size*.68,size*.5);r=size*.31
        # Angle-dependent specular reflection on pressed vinyl.
        Y,X=np.mgrid[0:size*S,0:size*S];dx=X/S-center[0];dy=Y/S-center[1];dist=(dx*dx+dy*dy)**.5
        a=(np.arctan2(dy,dx)+math.pi)/(2*math.pi);shine=(np.maximum(0,np.cos((a-.12)*math.pi*4))**9)*45
        groove=(np.sin(dist*3.85)+1)*3
        rgb=np.zeros((size*S,size*S,4),np.uint8)
        for ch,offset in [(0,12),(1,16),(2,23)]:rgb[:,:,ch]=(offset+shine+groove).clip(0,255).astype(np.uint8)
        rgb[:,:,3]=np.where(dist<=r,255,0)
        im.alpha_composite(Image.fromarray(rgb,'RGBA'));d=ImageDraw.Draw(im)
        d.ellipse(xy(center[0]-r*.34,center[1]-r*.34,center[0]+r*.34,center[1]+r*.34),fill=GOLD)
        d.ellipse(xy(center[0]-2,center[1]-2,center[0]+2,center[1]+2),fill=(30,24,29))
    # Local original sleeve, grooved with a matte gradient.
    n=round(side*S);Y,X=np.mgrid[0:n,0:n];t=(X+Y)/(2*n)
    arr=np.stack([59*(1-t)+21*t,55*(1-t)+24*t,64*(1-t)+32*t],axis=2).astype('uint8')
    cover=Image.fromarray(arr,'RGB').convert('RGBA');cd=ImageDraw.Draw(cover)
    for i in range(1,15):
        r=side*i/23;cd.ellipse(xy(side/2-r,side/2-r,side/2+r,side/2+r),outline=(69,66,78,255),width=1)
    label(cd,side/2,side/2,seed,side*.27,CREAM,True,'mm')
    mask=Image.new('L',(n,n));md=ImageDraw.Draw(mask);md.rounded_rectangle((0,0,n-1,n-1),radius=round(side*.095*S),fill=255)
    cover.putalpha(mask);im.alpha_composite(cover,xy(left,top))
    d=ImageDraw.Draw(im);rounded(d,(left,top,left+side,top+side),side*.095,None,(100,90,93,255),.5)
    return im
def control(d,cx,cy,size,kind):
    box=(cx-size/2,cy-size/2,cx+size/2,cy+size/2)
    rounded(d,box,size/2,GOLD if kind=='play' else (56,49,63),(233,189,132) if kind=='play' else (90,79,85))
    if kind=='play':d.polygon([xy(cx-4,cy-7),xy(cx+7,cy),xy(cx-4,cy+7)],fill=(31,24,25))
    elif kind=='next':
        d.polygon([xy(cx-5,cy-6),xy(cx+4,cy),xy(cx-5,cy+6)],fill=CREAM);d.rectangle(xy(cx+6,cy-6,cx+7.5,cy+6),fill=CREAM)
    else:
        d.polygon([xy(cx+5,cy-6),xy(cx-4,cy),xy(cx+5,cy+6)],fill=CREAM);d.rectangle(xy(cx-7.5,cy-6,cx-6,cy+6),fill=CREAM)
def progress(d,x,y,w):
    rounded(d,(x,y,x+w,y+3),1.5,(65,58,72));rounded(d,(x,y,x+w*.43,y+3),1.5,GOLD)
def trio(d,cx,cy):
    control(d,cx-44,cy,36,'prev');control(d,cx,cy,40,'play');control(d,cx+44,cy,36,'next')
def studio():
    w,h=294,138;im=base(w,h);im.alpha_composite(art(92,'MA',True),xy(7,23));d=ImageDraw.Draw(im)
    label(d,110,15,'НА ПАУЗЕ',9,GOLD,True);label(d,w-12,15,'04 / 12',8,SUB,False,'rt')
    label(d,110,29,'Afterglow',16,INK,True);label(d,110,49,'Midnight Archive',11,SUB);progress(d,110,69,w-121);trio(d,197,101)
    return im
def vinyl():
    w,h=216,306;im=base(w,h);d=ImageDraw.Draw(im)
    label(d,13,13,'НА ПАУЗЕ',10,GOLD,True);label(d,w-13,13,'04 / 12',9,SUB,False,'rt')
    im.alpha_composite(art(179,'MA',True),xy(18,24));d=ImageDraw.Draw(im)
    label(d,13,203,'Afterglow',18,INK,True);label(d,13,226,'Midnight Archive',11,SUB);progress(d,13,245,w-26)
    label(d,13,251,'1:16',9,SUB);label(d,w-13,251,'3:01',9,SUB,False,'rt');trio(d,w/2,281)
    return im
def pocket():
    w,h=140,138;im=base(w,h,(117,89,134));im.alpha_composite(art(78,'MA'),xy(10,8));d=ImageDraw.Draw(im)
    control(d,w-30,66,40,'play');label(d,10,94,'Afterglow',13,INK,True);label(d,10,110,'Midnight Archive',10,SUB);progress(d,10,127,w-20)
    return im
def pulse():
    w,h=294,58;im=base(w,h,(67,123,120));im.alpha_composite(art(39,'MA'),xy(9,6));d=ImageDraw.Draw(im)
    label(d,55,10,'Afterglow',13,INK,True);label(d,55,27,'Midnight Archive',10,SUB)
    control(d,w-66,25,38,'play');control(d,w-24,25,38,'next');progress(d,9,50,w-18)
    return im
def crate():
    w,h=294,207;im=base(w,h,(117,89,134));d=ImageDraw.Draw(im)
    label(d,12,20,'ПЛЕЙЛИСТЫ',12,CREAM,True);rounded(d,(w-82,11,w-11,43),16,(65,52,61),(104,82,78));label(d,w-47,26,'Микс',11,GOLD,True,'mm')
    for i,(name,count,letters) in enumerate([('Вечерний город','24 трека','ВГ'),('Midnight Drive','18 треков','MD'),('На повторе','36 треков','НП')]):
        y=49+i*50;rounded(d,(11,y,w-11,y+45),12,(45,40,53),(67,59,72));im.alpha_composite(art(32,letters),xy(19,y+6));d=ImageDraw.Draw(im)
        label(d,58,y+15,name,13,INK,True);label(d,w-19,y+16,count,10,SUB,False,'rt')
    return im
DEST.mkdir(exist_ok=True)
for key,fn in [('player',studio),('vinyl',vinyl),('mini',pocket),('strip',pulse),('playlists',crate)]:
    fn().save(DEST/f'widget_preview_{key}.png',optimize=True)
