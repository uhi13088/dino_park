"""Visitor entrance. The width and deck elevation follow the same curves as the guest route."""
from trail import *
import json

# Local W increases toward the sea. Each cut crosses the centre line under the arch.
outer=10.972
inner=10.515
def split_edge(e):
 w=(e@turn)[:,1]
 stations=np.arange(151)
 a=np.interp(.327,(e[:28]-pier[0])@along,stations[:28])
 b=np.interp(-outer,-w[:151],stations)
 c=np.interp(-inner,-w[:151],stations)
 return a,b,c

def at(e,u):
 return interp(np.arange(len(e)),e,u)
def assemble_path():
 geom=Geometry();wood=Geometry()
 split=[split_edge(e) for e in (L,H)]
 # Span the bend at the pier with five slightly tapered planks. Outside ends stay
 # square to the timber landing. Both sides hit the sill on the same chainage.
 shape=[]
 for edge,(a,b,c) in zip((L,H),split):
  dist=arc(edge)
  s0,s1=np.interp([a,b],np.arange(len(edge)),dist)
  span=np.r_[np.linspace(s0,dist[42],6),np.linspace(dist[42],s1,19)[1:]]
  shape.append(interp(dist,edge,span))
 no=len(span)-1
 joints=np.stack(shape,axis=1)
 # The entrance end of the pier is 1.77 wide. Slip the first timber under the lip.
 for side in (0,1):
  joints[0,side]=pier[0]+along*.318+right(along)*(.836 if side else -.836)
 arch=np.array([at(e,u[-1]) for e,u in zip((L,H),split)])
 # Inset foundation and narrow dark reveals between the boards.
 def foundation(obj,cuts):
  us=np.linspace(.028,.972,9)[None,:,None]
  plate=(1-us)*cuts[:,0,None]+us*cuts[:,1,None]
  y=height(plate)-.052
  obj.add(lift(plate,y),up(plate),[93,49,29],grid(len(cuts),9),'Dark joins')
  for side in [0,-1]:
   points=plate[:,side];edge=lift(points,y[:,side])
   normal=unit(points-plate[:,4])
   vs=np.stack([edge,edge-[0,.165,0]],1)
   obj.add(vs,np.repeat(lift(normal,np.zeros(len(points))),2,axis=0),np.tile([[125,69,38],[82,41,25]],(len(points),1)),grid(len(cuts),2),'Apron')
 foundation(wood,np.vstack([joints,arch[None]]))
 # A soft rolled shoulder around a flat clay plank. Height evaluation across the full width
 # keeps the top of the walk on the same slope as the visitor animation.
 def plank(a,b,paint,stone=False,off=(0,0)):
  mid=(a+b)/2;W=length(mid[1]-mid[0]);zlen=length(b-a).mean()
  rx=min(.049/W,.129);rz=min(.033/zlen,.16)
  x=np.r_[0,rx*.218,rx*.587,np.linspace(rx,1-rx,8 if W>1 else 4),1-rx*.587,1-rx*.218,1]
  z=np.r_[0,rz*.25,rz, .5,1-rz,1-rz*.25,1]
  left=(1-z[:,None])*a[0]+z[:,None]*b[0]
  rightedge=(1-z[:,None])*a[1]+z[:,None]*b[1]
  rad=np.minimum(x,1-x)/rx
  end=np.maximum(0,1-np.minimum(z,1-z)/rz)
  shoulder=(.018/W)*end**2
  u=x[None,:]+(1-x[None,:])*(shoulder[:,None]+off[0]/W)-x[None,:]*(shoulder[:,None]+off[1]/W)
  p=(1-u[:,:,None])*left[:,None,:]+u[:,:,None]*rightedge[:,None,:]
  fall=np.maximum(0,1-rad)**2
  roll=.036*fall[None,:]+.026*end[:,None]**2
  y=height(p)-roll+(.004 if stone else .001)
  cap=lift(p,y);D=np.gradient(cap,axis=0);A=np.gradient(cap,axis=1)
  N=unit(np.cross(A,D))
  if N[3,3,1]<0:N*=-1
  occ=(1-.13*fall[None,:]-.211*end[:,None]**2)
  pigment=occ[:,:,None]*np.array(paint)[None,None,:]
  wood.add(cap,N,pigment,grid(len(z),len(x)), 'Gate sill' if stone else 'Teak')
  # Four dark side cheeks. Keep the curved vertical edges smooth.
  for side in (0,-1):
   for face in (cap,cap.transpose(1,0,2)):
    v=face[side];normal=unit(right(np.gradient(v[:,[0,2]],axis=0)))
    sign=1 if np.sum(normal*(v-face[len(face)//2])[:,[0,2]])>0 else -1
    skin=np.stack([v,v-[0,.076,0]],axis=1)
    wood.add(skin,np.repeat(lift(normal*sign,np.zeros(len(v))),2,axis=0),np.tile(np.array([paint,paint])*np.array([[.753],[.50]]),(len(v),1)),grid(len(v),2),'End grain')
 def circle(point,r,colors,rings,n=10):
  # Domed fasteners in dark washers. Use local heights on the hillside, too.
  xz=np.array([[cos(a),sin(a)] for a in np.arange(n)*tau/n])
  p=np.vstack([point+xz*(r*scale) for scale,h in rings]+[point[None]])
  v=lift(p,height(p)+np.r_[np.repeat([h for scale,h in rings],n),rings[-1][1]+.0013])
  norm=np.vstack([lift(xz*.74,np.full(n,.67)),*[lift(xz*.22,np.full(n,.98)) for ring in rings[1:]],np.array([[0.,1.,0.]])])
  f=np.vstack([grid(len(rings),n,True),[(len(v)-1,(len(rings)-1)*n+i,(len(rings)-1)*n+(i+1)%n) for i in range(n)]])
  wood.add(v,norm,np.vstack([np.repeat(colors,n,axis=0),colors[-1]]),f,'Fastener')
 woodrng=random.Random(48879)
 colors=[[188,105,56],[196,112,58],[209,128,70],[199,116,63],[202,119,68],[210,130,73],[197,114,58]]
 for i,(a,b) in enumerate(zip(joints,joints[1:])):
  direction=unit(b-a)
  shade=colors[woodrng.randrange(len(colors))]
  if i<3:shade=[[220,145,79],[214,132,68],[206,124,64]][i]
  plank(a+direction*.004,b-direction*.004,shade,off=[woodrng.uniform(-.015,.009) for j in range(2)])
  mid=(a+b)*.5
  for j in [0,1]:
   xz=mid[j]+unit(mid[1-j]-mid[j])*.126
   circle(xz,.032,[[99,55,34],[141,78,38],[236,169,79]],[(1,-.001),(.93,.006),(.62,.013)],8)
 # Three warm sandstone slabs meet the first curb stones on the park side.
 def section(pair,l,h):return np.array([pair[0]*(1-t)+pair[1]*t for t in (l,h)])
 for lo,hi,color in [(0,.295,[223,159,86]),(.295,.705,[245,191,112]),(.705,1,[223,159,86])]:
  plank(section(joints[-1],lo+.002,hi-.002),section(arch,lo+.002,hi-.002),color,True)
 stamp=(joints[-1]+arch).mean(axis=0)/2
 # The inset echoes the park gate's ochre footprint on deep teal.
 circle(stamp,.168,[[172,100,46],[255,199,89],[247,181,77],[25,84,74],[31,112,99]],[(1,.005),(.965,.012),(.868,.014),(.823,.009),(.72,.009)],28)
 # Three tapered toes sharing a single swept heel. Two layers make the bevel catch the sun.
 edge=np.array([[-.005,.083],[-.026,.071],[-.074,.014],[-.098,-.027],[-.094,-.053],[-.074,-.055],[-.037,-.018],[-.027,-.011],[-.024,-.078],[-.011,-.107],[.0,-.115]])
 edge=np.vstack([edge,edge[-2::-1]*[-1,1]])
 ring=len(edge);levels=[.013,.021]
 pts=np.vstack([stamp+(edge*f)@turn.T for f in (1.,.864)]+[stamp[None]+[.016,.016]])
 vv=lift(pts,height(pts)+np.r_[np.repeat(levels,ring),.024])
 faces=np.vstack([grid(2,ring,True),[(2*ring,ring+i,ring+(i+1)%ring) for i in range(ring)]])
 wood.add(vv,up(pts),np.vstack([np.tile([201,119,32],(ring,1)),np.tile([255,205,85],(ring+1,1))]),faces,'Gate mark')
 # The inside route retains the existing sand bed and honey-coloured stones.
 sides=[np.vstack([arch[i],e[math.ceil(max(t[2] for t in split)):]]) for i,e in enumerate((L,H))]
 # Tuck the sand under the rolled edge of the three stones. The first
 # two transverse rows below the surface prevent a gap at glancing angles.
 def bedlevel(p):
  return height(p)-.028*smooth(((p@turn)[...,1]-inner)/.048)
 sand(geom,*[np.vstack([s[0]+[d*k,d*k] for d in (.070,.019,.007)]+[s]) for s in sides],lev=bedlevel)
 for i,e in enumerate(sides):borders(geom,e,(-1,1)[i],.0,(.012,.014)[i])
 print('Board count',no,'sill',stamp,'lengths',length(np.diff(joints,axis=0)).min(),length(np.diff(joints,axis=0)).max())
 return geom,wood,joints,arch
