"""Shared low-poly clay shapes. All coordinates are metres, Y up."""
from terrain import *
from collections import defaultdict
items=defaultdict(Geometry); geo=items['Garden'];ao=[];breakers=[]
Y=np.array([0.,1.,0.]);E=np.array([R[0],0.,R[1]]);S=np.array([D[0],0.,D[1]])
def pigment(s):
 if not isinstance(s,str):return np.asarray(s)
 return np.array(list(bytes.fromhex(s)),float)
def cast(pt,size,alpha=.59,elong=.85):ao.append((pt[0],pt[2],size,size*elong,alpha))
def axis(a):return E*cos(a)+S*sin(a)
def shellgrid(p,c,tag,inside,closed=True,normal=None):
 if normal is None:
  u=np.gradient(p,axis=0)
  v=(np.roll(p,-1,axis=1)-np.roll(p,1,axis=1)) if closed else np.gradient(p,axis=1)
  normal=unit(np.cross(u,v))
  if (normal*(p-inside)).sum()<0:normal=-normal
 geo.add(p,normal,c,grid(*p.shape[:2],closed),tag)
def pod(pt,scale,paint,tag='Pod',sides=8,bands=5,axes=None):
 th=np.arange(sides)[None,:]*tau/sides
 ph=np.linspace(-1.533,1.533,bands)[:,None]
 l=np.stack([np.cos(ph)*np.cos(th),np.sin(ph)+th*0,np.cos(ph)*np.sin(th)],-1)
 a=np.array(axes) if axes is not None else np.eye(3)
 p=pt+l*scale@a
 n=unit((l/scale)@a)
 c=pigment(paint)*(.902+.133*n[:,:,1:2])
 shellgrid(p,c,tag,pt,normal=n)
def cane(pts,r,color,tag='Stem',sides=7,guide=E,shade=1.):
 t=unit(np.gradient(pts,axis=0))
 a=unit(np.cross(t,guide));b=np.cross(t,a)
 theta=np.arange(sides)[None,:,None]*tau/sides
 norm=a[:,None]*np.cos(theta)+b[:,None]*np.sin(theta)
 p=pts[:,None]+np.asarray(r).reshape(-1,1,1)*norm
 pigment0=pigment(color).reshape(-1,1,3)
 color=pigment0*np.broadcast_to(np.array(shade).reshape(-1,1,1),(len(t),sides,1))
 shellgrid(p,color,tag,0,normal=norm)
def stone(pt,size,moss=True,sea=False,mini=False,angle=None):
 w,h,d=size
 a=heading=rand(-1.,1.) if angle is None else angle
 axes=np.array([axis(a),Y,axis(a+pi/2)])
 n=8 if mini else 12
 theta=np.arange(n)*tau/n+rand(0,.35)
 # Cut unequal tilted facets, rounding the bevels towards the cap.
 z=np.array([-.26,.12,.52,.81,.96,.998])[:,None]
 r=np.array([.86,1.,.904,.665,.329,.006])[:,None]
 i=rand(.0,tau);j=rand(.0,tau)
 t=theta[None,:]+.128*z*np.sin(i+theta[None,:]*3)
 rad=r*(1.+.061*np.sin(3*t+i)+.056*np.sin(4*t+j)+.053*np.sin(2*t-i))
 rise=z+.133*rad*(np.sin(t+j)+.45*np.cos(3*t+i))
 local=np.stack([rad*np.cos(t)+.134*z,rise,rad*np.sin(t)-.163*z],-1)
 p=pt+local*size@axes
 base=np.array([.47,.665,.921,1.04,1.081,1.056])
 c=(base[:,None]+.06*np.cos(t*4.1+z*i))[...,None]*pigment(rng.choice(['c69e70','be9b73','bf9f78','b7956a']))
 # Retain small weathered mineral facets, each interpolated back into smooth shoulders.
 t0=grid(*p.shape[:2],True)
 P=p.reshape(-1,3)[t0]; C=c.reshape(-1,3)[t0]
 N=unit(np.cross(P[:,1]-P[:,0],P[:,2]-P[:,0]))
 N*=np.sign(((P.mean(1)-pt-Y*.28*h)*N).sum(-1))[:,None]
 avg=unit(np.cross(np.gradient(p,axis=0),np.roll(p,-1,axis=1)-np.roll(p,1,axis=1)))
 norm=unit(.54*avg.reshape(-1,3)[t0]+.46*N[:,None])
 factor=(.977+.077*np.sin(np.arange(len(t0))*5.61))[:,None,None]
 geo.add(P,norm,C*factor,np.arange(P.size//3).reshape(-1,3),'Shore stone')
 # Separate lobed moss cap follows the rock profiles rather than forming a flat spot.
 if moss:
  a=np.arange(16)*tau/16
  k=.461+.095*np.cos(4*a-i)+.053*np.cos(7*a+j)+.078*np.cos(a*3+j)
  q=k[None,:]*np.array([.966,1.,.92,.647,.297,.008])[:,None]
  v=np.interp(q,[0.,.26,.5,.68],[1.,.985,.91,.805])
  v+=.133*q*(np.sin(a+j)+.45*np.cos(3*a+i))
  v+=np.array([-.101,.022,.05,.057,.051,.048])[:,None]
  m=np.stack([q*np.cos(a)+.128*v,v,q*np.sin(a)-.167*v],-1)
  mc=np.array([[71,75,13],[105,117,15],[137,149,25],[163,174,25],[165,179,29],[155,169,22]])[:,None,:]*(1.+.048*np.sin(a*7+j)[None,:,None])
  shellgrid(pt+m*size@axes,mc,'Cushion moss',pt+.66*h*Y)
 if sea:breakers.append((pt[0],pt[2],w,d,heading))
 else:cast(pt,w*1.24,.883,d/w)
def frond(origin,az,reach,high,fall,width,tint=0,small=False,palm=False):
 # Curled lamina, a folded midrib and tapered rolled edges. A continuous closed cross-section.
 b=axis(az)
 v=axis(az+pi/2)
 u=np.array([0,.28,.56,.83,.998]) if small else np.array([0,.103,.24,.38,.51,.61,.7,.784,.85,.922,.969,.997])
 c=cubic(origin,origin+high*Y*.838+reach*b*.058,origin+(high+fall*.79)*Y+reach*b*.704,origin+reach*b+(high-fall)*Y,u)
 tangent=unit(np.gradient(c,axis=0))
 curl=rand(-.36,.36)*np.sin(u*pi*.81)
 front=unit(np.cross(v,tangent))
 mid=v*np.cos(curl[:,None])+front*np.sin(curl[:,None])
 tip=unit(np.cross(mid,tangent))
 # front is -b near the root and Y at the drooping tip
 sz=width*(np.sin(pi*(u*.838+.145))**.73)*np.clip((1-u)*10,.025,1)
 if small:sz=width*np.array([.41,.898,1.,.776,.063])
 if palm:sz*=1.+np.array([-.37,-.14,.0,.01,-.12,.025,-.19,.035,-.13,.12,.03,0])
 if small:cross=np.array([[-1,-.02],[-.56,.24],[0,.4],[.56,.24],[1,-.02],[0,-.14]])
 else:cross=np.array([[-1,-.02],[-.84,.136],[-.43,.258],[-.085,.32],[0,.395],[.085,.32],[.43,.258],[.84,.136],[1,-.02],[.68,-.081],[0,.039],[-.68,-.081]])
 p=c[:,None,:]+sz[:,None,None]*(cross[None,:,0,None]*mid[:,None]+cross[None,:,1,None]*tip[:,None])
 palette=[('1b4217','398131','a6c941'),('2c4610','77a21b','cfda3d'),('123c15','267637','98c936'),('49531d','8aa72c','bdd65b'),('1b4d1c','558f19','adc729')]
 low,body,edge=map(pigment,palette[tint])
 paint=mix(low,body,smooth(u*1.78)[:,None])
 paint=mix(paint,edge,(.78*smooth((u-.55)*2.22))[:,None])
 light=[.86,1.,1.08,1.04,.89,.766] if small else [.956,1.025,1.07,.947,1.29,.953,1.022,.973,.856,.76,.89,.833]
 col=paint[:,None]*np.array(light)[None,:,None]
 shellgrid(p,col,'Palm frond' if palm else 'Spear leaf',c[:,None,:]+tip[:,None]*sz[:,None,None]*.14)
 if not small and not palm:
  # fine raised diagonal veins, visible on a close zoom
  for m in [3,5,7]:
   for side in [-1,1]:
    line=np.array([p[m,4],.46*p[m,4+side]+.54*p[m+1,4+side],p[m+1,4+side*2],.6*p[m+1,4+side*3]+.4*p[m+2,4+side*3]])
    cane(line+tip[m]*.007,[.009,.009,.008,.002],col[m,2]*1.26,'Leaf veins',4,guide=tip[m])
def tuft(point,s=.235,n=7,tint=3):
 cast(point,s*.99,.78)
 offset=rand(0,tau)
 for j in range(n):
  az=offset+2.39996*j
  h=rand(.71,.97) if j<5 else rand(.92,1.24)
  frond(point-.024*Y,az,s*rand(.69,1.21)*(1. if j<5 else .5),s*h,s*h*rand(.31,.73),s*rand(.231,.319),tint if j%3 else 1,True)
def curl(pt,s,sign=1):
 # A single coiled fiddlehead, wider where the stem meets the rolled leaf.
 a=np.linspace(0,2.52*pi,43);r=.249-.0279*a
 path=pt+s*((.235-r*np.cos(a))[:,None]*sign*E+(.775+r*np.sin(a))[:,None]*Y)
 start=cubic(pt-Y*.042,pt+Y*.23,pt+Y*.544-sign*E*.158,path[0],np.linspace(0,1,8,endpoint=False))
 axis0=np.vstack([start,path]);u=np.linspace(0,1,len(axis0))
 radius=s*(.073+.005*np.cos(4*pi*u))*(1.-.77*smooth((u-.50)/.54))*(1+.061*np.sin(u*91))
 c=mix(pigment('56650f'),pigment('c7cf2d'),smooth(u*2.7)[:,None])*(.953+.12*np.sin(u[:,None]*93))
 cane(axis0,radius,c,'Fiddlehead',8,S)
def bloom(pt,s,tone):
 up=unit(.74*Y-.69*S);normal=np.cross(E,up)
 head=pt+Y*s*2.96+E*rand(-.077,.077)
 cane(np.stack([pt-.018*Y,(pt+head)*.5-.038*S,head]),.023,'799823','Stem',5)
 for i in range(6):
  d=E*np.cos(i*tau/6+.34)+up*np.sin(i*tau/6+.34)
  pod(head+s*.68*d,[.342*s,.537*s,.258*s],tone,'Buttercup',7,4,[np.cross(normal,d),d,normal])
 pod(head+.22*s*normal,[s*.45,s*.42,s*.317],'ffc635','Pollen',9,5,[E,up,normal])
