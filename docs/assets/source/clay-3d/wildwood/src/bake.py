"""Directional ambient occlusion on the offline vertex palette. Uses Blender BVH, no runtime rays."""
from pathlib import Path
import sys,os,numpy as np,time
from mathutils.bvhtree import BVHTree
from mathutils import Vector
here=Path(__file__).resolve().parent
sys.path.insert(0,str(here))
os.chdir(here);os.environ['PREV']=str(here.parent)
from survey import models
start=time.monotonic()
def tree(keys,boat=False):
 v=[];idx=[];start=0
 for k in keys:
  p,n,c,f=models[k]
  use=np.ones(len(p),bool) if boat else ((p[:,2]>8250)&(p[:,1]>-790))
  faces=f[use[f].any(1)]
  ids,remap=np.unique(faces.reshape(-1),return_inverse=True)
  v.append(p[ids]*.001);idx.append(remap.reshape(-1,3)+start);start+=len(ids)
 return BVHTree.FromPolygons(np.vstack(v).tolist(),np.vstack(idx).tolist(),all_triangles=True)
def directions(m):
 i=np.arange(m)
 h=(i+.5)*2./m-1
 a=i*2.39996322972865
 return np.stack([np.cos(a)*np.sqrt(1.-h*h),h,np.sin(a)*np.sqrt(1.-h*h)],-1)
def shade(k,bvh,N):
 p0,n0,c,f=models[k]
 use=(p0[:,2]>9300)&(p0[:,1]>-490)
 if k in ['Perimeter','Promenade','Forest canopy','Cliff stones']:use&=(p0[:,2]>10000)
 if k.startswith('@') or k=='Stonecrop':use[:]=True
 if k in ['Cliff stones','Sea arch','Sunstone']:use=(p0[:,2]<9550)&(p0[:,1]>-480)
 if not np.any(use):return
 p=p0[use]*.001;n=n0[use]/127
 origin=p+n*.009
 # Near objects provide warm contact, large forms add soft cool shade.
 occ=np.zeros(len(p));d=0.
 for r in directions(N):
  weight=np.sum(r[None,:]*n,1).clip(0.,1.)*(1.+.41*r[1])
  d=d+weight
  idx=np.where(weight>.087)[0]
  ray=Vector(r);test=bvh.ray_cast
  hits=np.array([test(q,ray,.87)[3] or 10 for q in origin[idx].tolist()])
  occ[idx]+=weight[idx]*np.maximum(0,1.-hits/.87)/(1.+hits*3.38)
 occ/=d.clip(.01)
 # Diffuse once across each one-ring to remove visibility sampling noise.
 av=np.zeros(len(c));av[use]=occ
 total=np.zeros(len(c));cnt=np.zeros(len(c))
 for j in [1,-1]:
  i=f.ravel();a=av[np.roll(f,j,axis=1)].ravel()
  total+=np.bincount(i,weights=a,minlength=len(c));cnt+=np.bincount(i,minlength=len(c))
 occ=.612*occ+.388*(total/np.maximum(1,cnt))[use]
 strength=.645 if k in ['Gate 001','Perimeter','Boat - ferry'] else (.741 if k.startswith("@") else .859)
 tint=1.-np.minimum(.55,occ[:,None]*np.array([.71,.779,.666])*strength)
 c[use]=np.round(c[use]*tint)
 print('bake',k,len(p),round(occ.mean(),3),round(time.monotonic()-start,1),flush=True)
for key in models:
 if key.startswith('@'):
  shade(key,tree([key],True),36)
bvh=tree(['Stonecrop','Cove ground -27 -26','Cliff stones','Sunstone','Sea arch'],True)
for k in ['Cliff stones','Stonecrop','Sunstone']:shade(k,bvh,16)
buf=bytearray()
for k,arr in models.items():
 for a in arr:
  buf.extend(a.tobytes());buf.extend(bytes(-len(buf)%4))
(here/'world.bin').write_bytes(buf)
