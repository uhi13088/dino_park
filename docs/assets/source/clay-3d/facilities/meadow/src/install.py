from pathlib import Path
import os,subprocess,json,numpy as np
from glb import save_glb
old=Path(os.environ['F'])/'src'
meta=json.loads((old/'bay.json').read_text())
buf=(old/'world.bin').read_bytes()
out=bytearray();off=0;models=[]
k=2**-.5
R=np.array([[k,0,k],[0,1,0],[-k,0,k]])
anchor=np.array([-k,0,0])
platform=anchor+R@[.18,0,2.16]
meta['lookout']=dict(center=platform.tolist(),azimuth=float(np.pi/4),entrance=.31,floor=.310)
def take(typ,num):
 global off
 x=np.frombuffer(buf,dtype=typ,count=num*3,offset=off).reshape(-1,3).copy()
 off=(off+x.nbytes+3)&~3;return x
def module(deck):
 name='lookout' if deck else 'meadow'
 m=np.load(name+'.npz')
 v,n,c,f=[m[x] for x in 'vncf']
 assert f.max()<len(v)
 n/=np.maximum(.00001,np.linalg.norm(n,axis=1,keepdims=True))
 ao=np.frombuffer(subprocess.check_output(['./light',str(len(v)),str(len(f))],input=v.tobytes()+n.tobytes()+f.tobytes()),np.float32)
 x,y,z=v.T
 c=c.astype(float)
 if not deck:
  # Clay pigments in the lawn, with drier patches on the axis of the foot traffic.
  lawn=(c==[181,212,66]).all(axis=1)
  noise=np.sin(x*8+np.sin(z*5)+1.3)*np.sin(z*9+x*4)+.4*np.sin(x*21+z*23)+.26*np.sin(x*85-z*41)
  track=np.exp(-((x-.24+.6*z)**2*4+z**2*.28))
  c[lawn]=[143,190,59]
  c[lawn]+=((noise[:,None]*[9,5,4])+(track[:,None]*[44,6,4]))[lawn]
  c[lawn]*=1-.23*np.exp(-np.abs(1.358-np.maximum(abs(x),abs(z)))[lawn,None]*12)
 else:
  assert v[:,2].min()>-.62
 c*=ao[:,None]+(1-ao[:,None])*[.175,.117,.116]
 c=np.clip(np.rint(c*1.032),0,255).astype(np.uint8)
 save_glb('002-Viewing-Platform' if deck else '003-Grassland',v,n,c,f,
  {'publicEdge':[.31,.04,.96],'standingHeight':.310} if deck else {'turfHeight':.12,'size':[3,3]})
 v=v@R.T+(platform if deck else anchor);n=n@R.T
 print(name,len(f),'triangles',v.min(0),v.max(0))
 return (np.rint(v*1000).astype(np.int32),np.rint(n*127).astype(np.int8),c,f)
for name,num,t in meta['models']:
 xyz,nor,c,ix=take(np.int32,num),take(np.int8,num),take(np.uint8,num),take(np.uint32,t)
 if name in ['Prairie home','Lookout']:
  xyz,nor,c,ix=module(name=='Lookout')
 if name=='Visitor lane':
  # Loft the final turn of both existing path ribbons onto the new stair.
  rows=len(meta['tracks']);assert rows==85
  start=69
  def cubic(a,b,c,d,t):
   return (1-t)**3*a+3*t*(1-t)**2*b+3*t*t*(1-t)*c+t**3*d
  for j in range(2):
   base=rows*9*j
   left,right=((xyz[[base+start*9,base+start*9+8],:]*.001-anchor)@R)[:,[0,2]]
   a=-.042+j*.062; b=1.022-j*.062
   for i in range(start+1,rows):
    t=(i-start)/(rows-start-1)
    L=cubic(left,np.array([-.72,left[1]]),np.array([a,3.24+.071*j]),np.array([a,3.084]),t)
    H=cubic(right,np.array([-.093,right[1]]),np.array([b,4.32-.066*j]),np.array([b,3.084]),t)
    for m in range(9):
     u,w=L+(H-L)*m/8
     world=R@[u,0,w]+anchor
     r=base+9*i+m
     xyz[r,[0,2]]=np.rint(world[[0,2]]*1000).astype(np.int32)
     c[r]=np.round(np.array([246,207,140] if j else [188,147,95])*(1-.031*abs(m/4-1)**2)).astype(np.uint8)
     if j==1 and m==4:meta['tracks'][i]=world[[0,2]].tolist()
  # The five cross strips on the retired arc are independent of the ribbon.
  trim=(ix>=1818)&(ix<1978)
  assert (trim.all(axis=1)==trim.any(axis=1)).all()
  ix=ix[~trim.all(axis=1)]
  # Both open surfaces must have positive area after the turn.
  tri=xyz[ix[:2*(rows-1)*16]].astype(float)
  assert (np.cross(tri[:,1]-tri[:,0],tri[:,2]-tri[:,0])[:,1].reshape(2,rows-1,16)[:,start:]>0).all()
 if name in ['Cove ground • 400 tiles','Cove ground -27 -26','Visitor lane']:
  u,y,w=((xyz*.001-anchor)@R).T
  edge=np.maximum(abs(u),abs(w))-1.511
  deck=np.maximum(abs(u-.18)-.91,abs(w-2.16)-.598)
  dist=np.minimum(edge,deck)
  c=np.rint(c*(1-.35*np.exp(-np.maximum(0,dist)*11)*(y<.076))[:,None]).astype(np.uint8)
 models.append([name,len(xyz),len(ix)])
 for q in (xyz,nor,c,ix):
  out.extend(q.tobytes());out.extend(bytes(-len(out)%4))
assert off==len(buf) and len(models)==len(meta['models'])
meta['models']=models
Path('bay.json').write_text(json.dumps(meta,separators=(',',':')))
Path('world.bin').write_bytes(out)
