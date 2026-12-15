import os,json,numpy as np
from pathlib import Path
src=Path(os.environ['PREV'])/'src'
meta=json.loads((src/'bay.json').read_text())
b=(src/'world.bin').read_bytes()
offset=0
def take(typ,n):
 global offset
 q=np.frombuffer(b,dtype=typ,count=n*3,offset=offset).reshape(-1,3).copy()
 offset=(offset+q.nbytes+3)&~3
 return q
models={name:[take(np.int32,n),take(np.int8,n),take(np.uint8,n),take(np.uint32,t)] for name,n,t in meta['models']}
assert offset==len(b)
if __name__=='__main__':
 q=models['Visitor lane'][0]/1000; k=2**-.5
 print('positions X Y Z ; local U W')
 for j in [1978,2266,2498,2670,2860]:
  p=q[j:j+46];x,y,z=(p.max(0)+p.min(0))*.5
  print(j,np.round([x,y,z,(x-z)*k,(x+z)*k],3))
 p=models['Pearl Pier'][0]/1000
 q=q[:765].reshape(-1,9,3)
 print('pier',p.min(0),p.max(0))
 t=p[(p[:,2]<20.3)&(p[:,1]>-.4)];print('pier near', t.min(0),t.max(0))
 print('entrance',q[0,::4])
 for i in range(0,85,4):
  h=q[i,::4];print(i,np.round(h[:,1],3),np.round(np.linalg.norm(h[2]-h[0]),3))
