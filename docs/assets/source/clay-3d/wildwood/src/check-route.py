from boardwalk import *
import json
inside,exterior,joints,portal=assemble_path()
p=np.array(json.loads(Path('../checks/walk.json').read_text()))
dock=(p-pier[0])@along
local=(p-np.array(meta['lookout']['center'])[::2])@turn
assert np.max(abs((joints[0]-pier[0])@along-.318))<.002
assert np.max(abs((joints[-1]@turn)[:,1]-outer))<.002
assert np.max(abs((portal@turn)[:,1]-inner))<.002
a=np.diff(joints,axis=0)
assert np.min(length(a))>.2
for side in (0,1):
 v=joints[:,1]-joints[:,0]
 assert np.min(a[:,side,0]*v[:-1,1]-a[:,side,1]*v[:-1,0])>.035
def check(q,edges,limit,zone):
 nearest=np.full(len(q),100.)
 for e in edges:
  s=arc(e);e=interp(s,e,np.arange(0,s[-1],.018))
  for i in range(0,len(q),128):
   a=q[i:i+128];d=a[:,None,:]-e[None,:,:]
   nearest[i:i+128]=np.minimum(nearest[i:i+128],np.min((d*d).sum(2),axis=1))
 minimum=nearest.min()**.5
 print(zone,len(q),'samples',round(minimum,3),'nearest center to outer edge',q[nearest.argmin()])
 assert minimum>limit and len(q)>1700
# Each shoe pair fits inside a .14 tile radius. Allow the whole inside bevel too.
w=(p@turn)[:,1]
check(p[(dock>.35)&(w>=inner)], [np.vstack([joints[:,i],portal[i]]) for i in range(2)],.14+.04,'Wood')
first=math.ceil(max(split_edge(e)[-1] for e in [L,H]))
check(p[(local[:,1]>.968)&(w<inner)], [np.vstack([portal[i],e[first:]]) for i,e in enumerate([L,H])],.14+.165,'Sand')
print('PASS both lanes, both surfaces and entrance alignment')
