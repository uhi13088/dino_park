"""Standalone modular paths. Match both openings to the installed 1.564-wide visitor path."""
from trail import *
half=.782
for name in ('Straight','Curve','T'):
 g=Geometry()
 if name=='Straight':
  l=np.linspace([-half,1.2],[-half,-1.2],23)
  h=l+[2*half,0]
  sand(g,l,h)
  borders(g,l,-1);borders(g,h,1)
  links=[[0,-1.2],[0,1.2]]
 elif name=='Curve':
  a=np.linspace(pi,1.5*pi,43)
  d=np.stack([np.cos(a),np.sin(a)],axis=1)
  l=np.array([1.6,1.6])+(1.6+half)*d;h=np.array([1.6,1.6])+(1.6-half)*d
  sand(g,l,h)
  borders(g,l,-1);borders(g,h,1)
  links=[[0,1.6],[1.6,0]]
 else:
  r=.518;t=half+r;end=2.07
  # Strip along each branch and a fillet on either side. Points are CCW in the X,Z plane.
  a=np.linspace(-pi/2,-pi,22)
  outer=np.linspace([-end,-half],[end,-half],45)
  arm=np.vstack([np.linspace([end,half],[t,half],9)[:-1],np.stack([t+r*np.cos(a),t+r*np.sin(a)],1),np.linspace([half,t],[half,end],9)[1:]])
  back=arm[::-1]*[-1,1]
  for edge in (outer,arm,back):borders(g,edge,-1)
  links=[[-end,0],[end,0],[0,end]]
  # Fill the apron without a curb across any of its three open ends.
  rim=np.vstack([outer,np.linspace(outer[-1],arm[0],17)[1:-1],arm,np.linspace(arm[-1],back[0],17)[1:-1],back,np.linspace(back[-1],outer[0],17)[1:-1]])
  count=len(rim);ns=19
  X=rim[None,:,:]*np.linspace(1/ns,1,ns)[:,None,None]
  p=np.vstack([[0,0],X.reshape(-1,2)])
  f=np.vstack([grid(ns,count,True)+1,np.array([[0,i+1,(i+1)%count+1] for i in range(count)])])
  occ=np.array([length(pt-np.vstack([outer,arm,back])).min() for pt in p])
  color=np.array([249,211,145])*(1-.307*(1-smooth((occ-.096)/.128)))[:,None]
  g.add(lift(p,height(p)),up(p),color,f,'Sand')
 g.export('Path-'+name,{'connectors':links,'width':2*half})
