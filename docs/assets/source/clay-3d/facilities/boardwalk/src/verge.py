from trail import *
import os
def verges():
 out=Geometry()
 # Small sets of the same plants as the fence, leaving long open sections.
 for edge,side,i,bloom,scale in [(L,-1,159,1,1.02),(H,1,180,0,1.12),(H,1,225,1,1.04),(L,-1,251,0,.88),(H,1,272,0,.92),(L,-1,282,1,.78),(H,1,307,0,.87)]:
  tangent=unit(edge[i+1]-edge[i-1])
  across=side*right(tangent)
  a=-math.atan2(tangent[1],tangent[0])+rand(-.32,.32)
  rot=np.array([[cos(a),0,sin(a)],[0,1,0],[-sin(a),0,cos(a)]])
  for j in range(bloom+1):
   name=['sprig','daisies'][j]
   stem=Path(os.environ['F'])/'src'/name
   m=np.load(stem.with_suffix('.npz'));v,n,c,f=[m[key] for key in 'vncf']
   ao=np.load(stem.with_suffix('.npy'))
   tint=c.astype(float)*(ao[:,None]+(1-ao[:,None])*[.245,.184,.143])
   x,z=edge[i]+across*.137+tangent*j*.214*scale
   out.add((v*scale)@rot.T+[x,-.008,z],n@rot.T,tint,f,name)
 return out.collect()
