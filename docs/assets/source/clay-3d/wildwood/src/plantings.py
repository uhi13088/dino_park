"""Crescent Bay: woodland edges, sheltered meadows and the park lawn."""
from strata import *
import json
stock=defaultdict(list)
footprints=[]
trees=[]
shrubs=[]
treesA=['Tamarind','Laurel','Acacia']
treesB=['Cedar','Spruce']
stoneNames=['Ochre','Granite','Flint','Slate']
accents=['Cycad','Fern','Myrtle','Marigolds','Sedge','Blades']
def put(key,x,z,width,high=None,angle=None,palette=None,sink=0.,inside=False):
 if not inside and abs(x)+abs(z)<14.48:return
 y=land(x,z)
 if y<-.405:return
 high=high or width
 angle=rand(0,tau) if angle is None else angle
 if palette is None:palette=[rand(.892,1.042),rand(.94,1.031),rand(.91,1.077)]
 stock[key].append([round(float(v),4) for v in (x,y-sink,z,width,high,angle,*palette)])
 if key in treesA+treesB:
  footprints.extend([(x,z,width*.67,.78),(x,z,width*1.77,.337)])
  trees.append((x,z,width))
 elif key in stoneNames:footprints.append((x,z,width*1.27,.81))
 else:
  rad=width*({'Sedge':.213,'Blades':.134,'Marigolds':.338}.get(key,.534))
  footprints.append((x,z,rad,.663 if rad>.198 else .451))
  if key not in ['Blades','Sedge']:shrubs.append((x,z,rad))
def tree(x,z,h,pine=False,which=None):
 key=which or rng.choice(treesB if pine else ['Tamarind','Laurel','Acacia','Tamarind','Laurel'])
 s=h/(4.02 if pine else 3.653)
 if z<-16:s*=.981
 width=s*rand(.861,1.154)
 palette=rng.choice([[.96,.94,1.04],[.905,.978,.96],[1.024,.979,.93],[1.04,1.011,.91],[.856,.91,1.087]])
 put(key,x,z,width,s,palette=palette,sink=.023)
def clump(x,z,size=1.,lush=False):
 if z>water(x)-2.96 or abs(x)+abs(z)<15.04:return
 key=rng.choice(['Cycad','Myrtle','Fern','Cycad'] if lush else ['Myrtle','Cycad','Cycad','Marigolds'])
 put(key,x,z,size,sink=.021*size)
 for k in range(rng.randint(2,4)):
  a=k*2.39+x+z;u=x+cos(a)*size*rand(.374,.584);v=z+sin(a)*size*rand(.36,.623)
  if v>water(u)-2.97:continue
  put('Marigolds' if k==1 and rand(0,1)<.331 else 'Sedge',u,v,size*rand(.558,.978),sink=.006)
def boulder(x,z,r,typ=None):
 put(typ or rng.choice(stoneNames),x,z,r,r*rand(.71,1.156),sink=.059*r)
def outcrop(x,z,r):
 boulder(x,z,r,rng.choice(['Ochre','Slate']))
 for j in range(5):
  a=j*1.366+.31;v=rand(.91,1.193)*r
  u=x+cos(a)*v;w=z+sin(a)*v*.835
  if j%2==0:boulder(u,w,r*[.7,.6,.462,.444,.33][j],'Flint' if j==4 else 'Granite')
  else:clump(u,w,min(1.26,r*rand(.762,1.45)),True)
def retain(key,count):
 p,n,c,f=models[key]
 assert ((f<count).all(1)==(f<count).any(1)).all()
 models[key]=[p[:count],n[:count],c[:count],f[f[:,0]<count]]
def plant():
 # New sculpts sit on each former trunk axis. Vegetation at the pier belongs to the shore set.
 for name,count,base,size in [('Forest canopy',37,9,1649),('Island pines',15,8,2158),('Distant grove',96,9,375)]:
  p=models.pop(name)[0]*.001
  for i in range(count):
   g=p[size*i:size*(i+1)]
   x,y,z=g[:base].mean(0)
   h=(g[:,1].max()-y)
   pine=name=='Island pines' or (name=='Distant grove' and (i%6==0 or (x>4 and i%4==1)))
   tree(x,z,h,pine)
 # The old trailing mesh contains crown sprouts and moss caps anchored to the retired trees and cliffs.
 retain('Palmetto',39930)
 retain('Sea arch',2784)
 models.pop('Understory')
 # Rework the older line of identical round hedges into low, walkable borders.
 for i in range(7):
  v=models['Planting borders'][0][1554*i:1554*(i+1)]*.001
  x,_,z=(v.min(0)+v.max(0))/2.
  size=np.ptp(v[:,0])*.932
  put('Myrtle' if i in [1,2,4,6] else 'Cycad',x,z,size,inside=True,sink=.024)
  put('Marigolds',x+.261*size,z+.317*size,.621*size,inside=True)
 models.pop('Planting borders')
 # A deliberate break between copses leaves open land outside the buildable square.
 ridges=[(-21.4,-11.73,3.69,1),(-18.7,-12.7,3.23,0),(-17.12,-11.22,3.17,1),(-15.45,-14.62,4.16,0),(-12.67,-13.66,3.17,0),(-13.32,-15.89,4.52,1),(-10.36,-14.58,3.85,0),(-8.82,-16.73,4.53,1),(-7.32,-14.39,3.07,0),(-6.21,-17.14,3.71,0),(-4.61,-16.19,2.62,0),(-3.88,-19.45,4.45,0),(-1.17,-20.28,3.3,1),(.794,-22.18,4.916,1),(2.42,-19.6,3.99,0),(3.95,-18.74,4.51,1),(5.,-16.01,3.33,0),(6.58,-14.43,3.94,0),(7.97,-16.43,3.57,1),(8.72,-13.86,2.71,0),(10.16,-15.65,4.5,1),(12.92,-15.36,3.59,0),(14.73,-13.88,3.71,0),(15.96,-12.56,2.94,1),(17.48,-14.74,4.12,1),(18.53,-12.38,4.37,0),(20.13,-13.21,3.62,0),(22.51,-13.99,3.198,0),(21.79,-8.45,3.58,0),(19.45,-6.16,3.903,1),(20.94,-4.47,3.41,0),(18.24,-4.,3.06,0),(23.4,-1.52,4.24,0),(21.17,-.25,3.7,1),(17.61,8.13,3.22,0),(16.012,9.41,2.39,0),(19.22,9.55,4.4,1),(21.26,10.96,3.2,0),(-17.51,2.07,3.256,0),(-18.02,3.71,3.76,0),(-11.62,12.3,2.18,0),(-10.01,14.23,3.93,0),(-8.7,13.46,2.79,0),(13.52,14.87,3.42,0),(14.37,12.96,2.49,1)]
 for x,z,h,firry in ridges:tree(x,z,h,firry)
 for x,z,r in [(-13.94,-10.73,1.26),(-10.93,-11.41,.889),(-6.862,-13.553,1.08),(-4.71,-15.096,.78),(-.64,-19.014,1.426),(1.18,-18.17,.93),(4.02,-15.56,.813),(7.36,-12.37,1.32),(10.35,-11.57,.862),(13.14,-10.41,.606),(16.24,-5.53,.908),(17.5,-2.38,1.087),(19.84,.736,.727),(16.84,8.1,1.28),(14.073,10.27,.693),(-16.77,2.12,.984),(-15.4,4.382,.566),(-11.129,14.307,1.061),(-8.22,14.42,.773),(13.01,14.415,1.02)]:
  outcrop(x,z,r)
 for j,(x,z,s) in enumerate(trees):
  if z<-26 or abs(x)>27:continue
  t=math.atan2(-z,-x)+rand(-.99,.99)
  for k in range(2 if j%3==0 else 1):
   a=t+1.973*k
   u=x+.689*s*cos(a);v=z+.689*s*sin(a)
   if j%3==0 or k>0:put('Sedge',u,v,.938*s)
   elif j%2==0:clump(u,v,min(1.28,s*rand(.695,1.187)),j%4==0)
   else:put('Myrtle' if k else 'Cycad',u,v,rand(.701,1.25)*s,sink=.022)
 for x,z,w,d in stones:
  for a in [rand(-.15,.5),rand(1.14,1.63),rand(2.3,3.6)]:
   u=x+cos(a)*w*1.038;v=z+sin(a)*d*1.011
   if abs(u)+abs(v)<15.213 or v>water(u)-2.68:continue
   clump(u,v,rand(.614,1.13),True)
 # Clear margins round the arch, beside both beaches and at the tree line.
 for x,z,s in [(-16.174,11.67,1.15),(-15.84,12.82,1.04),(-14.12,15.289,1.27),(-13.14,16.42,.956),(-11.4,16.546,.926),(-9.12,15.19,.864),(-7.52,13.477,.938),(-5.9,13.85,.72),(11.594,13.743,.785),(12.76,15.511,.94),(14.06,16.94,.91),(17.37,17.14,.986),(20.36,18.748,.743),(-15.71,5.722,1.125),(15.14,-7.534,1.054),(9.33,-9.97,.94)]:
  clump(x,z,s,True)
 # Leafy pockets in the west boulder garden, plus a lower understorey in the northern breaks.
 for u,v,r in [(-17.86,11.62,1.09),(-17.836,12.32,.612),(-15.9,13.4,.96),(-16.47,14.336,.968),(-14.96,15.997,1.),(-13.68,16.81,.81),(-15.03,17.372,.76),(-16.87,9.214,.91),(-16.71,12.881,1.047),(-17.04,16.1,.811),(-11.416,12.76,.92),(-15.67,9.166,.847),(-13.06,9.64,.76),(-12.38,11.791,1.107),(-10.105,13.23,.842),(-12.434,15.08,1.05),(-15.134,7.7,.63),(-13.4,7.65,.77),(-6.33,-16.9,1.36),(6.47,-18.72,.84),(7.98,-12.04,.916),(-2.82,-18.26,1.032),(5.11,-15.02,.752),(14.65,12.73,.921),(17.73,18.853,.782),(16.26,17.23,.937)]:
  put('Fern' if r>.903 else 'Cycad',u,v,r)
  put('Sedge',u+.325,v+.258,r*.947)
  if rand(0,1)<.48:put('Marigolds',u-.343,v+.361,.638*r)
 for x,z,s in [(-10.48,-18.77,.813),(-5.11,-20.478,1.347),(-2.89,-21.28,.835),(4.579,-21.174,1.25),(7.76,-19.19,.871),(10.617,-16.39,.923),(-6.012,-24.11,.884),(-1.71,-24.72,1.61),(6.84,-24.21,1.039),(11.21,-23.825,1.149)]:
  outcrop(x,z,s)
 for x,z,h in [(1.412,-25.81,3.834),(-6.94,-26.03,4.03),(-11.68,-25.97,3.72),(6.056,-27.1,3.752),(-7.084,-21.098,3.418),(1.615,-22.847,3.126),(9.013,-18.24,4.982)]:
  tree(x,z,h,h>3.87)
 # Short grasses follow the outer fence. Keep sightlines and the gate path clear.
 for side in range(4):
  ang=side*pi/2
  u=np.array([cos(ang),sin(ang)]);v=np.array([-sin(ang),cos(ang)])
  for j in range(12):
   t=rand(-9.74,9.74)
   if side==1 and 3.68<t<9.21:continue
   pos=(u*rand(10.38,10.972)+v*t)@turn.T
   put('Sedge',*pos,rand(.554,.963))
   if j%3==0:put('Marigolds' if j%2==0 else 'Cycad',*pos,rand(.5,.83))
   inner=(u*9.691+v*t)@turn.T
   if j%2==0:put('Blades',*inner,rand(.792,1.43),inside=True)
 # Blades are scattered in small asymmetrical drifts, away from playing tiles.
 for j in range(218):
  x=rand(-23.68,23.81);z=rand(-22.,18.61)
  if abs(x)+abs(z)<15.57 or z>water(x)-4.51 or -4.<x<11.4 and z>10.:continue
  size=rand(.618,1.27)
  if j%9==0:put('Marigolds',x,z,size*.71)
  for i in range(rng.randint(2,5)):
   put('Blades',x+rand(-.381,.38),z+rand(-.27,.27),size*rand(.76,1.36))
 for x,z in [(-11.,15.96),(-16.,11.72),(-14.,16.51),(-13.12,14.74),(15.12,17.87),(16.,18.),(21.02,19.),(-18.32,7.47),(16.41,6.36),(-5.59,-13.864)]:
  for j in range(6):
   a=j*2.4;s=rand(.091,.238)
   boulder(x+.724*cos(a),z+.537*sin(a),s,'Flint')
def verge():
 # Small rolling banks at the foot of the coastal groves. Follow the shore itself,
 # preserving the moving foam, the existing grade and the central visitor route.
 for left,right,count in [(-24.87,-18.34,149),(-14.41,-9.184,69),(15.18,21.471,86)]:
  xs=np.linspace(left,right,count)
  base=np.column_stack([xs,water(xs)-(2.47 if left<-17 else 3.18)])
  u=arc(base)
  ridge=.118*np.sin(u*3.21)+.103*np.sin(u*1.52+.4)+.046*np.sin(u*5.81+2.7)
  along=unit(np.gradient(base,axis=0))
  out=np.stack([-along[:,1],along[:,0]],-1)
  base+=ridge[:,None]*out
  k=smooth(np.minimum(u,u[-1]-u)/.83)
  dx=np.array([-.976,-.668,-.42,-.248,-.094,-.011,.024,.025,.035,.116,.201])
  dy=np.array([-.035,.018,.047,.096,.117,.099,.063,.021,.011,.006,-.04])
  pos=base[:,None,:]+out[:,None,:]*dx[None,:,None]
  height=np.array([[land(x,z) for x,z in seg] for seg in pos])
  height+=k[:,None]*(dy[None,:]+.093)-.093
  palette=np.array([[72,131,58],[84,145,62],[92,154,55],[111,164,45],[134,179,43],[129,164,34],[86,112,22],[138,77,32],[170,106,47],[203,148,85],[244,206,137]])
  tone=1.+(.033*np.cos(u*17.77)+.051*np.sin(u*7.46)+.063*np.sin(u*1.72))[:,None,None]
  verts=lift(pos,height)
  n=unit(np.cross(np.gradient(verts,axis=1),np.gradient(verts,axis=0)))
  items['Banks'].add(verts,n,palette[None]*tone,grid(*height.shape),'Turf lip')
  for end in [4,count-5]:
   x,z=base[end]
   boulder(x,z,.413,'Granite')
   put('Cycad',x+.25,z-.242,.876)
   put('Marigolds',x-.283,z-.244,.546)
  for j in range(9,count-8,5):
   if j%4==0:continue
   x,z=base[j]-.163*out[j]
   leaf='Cycad' if j%8==1 else ('Marigolds' if j%7==0 else 'Sedge')
   put(leaf,x,z,rand(.62,1.02),sink=-.092)
   if j%3==0:
    x,z=base[j+2]-.388*out[j]
    put('Blades',x,z,1.21,sink=-.037)
   if j%4==1:
    for m in [0,1]:
     x,z=base[j+m]+rand(.29,.51)*out[j]
     r=rand(.054,.141) if m==0 else rand(.047,.081)
     put('Flint',x,z,r,r*.72,sink=.024)
 for x,z,k,s in [(-20.099,11.111,'Fern',1.326),(-20.39,11.57,'Sedge',1.02),(-19.829,11.497,'Marigolds',.98),(-19.395,12.55,'Cycad',.81),(-20.875,10.75,'Sedge',.85),(-19.651,13.822,'Fern',1.39),(-19.31,13.725,'Marigolds',1.21)]:
  put(k,x,z,s,sink=.016)
 for x,z,r in [(-20.3,11.52,.396),(-20.018,11.896,.258),(-19.37,14.167,.606),(-19.879,13.624,.312)]:
  boulder(x,z,r,'Granite' if r<.38 else 'Ochre')

def turf():
 # Turn the same grass colours towards ochre in the sun and blue-green in the forest shade.
 for land0 in landscapes:
  x,y,z=land0.p.transpose(2,0,1)
  shore=water(x)
  c=land0.color
  outside=smooth((abs(x)+abs(z)-13.86)/1.18)
  oldShore=(1-smooth((abs(x-4.0)-7.)/3.2))*smooth((z-11.)/2.68)
  weight=smooth((shore-z-2.86)/1.61)*outside*(1.-oldShore)
  ripple=.49*np.sin(.941*x+z*.511)+.37*np.cos(z*1.288-x*.79)+.27*np.sin(z*2.83+x*2.01)
  depth=smooth((np.hypot(.96*x,z)-13.71)/14.)
  sun=np.array([123.,168.,54.])+ripple[...,None]*[13,10,4]
  deep=np.array([61.,126.,56.])+ripple[...,None]*[13,11,5]
  tone=mix(sun,deep,(.094+.864*depth)[...,None])
  col=mix(c.astype(float),tone,weight[...,None]*.747)
  l,r,b,e=land0.rect
  vis=np.ones_like(x)
  for u,v,s,a in footprints:
   s=max(.167,s)
   if not(l-s*2<u<r+s*2 and b-s*2<v<e+s*2):continue
   left,top=np.searchsorted(land0.x,[u-2.4*s,u+2.4*s])
   if left>=top:continue
   rows=np.flatnonzero((z[:,left:top].max(1)>v-2.419*s)&(z[:,left:top].min(1)<v+2.419*s))
   if not len(rows):continue
   sl=np.s_[rows[0]:rows[-1]+1,left:top]
   d=((x[sl]-u)**2+(z[sl]-v)**2)/s**2
   vis[sl]*=1.-a*np.exp(-1.256*d)
  col*=np.maximum(.44,vis**.539)[...,None]
  c[:]=np.clip(np.rint(col),0,255)
def quant(v,n,c,f):
 p=np.rint(v*1000).astype(np.int32)
 q=p[f].astype(float)
 keep=length(np.cross(q[:,1]-q[:,0],q[:,2]-q[:,0]))>.1
 return [p,np.rint(n*127).astype(np.int8),c,f[keep]]
if __name__=='__main__':
 make()
 rng.seed(73115)
 for i,key in enumerate(stoneNames):pebble(key,i)
 stones=[]
 weather(stones)
 plant();verge();turf()
 print('Trees',len(trees),'Placements',sum(map(len,stock.values())))
 meta['stock']=dict(stock)
 for k,g in items.items():
  if g.items:
   name='@'+k if k in stock else k
   models[name]=quant(*g.collect())
   print(name,len(models[name][-1]),len(stock.get(k,[])))
 buf=bytearray();rows=[]
 for name,(pos,nor,rgb,tri) in models.items():
  assert len(pos)==len(nor)==len(rgb) and tri.max()<len(pos)
  rows.append([name,len(pos),len(tri)])
  for b in (pos,nor,rgb,tri):
   buf.extend(b.tobytes());buf.extend(bytes(-len(buf)%4))
 meta['models']=rows
 Path('bay.json').write_text(json.dumps(meta,separators=(',',':')))
 Path('world.bin').write_bytes(buf)
