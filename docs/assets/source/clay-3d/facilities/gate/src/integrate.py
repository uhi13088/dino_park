from pathlib import Path
import json,os,subprocess,struct
import numpy as np
from math import sqrt
src=Path(__file__).resolve().parent;os.chdir(src)
old=Path(os.environ['M'])/'src'
mesh=np.load('baked.npz')
v,n,c,f=map(mesh.get,'vncf')
n/=np.maximum(1e-6,np.linalg.norm(n,axis=1,keepdims=True))
assert np.min(np.linalg.norm(n,axis=1))>.99
raw=v.tobytes()+n.tobytes()+f.tobytes()
import hashlib
key=hashlib.sha256(raw+Path('light.cpp').read_bytes()).hexdigest()
cache=Path('../checks')/(key+'.ao')
if not cache.is_file():cache.write_bytes(subprocess.check_output(['./light',str(len(v)),str(len(f))],input=raw))
ao=np.frombuffer(cache.read_bytes(),np.float32)
assert len(ao)==len(v)
c=np.clip(np.rint(c*(ao[:,None]+(1-ao[:,None])*[.12,.061,.034])),0,255).astype(np.uint8)
scale=.352
v=v*scale
def pad(b,ch=b'\x00'):return b+ch*(-len(b)%4)
def save_glb():
 views=[];attrs=[];binary=bytearray()
 def put(a,kind,ctype=5126,norm=False):
  view={'buffer':0,'byteOffset':len(binary),'byteLength':a.nbytes,'target':34963 if kind=='SCALAR' else 34962}
  att={'bufferView':len(views),'componentType':ctype,'count':len(a),'type':kind}
  if not views:att.update(min=a.min(0).tolist(),max=a.max(0).tolist())
  if norm:att['normalized']=True
  views.append(view);attrs.append(att);binary.extend(pad(a.tobytes()))
 put(v,'VEC3');put(n,'VEC3')
 lin=np.where(c/255<=.04045,c/3294.6,((c/255+.055)/1.055)**2.4)
 put(np.column_stack([np.round(lin*65535),np.full(len(c),65535)]).astype(np.uint16),'VEC4',5123,True)
 if len(v)<65536:put(f.flatten().astype(np.uint16),'SCALAR',5123)
 else:put(f.flatten(),'SCALAR',5125)
 mat={'name':'Clay · kiln & honey','pbrMetallicRoughness':{'metallicFactor':0,'roughnessFactor':.742}}
 info={'asset':{'version':'2.0','generator':'Dino Park · 001 gate'},'scene':0,'scenes':[{'nodes':[0]}],
 'nodes':[{'name':'operation-entrance-gate · Lv.1','mesh':0,'extras':{'entranceCentreX':1.39*scale,'lanes':1}}],
 'meshes':[{'name':'001 · Main gate','primitives':[{'attributes':{'POSITION':0,'NORMAL':1,'COLOR_0':2},'indices':3,'material':0}]}],
 'materials':[mat],'accessors':attrs,'bufferViews':views,'buffers':[{'byteLength':len(binary)}]}
 head=pad(json.dumps(info,separators=(',',':')).encode(),b' ')
 Path('../model/001-Gate.glb').write_bytes(struct.pack('<4sIII4s',b'glTF',2,len(head)+len(binary)+28,len(head),b'JSON')+head+struct.pack('<I4s',len(binary),b'BIN\0')+binary)
save_glb()
meta=json.loads((old/'bay.json').read_text())
orig=(old/'world.bin').read_bytes()
out=bytearray();off=0;models=[]
k=sqrt(.5);cx=-7;cz=9.92
rot=np.array([[k,0,k],[0,1,0],[-k,0,k]])
shift=np.array([(cx+cz)*k,-.004,(cz-cx)*k])
P=np.round(1000*(v@rot.T+shift)).astype(np.int32)
N=np.round(127*(n@rot.T)).astype(np.int8)
# Shift only the lane near the entrance, in fence-local space. Keep pier and exhibit ends fixed.
def bend(x,z):
 a=np.clip((3.71-abs((x+z)*k-cz))/2.488,0,1)
 return a*a*(3-2*a)*1.39*scale*k
def take(typ,size):
 global off
 a=np.frombuffer(orig,dtype=typ,offset=off,count=size*3).reshape(-1,3).copy()
 off=(off+a.nbytes+3)&~3;return a
def smooth(t):
 t=np.clip(t,0,1);return t*t*(3-2*t)
def contacts(xyz,rgb):
 x,y,z=xyz.T/1000
 u=(x-z)*k-cx;b=(x+z)*k-cz
 # Fade the contact tint from the two separate pier bases, not through the lane.
 du=np.minimum(np.maximum(-2.135-u,u+.373),np.maximum(1.36-u,u-2.136))
 distance=np.hypot(np.maximum(du,0),np.maximum(abs(b)-.726,0))
 rgb[:]=np.rint(rgb*(1-.29*(1-smooth(distance/.285)))[:,None])
for name,nv,nt in meta['models']:
 xyz,nor,rgb,ix=take(np.int32,nv),take(np.int8,nv),take(np.uint8,nv),take(np.uint32,nt)
 if name=='Crescent pavilion':
  # The park sun is behind the public face. Give that face extra diffuse bounce.
  gain=1+np.clip(n[:,2],0,1)[:,None]*np.array([.195,.235,.256])
  tint=c.astype(float)*gain+np.array([8,9,7])[None,:]*(1-ao[:,None])
  xyz,nor,rgb,ix=P,N,np.clip(tint,0,255).astype(np.uint8),f;name='Gate 001'
 elif name=='Cove ground -27 -26':
  x,y,z=xyz.T/1000
  u=(x-z)*k-cx;b=(x+z)*k-cz
  # Raise the outer meadow flush with the footings, then ease back into the beach ramp.
  apron=(1-smooth((abs(u)-2.32)/.93))*(1-smooth((abs(b)-.963)/1.42))
  line=(1-smooth((abs(u-bend(x,z)/k)-.78)/.86))*(1-smooth((b-3.92)/1.82))*smooth(b+.62)
  ramp=-.009-.249*smooth((z-11.55)/5.9)
  terrain=np.maximum(y,y+(ramp-y)*line)
  terrain+=(-.001-terrain)*apron
  # Follow the original height profile at the warped path's source Z.
  under=-.018-.249*smooth((z+bend(x,z)-11.55)/5.9)
  shoulder=(1-smooth((abs(u-bend(x,z)/k)-.855)/.41))*smooth((b-.10)/.90)*(1-smooth((b-3.89)/1.46))
  terrain+=np.minimum(0,under-terrain)*shoulder
  xyz[:,1]=np.rint(1000*terrain).astype(np.int32)
  contacts(xyz,rgb)
 elif '400 tiles' in name:
  contacts(xyz,rgb)
 elif name=='Park stockade':
  # Both end caps sit inside the new piers. Retain the horizontal fence rails.
  x,y,z=xyz.T/1000;u=(x-z)*k-cx;b=(x+z)*k-10
  inside=(abs(abs(u)-2)<.248)&(abs(b)<.248)
  ix=ix[~np.all(inside[ix],axis=1)]
  print('Fence triangles trimmed',nt-len(ix))
 elif name=='Visitor lane':
  x,y,z=xyz.T/1000;dx=np.round(1000*bend(x,z)).astype(np.int32);xyz[:,0]+=dx;xyz[:,2]-=dx
  contacts(xyz,rgb)
 models.append([name,len(xyz),len(ix)])
 for q in [xyz,nor,rgb,ix]:out.extend(pad(q.tobytes()))
assert off==len(orig)
meta['tracks']=[[x+bend(x,z),z-bend(x,z)] for x,z in meta['tracks']]
meta['models']=models
Path('bay.json').write_text(json.dumps(meta,separators=(',',':')));Path('world.bin').write_bytes(out)
print('Lane x,z',shift,'Triangles',len(f),'AO',np.percentile(ao,[1,50,95]))
