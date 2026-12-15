import json
from trail import *
from verge import verges
# Use the same track coordinates in the mesh and the visitor walk to follow the pier.
center=(L+H)*.5
new=interp(arc(center),center,arc(tracks)[:12]*(arc(center)[44]/arc(tracks)[11]))
meta['tracks'][:12]=new.tolist()
from boardwalk import assemble_path
inside,exterior,joints,arch=assemble_path()
stamp=(joints[-1]+arch).mean(axis=0)/2
exterior.export('Seaside-Boardwalk',{'planks':len(joints)-1,'threshold':stamp.tolist()})
inside.export('Garden-Walk',{'entry':arch.mean(axis=0).tolist()})
trail.items=inside.items+exterior.items
v,n,c,f=trail.export('Visitor-Path',{'entranceTrack':meta['tracks'],'trackMark':stamp.tolist()})
def quantize(v,n,c,f):
 p=np.rint(v*1000).astype(np.int32)
 q=p[f].astype(float)
 good=length(np.cross(q[:,1]-q[:,0],q[:,2]-q[:,0]))>.1
 return p,np.round(n*127).astype(np.int8),c,f[good]
# The two lamps and bench are separate meshes packed after the old path ribbons.
q,r,g,ix=models['Visitor lane']
first=1978
sel=ix>=first
assert (sel.all(1)==sel.any(1)).all()
models['Visitor lane']=(q[first:],r[first:],g[first:],(ix[sel.all(1)]-first).astype(np.uint32))
models['Promenade']=quantize(v,n,c,f)
models['Wayside']=quantize(*verges())
# A softly shaded line of grass immediately along the kerb.
for label in ['Cove ground • 400 tiles','Cove ground -27 -26']:
 q,r,g,ix=models[label]
 x,y,z=q.T*.001
 near=(x>-3.7)&(x<9.6)&(z>1.23)&(z<20.4)
 if '400' not in label:near&=x+z>13.99
 p=np.column_stack([x[near],z[near]])
 edges=np.vstack([interp(arc(e),e,np.arange(0,arc(e)[-1],.045)) for e in [L,H]])
 d=np.full(len(p),999.)
 for a in np.array_split(edges,60):
  ds=p[:,None,:]-a[None,:,:]
  d=np.minimum(d,np.min((ds**2).sum(axis=2),axis=1))
 if '400' not in label:
  # Leave the new slope clear of the beach and settle the outer edge into the sand.
  mid=interp(arc(center),center,np.arange(0,10,.058))
  dist=np.full(len(p),999.)
  for part in np.array_split(mid,12):
   dist=np.minimum(dist,np.min(length(p[:,None]-part[None,:]),axis=1))
  shoulder=(1-smooth((dist-.817)/.362))*smooth((p[:,1]-12.27)/1.7)
  h=y[near];base=height(p)-.048
  q[near,1]=np.rint((h+np.minimum(0,base-h)*shoulder)*1000)
 g[near]=np.rint(g[near]*(1-.31*np.exp(-d/.0098))[:,None]).astype('uint8')
buf=bytearray();rows=[]
for name,(pos,nor,rgb,tri) in models.items():
 assert len(pos)==len(nor)==len(rgb) and tri.max()<len(pos)
 rows.append([name,len(pos),len(tri)])
 for b in (pos,nor,rgb,tri):
  buf.extend(b.tobytes());buf.extend(bytes(-len(buf)%4))
meta['models']=rows
Path('bay.json').write_text(json.dumps(meta,separators=(',',':')))
Path('world.bin').write_bytes(buf)
