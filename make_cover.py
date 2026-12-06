import numpy as np, matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.colors import LinearSegmentedColormap
BLACK,NAVY,IVORY,SILVER,PLAT,GOLD,BLUE,VIOLET,MUTED="#030509","#080F1D","#F4F3EF","#D9E0E8","#AAB7C8","#C8A96B","#315D91","#6550A0","#929CAB"
W,H=8.27,11.69
fig=plt.figure(figsize=(W,H),dpi=200); ax=fig.add_axes([0,0,1,1]); ax.set_xlim(0,1); ax.set_ylim(0,1); ax.axis("off")
# gradient Infinite Black -> Midnight Navy
g=np.linspace(0,1,512)[:,None]; cm=LinearSegmentedColormap.from_list("g",[NAVY,BLACK]); ax.imshow(g,extent=[0,1,0,1],cmap=cm,aspect="auto",origin="upper")
# nebula glows
yy,xx=np.mgrid[0:1:400j,0:1:300j]
def glow(cx,cy,sx,sy,col,a):
    r=np.exp(-(((xx-cx)/sx)**2+((yy-cy)/sy)**2)); rgb=np.array(matplotlib.colors.to_rgb(col)); im=np.zeros((400,300,4)); im[...,:3]=rgb; im[...,3]=r*a; ax.imshow(im,extent=[0,1,0,1],aspect="auto",origin="lower",zorder=1)
glow(.75,.78,.28,.16,BLUE,.55); glow(.3,.70,.30,.12,VIOLET,.40); glow(.5,.18,.5,.10,BLUE,.25)
rng=np.random.default_rng(4); n=260
ax.scatter(rng.random(n),rng.random(n),s=rng.random(n)**3*7,c=SILVER,alpha=.7,lw=0,zorder=2)
# cloud bands
for i,(y,a) in enumerate([(.13,.07),(.10,.05),(.07,.04)]):
    x=np.linspace(0,1,300); yv=y+.03*np.sin(x*9+i)+.015*np.sin(x*23+i*2); ax.fill_between(x,0,yv,color=PLAT,alpha=a,lw=0,zorder=2)
# emblem: ring + lemniscate + rising star
cx,cy=.5,.70; r=0.78
t=np.linspace(0,2*np.pi,400); ax.plot(cx+r/W*np.cos(t),cy+r/H*np.sin(t),color=PLAT,lw=1.2,zorder=5)
a=r*.80; s_=np.linspace(0,2*np.pi,600); lx=a*np.cos(s_)/(1+np.sin(s_)**2); ly=a*np.sin(s_)*np.cos(s_)/(1+np.sin(s_)**2)
ax.plot(cx+lx/W,cy+ly/H,color=GOLD,lw=2.4,zorder=6)
ax.scatter([cx],[cy+r/H*1.42],s=30,c=GOLD,zorder=6,marker="*")
def T(x,y,s,size,color=IVORY,fam="Crimson Text",w="normal",ha="center",style="normal",**k): ax.text(x,y,s,fontsize=size,color=color,family=fam,fontweight=w,ha=ha,va="center",style=style,zorder=7,**k)
T(.5,.585,"C L O U D   D Y N A S T Y",25,SILVER,"Crimson Text","normal")
ax.plot([.34,.66],[.555,.555],color=GOLD,lw=.9,zorder=6)
T(.5,.527,"BEYOND BOUNDARIES  ·  BEYOND TIME",7.5,GOLD,"DejaVu Sans Mono")
T(.5,.40,"Enterprise Operational",34,IVORY,"Crimson Text"); T(.5,.352,"Digital Twin",34,IVORY,"Crimson Text",style="italic")
T(.5,.298,"Simulate operational change before it is implemented",12,PLAT,"Inter")
T(.5,.255,"ARCHITECTURE  ·  WORKING MVP  ·  SCENARIO ANALYSIS  ·  DEPLOYMENT PLAN",6.2,MUTED,"DejaVu Sans Mono")
ax.plot([.1,.9],[.092,.092],color="#252F3D",lw=.8,zorder=6)
T(.1,.068,"UM-PI,C&PES  ·  CLOUD DYNASTY",6.2,MUTED,"DejaVu Sans Mono",ha="left"); T(.9,.068,"VERSION 1.0  ·  DECEMBER 2026",6.2,MUTED,"DejaVu Sans Mono",ha="right")
T(.5,.040,"Built on Vision. United by Purpose. Defined by Infinity.",8,PLAT,"Crimson Text",style="italic")
fig.savefig("outputs/fig/cover.png",dpi=200); print("ok")
