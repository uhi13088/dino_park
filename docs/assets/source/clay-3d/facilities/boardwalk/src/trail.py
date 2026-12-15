"""Crescent Bay. Shape the two verges of the existing visitor lane in park coordinates."""
from survey import meta,models
from glb import save_glb
import numpy as np, math, random
from math import pi,sin,cos,sqrt,tau
from pathlib import Path
rng=random.Random(20261214);rand=rng.uniform
k=sqrt(.5)
turn=np.array([[k,k],[-k,k]])
def length(v):return np.linalg.norm(v,axis=-1)
def unit(v):return v/np.maximum(1e-8,length(v)[...,None])
def right(v):return np.stack([-v[...,1],v[...,0]],axis=-1)
def smooth(t):
 t=np.clip(t,0,1)
 return t*t*(3-2*t)
def cubic(a,b,c,d,t):
 a,b,c,d=map(np.asarray,[a,b,c,d]);t=np.asarray(t)[...,None]
 return (1-t)**3*a+3*t*(1-t)**2*b+3*t*t*(1-t)*c+t**3*d
def hermite(x,times,n=5):
 ts=np.concatenate([np.linspace(a,b,n,endpoint=False) for a,b in zip(times,times[1:])]+[times[-1:]])
 deriv=np.gradient(x,times,axis=0)
 j=np.clip(np.searchsorted(times,ts,side='right')-1,0,len(x)-2)
 h=times[j+1]-times[j]
 return cubic(x[j],x[j]+deriv[j]*h[:,None]/3,x[j+1]-deriv[j+1]*h[:,None]/3,x[j+1],(ts-times[j])/h)
def arc(v):return np.r_[0,np.cumsum(length(np.diff(v,axis=0)))]
def interp(s,v,q):return np.stack([np.interp(q,s,a) for a in v.T],axis=-1)
tracks=np.array(meta['tracks'])
pier=np.array(meta['layout']['pier']);along=unit(pier[0]-pier[1])
def road():
 # Follow the current gate opening all the way from the head of the pier.
 a=tracks[:48]
 spine=hermite(a,arc(a),4)
 t=arc(spine)
 spine+=((pier[0]+t[:,None]*along)-spine)*(1-smooth((t-.38)/.87))[:,None]
 normal=right(unit(np.gradient(spine,axis=0)))
 width=.782-.031*smooth((t-6)/2.2)*(1-smooth((t-10.67)/1.6))
 output=[]
 for side in (-1,1):
  e=(spine+side*width[:,None]*normal)@turn
  # Ease both verges flush to the arch piers. The opening is deliberately
  # off-centre on building 001. Only change the last metre on each approach.
  gateU=-7.0+1.39*.352 + side*.866
  blend=smooth((e[:,1]-8.33)/.78)*(1-smooth((e[:,1]-10.68)/1.15))
  e[:,0]+=(gateU-e[:,0])*blend
  # Join the square pier end before easing into the original slope.
  target=44
  pt=unit(e[target+1]-e[target])
  e[:target]=cubic(e[0],e[0]+(along@turn)*(.485 if side<0 else 1.417),e[target]-pt*(.742 if side<0 else .966),e[target],np.arange(target)/target)
  # Separate inner and outer radii avoid a fold on the tight inside of the bend.
  m=np.linspace(0,1,55)[1:]
  if side<0:
   bend=cubic(e[-1],[-7.796,3.298],[-7.225,2.453],[-5.24,2.453],m)
   end=cubic([-2.21,2.453],[-1.272,2.453],[-.518,2.787],[-.518,2.573],m)
  else:
   bend=cubic(e[-1],[-6.19,4.12],[-6.148,4.017],[-5.24,4.017],m)
   end=cubic([-2.21,4.017],[-.603,4.017],[.50,4.218],[.50,2.573],m)
  straight=np.linspace(bend[-1],[-2.21,bend[-1,1]],28)[1:]
  output.append(np.vstack([e,bend,straight,end])@turn.T)
 return output
L,H=road()
# A continuous ramp to the timber pier. The other end tucks just beneath the first tread.
def height(p):
 t=(np.asarray(p)-pier[0])@along
 z=np.asarray(p)[...,1]
 return .035-.249*smooth((z-11.55)/5.9)+.073*(1-smooth((t-.32)/.692))-.027*(1-smooth((t-.18)/.164))
def up(p):
 dx=np.array([.005,0]);dz=dx[::-1]
 return unit(np.stack([height(p-dx)-height(p+dx),np.ones(p.shape[:-1])*.01,height(p-dz)-height(p+dz)],axis=-1))
def lift(p,y):return np.stack([p[...,0],y,p[...,1]],axis=-1)
def grid(n,m,loop=False):
 a=np.arange((n-1)*m).reshape(n-1,m)
 b=np.roll(a,-1,axis=1)
 if not loop:a,b=a[:,:-1],b[:,:-1]
 return np.stack([np.stack([a,b,a+m],-1),np.stack([b,b+m,a+m],-1)],2).reshape(-1,3)
class Geometry:
 def __init__(self):self.items=[];self.labels=[]
 def add(self,v,n,c,f,label):
  v,n,c,f=(np.reshape(a,(-1,3)) for a in [v,n,c,f])
  c=np.broadcast_to(c,v.shape)
  p,q,r=v[f].transpose(1,0,2)
  flip=(np.cross(q-p,r-p)*n[f].mean(axis=1)).sum(1)<0
  f=f.copy();f[flip]=f[flip,::-1]
  self.items.append((v,n,c,f));self.labels.append(label)
 def collect(self):
  V,N,C,F=[],[],[],[];first=0
  for v,n,c,f in self.items:
   V.append(v);N.append(n);C.append(c);F.append(f+first);first+=len(v)
  v=np.vstack(V).astype('f');n=unit(np.vstack(N)).astype('f')
  c=np.clip(np.rint(np.vstack(C)),0,255).astype('uint8')
  f=np.vstack(F).astype(np.uint32)
  assert np.isfinite(v).all() and np.isfinite(n).all() and len(v)==len(n)==len(c)
  assert length(n).min()>.97
  return v,n,c,f
 def export(self,name,anchors):
  v,n,c,f=self.collect()
  save_glb(name,v,n,c,f,anchors)
  print(name,len(v),len(f),len(self.items),flush=True)
  return v,n,c,f
trail=Geometry()
def sand(geo,l,h,lev=height,normal=up):
 u=np.array([.0,.046,.084,.105,.139,.20,.32,.5,.68,.80,.861,.895,.916,.954,1.])
 d=np.minimum(u,1-u)
 p=l[:,None,:]+u[None,:,None]*(h-l)[:,None,:]
 y=lev(p)
 # A pinch of sand against the clay kerb. Keep the walking surface level.
 y=y-.007*(1-smooth(d/.106))
 v=lift(p,y)
 occ=.32*(1-smooth((d-.068)/.078))+.036*(1-smooth((d-.12)/.171))
 x,z=p.transpose(2,0,1)
 noise=.009*np.sin(9*x+z*6)+.013*np.sin(4*z+x)+.009*np.cos(13*z-4*x)
 tint=1+noise-occ[None,:]
 c=tint[:,:,None]*np.array([249,211,145])
 f=grid(len(l),len(u))
 tri=v.reshape(-1,3)[f];area=np.cross(tri[:,1]-tri[:,0],tri[:,2]-tri[:,0])[:,1]
 assert np.min(area)>0, (len(l),np.where(area<=0)[0][:12],np.min(area))
 geo.add(v,normal(p),c,f,'Sand')
 # Narrow side wall at the beach, where the grade of the shore falls away.
 for j in (0,-1):
  edge=v[:,j];norm=unit(p[:,j]-p[:,7])
  side=np.stack([edge,edge-[0,.17,0]],1)
  geo.add(side,np.repeat(lift(norm,np.zeros(len(edge))),2,axis=0),[189,131,62],grid(len(edge),2),'Soil')
# Split both individual edges by arc length. Filleted ends and bevels follow the curves.
def borders(geo,points,side,begin=0,finish=0,width=.154,lev=height,makeStamp=False):
 s=arc(points);ds=unit(np.gradient(points,s,axis=0))
 inward=-side*right(ds)
 def frame(q):return interp(s,points,q),unit(interp(s,inward,q))
 total=s[-1]-finish-begin
 count=round(total/.403)
 sizes=np.array([rand(.91,1.09) for i in range(count)])
 edges=np.r_[begin,begin+np.cumsum(sizes)*total/sizes.sum()]
 marks=[]
 if makeStamp:
  p,_=frame((edges[1:]+edges[:-1])*.5)
  marks=[int(np.argmin(abs((p@turn)[:,1]-11.314)))]
 for j,(lo,hi) in enumerate(zip(edges,edges[1:])):
  stamped=bool(marks) and isinstance(marks[0],int) and j==marks[0]
  stem=width*rand(.963,1.042)
  mid=stem*.42
  half=stem*.5
  shade=rng.choice([[235,168,82],[241,177,87],[242,181,95],[239,174,83],[246,184,102],[235,167,79]])
  rise=rand(.065,.077)
  # Face profile across the stone. The underside extends into the grass.
  a=lo+.0028;b=hi-.0028
  step=min(.036,(b-a)*.134)
  segments=max(2,math.ceil((b-a)/.195))
  sec=np.r_[a,a+step*.265,np.linspace(a+step,b-step,segments+1),b-step*.265,b]
  end=np.zeros(len(sec));end[:2]=[1,.275];end[-2:]=[.275,1]
  top=rise+rand(-.003,.003)*np.linspace(-1,1,len(sec))
  arcpt,n=frame(sec)
  widthDelta=(np.linspace(-1,1,len(sec))*rand(-.004,.004))
  crest=(half*.92+widthDelta)[:,None]-end[:,None]*.022
  px=np.array([-1.04,-1.046,-.984,-.856,-.591,0,.591,.856,.984,1.046,1.04])
  py=np.array([-.068,-.037,-.017,-.0065,-.0012,0,-.0012,-.0065,-.017,-.037,-.068])
  y=top[:,None]+py-end[:,None]*.023
  y[:,[0,-1]]=-.067
  p=arcpt[:,None,:]+n[:,None,:]*(mid+px[None,:]*crest)[:,:,None]
  v=lift(p,lev(p)+y)
  # Prevent smoothed normals from rounding off the top along the whole tile.
  hand=np.gradient(v,axis=0);across=np.gradient(v,axis=1)
  normals=unit(np.cross(hand,across))*(-side)
  if normals[len(sec)//2,5,1]<0:normals*=-1
  ao=np.array([.56,.879,.977,1,1.02,1.02,1.02,1,.977,.879,.56])[None,:]
  c=(ao*(1-.186*end[:,None]))[:,:,None]*np.array(shade)
  f=grid(len(sec),len(px))
  geo.add(v,normals,c,f,'Kerb')
  # Back faces of each rounded cut, under the lips.
  for z,sign in [(0,-1),(-1,1)]:
   e=v[z];normal=unit(lift(right(n[z]),np.array(0.))*side*sign)
   geo.add(e,np.tile(normal,(len(e),1)),np.array(shade)*.65,
           np.array([(0,m,m+1) for m in range(1,len(px)-1)]),'Kerb end')
  if stamped:
   marks[0]=(v[len(sec)//2,5].copy(),n[len(sec)//2].copy())
 return marks
if __name__=='__main__':
 print('edges',arc(L)[-1],arc(H)[-1],np.min(length(L-H)),np.max(length(L-H)))
