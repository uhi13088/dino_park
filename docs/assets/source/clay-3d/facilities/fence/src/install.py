from pathlib import Path
import os,json,numpy as np
from math import sqrt,atan2,sin,cos,pi
from collections import Counter
old=Path(os.environ['O'])/'src'
meta=json.loads((old/'bay.json').read_text())
buf=(old/'world.bin').read_bytes()
pieces={};count=Counter();rng=np.random.default_rng(3521)
def smooth(t):
 t=np.clip(t,0,1);return t*t*(3-2*t)
def rot(t):
 return np.array([[cos(t),0,sin(t)],[0,1,0],[-sin(t),0,cos(t)]])
R=rot(pi/4)
for name in ['pier','span','corner','return','sprig','daisies']:
 m=np.load(name+'.npz');v,n,c,f=[m[k] for k in 'vncf']
 ao=np.load(name+'.npy');n/=np.maximum(.00001,np.linalg.norm(n,axis=1,keepdims=True))
 tint=c.astype(float)*(ao[:,None]+(1-ao[:,None])*[.245,.184,.143])
 if name in ['span','return']:
  # very slight darkening where the rails enter the masonry
  x=np.minimum(v[:,0],(2 if name=='span' else .89)-v[:,0])
  tint*=(.855+.145*smooth((x-.111)/.137))[:,None]
 if name in ['pier','corner','span','return']:
  tint*=(.793+.207*smooth((v[:,1]+.032)/.141))[:,None]
 pieces[name]=(v,n,tint,f)
V=[];N=[];C=[];F=[];idx=0;centres=set()
def add(name,x,z,angle=0,scale=1,h=0):
 global idx
 v,n,c,f=pieces[name];r=R@rot(angle)
 V.append((v*scale)@r.T+R@[x,h,z]);nw=n@r.T
 N.append(nw);F.append(f+idx);idx+=len(v)
 # Bounce from the sandy paths lights the outward-facing panels.
 glow=.04+.14*np.clip(.65*nw[:,0]+.7*nw[:,2],0,1)
 color=c*(1+glow[:,None]*[.59,.78,.93])
 C.append(np.clip(np.rint(color*rng.uniform(.965,1.016)),0,255).astype(np.uint8))
 count[name]+=1
def post(x,z):
 if (x,z) in centres:return
 centres.add((x,z))
 if abs(x)==10 and abs(z)==10:add('corner',x,z,atan2(x,z))
 else:add('pier',x,z)
def span(x,z,dx,dz):
 post(x,z);post(x+dx,z+dz)
 a=atan2(-dz,dx)
 add('span',x,z,a)
for u in range(-10,10,2):
 span(-10,u,0,2);span(10,u,0,2);span(u,-10,2,0)
 if u>=-4:span(u,10,2,0)
add('return',-10,10)
add('return',-4,10,pi)
# Keep the verge sparse. Treat a planting as a single small clump, never a line of repeated dots.
for side in range(4):
 for j,d in enumerate([-.0,3.82,7.73,12.19,15.96,18.50]):
  if side==0 and d<5:continue
  if side>0 and j==5:continue
  u=-9.68+d+rng.uniform(-.11,.11)
  for shift,across,label in [(0,.265,'sprig'),(.2,.246,'daisies')]:
   if label=='daisies' and j%3==1:continue
   x,h,z=rot(side*pi/2)@[u+shift,0,10+across]
   add(label,x,z,side*pi/2+rng.uniform(-.28,.28),rng.uniform(.84,1.115),-.022)
add('sprig',-9.693,10.333,.23,1.138,-.028)
add('daisies',-9.517,10.31,.23,.939,-.027)
add('sprig',-10.365,9.95,-pi/2,.935,-.025)
add('daisies',-10.287,9.658,-pi/2,.927,-.02)
assert count['span']==37 and count['pier']==34 and count['corner']==4 and count['return']==2
print(count)
fence=(np.rint(np.concatenate(V)*1000).astype(np.int32),np.rint(np.concatenate(N)*127).astype(np.int8),np.concatenate(C),np.concatenate(F).astype(np.uint32))
out=bytearray();off=0;models=[]
def take(typ,num):
 global off
 x=np.frombuffer(buf,dtype=typ,count=num*3,offset=off).reshape(-1,3).copy()
 off=(off+x.nbytes+3)&~3;return x
for name,n,t in meta['models']:
 xyz,nor,c,ix=take(np.int32,n),take(np.int8,n),take(np.uint8,n),take(np.uint32,t)
 if name=='Park stockade':
  xyz,nor,c,ix=fence;name='Perimeter'
 elif name in ['Cove ground -27 -26','Cove ground • 400 tiles']:
  u,y,w=(xyz.astype(float)@R/1000).T
  d=np.maximum(abs(u),abs(w))-10.
  side=np.where(w>7,smooth((abs(u+7)-1.972)/.281),1.)
  if '400 tiles' not in name:
   # Feather the existing bank to the new stone plinth. Do not raise the entrance path.
   m=(1-smooth((abs(d)-.307)/.966))*side
   h=y+np.maximum(0,-.018-y)*m
   xyz[:,1]=np.rint(h*1000).astype(np.int32)
   axis=len(np.unique(xyz[:,0]))
   assert len(h)%axis==0
   gz,gx=np.gradient(h.reshape(-1,axis),.21,.21)
   new=np.stack([-gx.ravel(),np.ones(len(h)),-gz.ravel()],axis=1)
   new/=np.linalg.norm(new,axis=1,keepdims=True)
   changed=h>y+.0001
   nor[changed]=np.rint(new[changed]*127).astype(np.int8)
  # Contact and cool moss right at the foot of the wall.
  nearPost=abs(np.where(abs(w)>abs(u),u,w)/2-np.rint(np.where(abs(w)>abs(u),u,w)/2))*2
  postmask=(1-smooth((nearPost-.12)/.22))*(1-smooth((abs(d)-.137)/.236))
  band=(1-smooth((abs(d)-.102)/.219))
  factor=(1-side*(.336*band+.152*postmask))
  c=np.rint(c*factor[:,None]).astype(np.uint8)
 models.append([name,len(xyz),len(ix)])
 for q in (xyz,nor,c,ix):
  out.extend(q.tobytes());out.extend(bytes(-len(out)%4))
assert off==len(buf)
assert all(r[0]!='Park stockade' for r in models)
meta['models']=models
Path('bay.json').write_text(json.dumps(meta,separators=(',',':')))
Path('world.bin').write_bytes(out)
print(models[16],len(out))
