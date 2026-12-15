"""Cut stones, rolled edges and low mats of moss. Heights follow actual stone surfaces."""
from nursery import *
def chunks(q,idx):
 diff=np.zeros(len(q),int)
 np.add.at(diff,idx.min(1),1);np.add.at(diff,idx.max(1),-1)
 ends=np.flatnonzero(diff.cumsum()==0)+1
 return list(zip(np.r_[0,ends[:-1]],ends))
def cap(p,f,pt,r,rotation,tint=0):
 # Intersect a lobed radial grid with individual facets. No floating discs.
 a,b,d=p[f].transpose(1,0,2)
 valid=abs(np.cross(b-a,d-a)[:,1])>.00001
 a,b,d=a[valid],b[valid],d[valid]
 if not len(a):return
 mat=np.linalg.inv(np.stack([(b-a)[:,::2],(d-a)[:,::2]],-1))
 def hit(v):
  uv=np.einsum('nij,knj->kni',mat,v[:,None]-a[:,::2])
  h=a[:,1]+uv[:,:,0]*(b[:,1]-a[:,1])+uv[:,:,1]*(d[:,1]-a[:,1])
  return np.max(np.where((uv.min(2)>=-.0001)&(uv.sum(2)<1.0001),h,-5.),axis=1)
 angle=np.arange(23)*tau/23
 size=(.976+.113*np.sin(angle*4.+rotation)+.081*np.cos(angle*7+rotation*2)+.058*np.cos(angle*9+3.))
 dr=np.stack([np.cos(angle+rotation),.81*np.sin(angle+rotation)],-1)
 dr=dr*size[:,None]
 s=np.array([.973,1.,.947,.793,.611,.422,.195,.013])
 rays=s[:,None,None]*dr
 for _ in range(4):
  xz=pt+r*rays
  raw=hit(xz.reshape(-1,2)).reshape(len(s),-1)
  if np.ptp(raw)<.648*r:break
  r*=.774
 if np.ptp(raw)>.703*r or r<.094:return
 ht=raw+np.array([-.111,.013,.038,.065,.084,.094,.097,.093])[:,None]*min(.483,r)
 patch=lift(xz,ht)
 colors=np.array([[55,73,18],[79,101,19],[99,130,26],[128,149,42],[133,159,38],[146,170,44],[149,167,39],[144,156,39]])
 c=colors[:,None,:]*(1+.081*np.cos(7*angle+rotation))[None,:,None]*([.836,1.,1.] if tint else [1.,1.,1.])
 root=lift(np.array(pt),ht[-1].mean())
 shellgrid(patch,c,'Moss',root-Y*r*.91)
 return root
def pebble(key,i):
 g=new(key)
 # Offset unequal shoulder planes so the silhouette has a geological grain.
 m=rand(0.,tau)
 t=np.arange(13)[None,:]*tau/13.
 z=np.array([-.35,-.083,.11,.459,.741,.909,.98,1.])[:,None]
 r=np.array([.692,.94,1.,.952,.798,.535,.296,.008])[:,None]
 angle=t+.113*np.sin(m+t*3.)+.19*z
 offset=1.+.07*np.cos(3.*t-m)+.094*np.sin(4.*angle+m*.71)+.065*np.cos(2*angle)
 x=r*offset*np.cos(angle)+(.173 if i%2 else -.177)*z
 depth=r*offset*np.sin(angle)-.091*z
 y=z+r*(.089*np.sin(3*angle+m)+.084*np.cos(2*angle+m*2)+.076*np.sin(t))
 p=np.stack([x,y,depth],2)
 f=grid(*p.shape[:2],True)
 cr=np.cross(np.gradient(p,axis=0),np.roll(p,-1,axis=1)-np.roll(p,1,axis=1))
 basis=unit(cr).reshape(-1,3)[f]
 tri=p.reshape(-1,3)[f]
 flat=unit(np.cross(tri[:,1]-tri[:,0],tri[:,2]-tri[:,0]))
 flat*=np.sign((flat*basis.mean(1)).sum(1))[:,None]
 normals=unit(.57*basis+.43*flat[:,None])
 scale=(.926+.078*np.sin(np.arange(len(f))*6.64)+.053*flat[:,1])
 swatch=pigment(['bc9e78','a4937c','aea18d','b79b79'][i])
 colors=swatch*scale[:,None,None]*(.614+.48*smooth((tri[:,:,1:2]+.089)/1.139))
 g.add(tri,normals,colors,np.arange(tri.size//3).reshape(-1,3),'Granite')
 if i in [0,3]:
  pt=cap(p.reshape(-1,3),f,np.array([.092 if i%2 else -.13,-.09]),.644 if i==0 else .496,m,i==3)
  if i==0 and pt is not None:tuft(pt+E*.096-Y*.028,.211,6,1)
 return g
def weather(dots):
 # Keep the arch span and every original outcrop footprint, wear the sharp upright planes.
 mantle=new('Stonecrop')
 for label in ['Cliff stones','Sunstone','Sea arch']:
  q,n,c,f=models[label];p=q*.001
  for j,(lo,hi) in enumerate(chunks(q,f)):
   if hi-lo<50:continue
   v=p[lo:hi]
   lower=v.min(0);upper=v.max(0);rad=(upper-lower)*.5;center=(lower+upper)*.5
   norm=(v-center)/rad
   # Rounded corners, gently tilted cap, intact contact zone against the water.
   w=smooth((v[:,1:2]+.56)/.475)
   nature=rand(.061,.149) if center[2]>18 else rand(.127,.24)
   phi=rand(-1.,1.)
   u=norm*(1.-nature)+unit(norm)*nature*1.175
   u[:,1]+=.094*np.sin(u[:,0]*2.1+phi)+.057*np.cos(u[:,2]*3.+j)
   u[:,0]+=.077*np.sin(u[:,1]*3.+phi)
   u[:,2]+=.092*np.cos(u[:,1]*2.61+phi)
   v[:]=mix(v,center+u*rad,w)
   q[lo:hi]=np.rint(v*1000)
   old=n[lo:hi]/127
   n[lo:hi]=np.rint(127*unit(old*.866+unit(norm)*.134))
   buff=rand(.378,.77)
   shade=(.66+.348*smooth((u[:,1:2]+.89)/1.89)+.128*old[:,1:2])
   tint=pigment(rng.choice(['be9e71','b99e7b','c3ab89','b7a48b','c2af91']))
   tone=mix(c[lo:hi]*1.,tint*shade,buff)
   c[lo:hi]=np.rint(tone.clip(0,255))
   x,_,z=center;r=min(rad[0],rad[2])
   if label=='Cliff stones' and j%9==0 and j<162:dots.append((x,z,rad[0],rad[2]))
   if r<.349 or upper[1]<-.14 or rand(0.,1.)>(.71 if r>.57 else .37):continue
   peak=v[v[:,1].argmax()]
   root=mix(center,peak,.254)
   faces=f[(f[:,0]>=lo)&(f[:,0]<hi)]-lo
   top=cap(v,faces,root[::2],r*rand(.52,.928),j*2.41,j%3==0)
   if top is not None and rand(0,1)<.52:
    tuft(top-Y*.027,min(.277,.306*r),8,1)
    if r>.724 and j%2==0:bloom(top+.059*E,.106,'ff981c')
