"""Crescent Bay fence. Author each reusable part at its tile-space joint in Blender."""
from pathlib import Path
exec(Path(__file__).resolve().with_name('clay.py').read_text())
from math import tau
segments={}
def start(label):
 global col,first
 col=layer(label);first=len(parts)
def done():
 segments[col.name]=parts[first:]
def rect(name,x,z,w,d,h,c,r=.017,y=0,k=2):
 return box(col,name,x,y,z,w,d,h,c,r,k)
def ring(name,arr,c,clip=.36,bev=.012,k=2,x=0,y=0):
 # Rounded, clipped corners and broad flat clay faces.
 vs=[];fs=[]
 for z,w in arr:
  a=w/2;b=a*(1-clip)
  vs.extend([(x+p,y+q,z) for p,q in [(a,b),(b,a),(-b,a),(-a,b),(-a,-b),(-b,-a),(b,-a),(a,-b)]])
 for j in range(1,len(arr)):
  for i in range(8):
   a=(j-1)*8+i;b=(j-1)*8+(i+1)%8;fs.append((a,b,b+8,a+8))
 fs.extend([tuple(range(7,-1,-1)),tuple(range(len(vs)-8,len(vs)))])
 return geo(col,name,vs,fs,c,bev,k)
def disk(name,x,y,z,r,h,c,m=10,up=False,rx=1):
 V=[];F=[]
 for i,(a,s) in enumerate([(-.55,.86),(0,1),(.63,.86),(1,.437)]):
  for j in range(m):
   u,v=r*s*cos(tau*j/m),r*s*sin(tau*j/m)
   V.append((x+u*rx,y+v,z+a*h) if up else (x+u*rx,y+a*h,z+v))
   if i:
    b=(i-1)*m+j;d=(i-1)*m+(j+1)%m;F.append((b,d,d+m,b+m))
 F.extend([tuple(range(m)),tuple(range(3*m,4*m))])
 return geo(col,name,V,F,c,soft=True)
def head(z,w,h,cut):
 ring('Tile roll',[(z,w*.943),(z+.026,w),(z+h*.37,w*.992),(z+h*.959,w*.364)],'e16a35',cut,.013)
 disk('Ridge button',0,0,z+h,w*.156,h*.197,'fb8541',16,True)
def boss(x,z,d):
 disk('Seat',x,0,z,.038,d+.005,'713617',10)
 for s in (-1,1):
  disk('Brass pin',x,s*(d+.006),z,.033,s*.019,'ffc14e',10)
def blade(x,y,h,tilt,r,c):
 p=Vector((x,y,0));v=Vector((tilt,.012,h));u=Vector((h,0,-tilt)).normalized()*r
 vs=[];fs=[]
 for j,(a,b) in enumerate([(0,.4),(.38,1),(.69,.72),(.95,.22),(1,.04)]):
  for i in range(6):
   vs.append(tuple(p+a*v+u*b*cos(i*tau/6)+Vector((tilt*a*a*.26,b*r*.55*sin(i*tau/6),0))))
   if j:
    b1=(j-1)*6+i;d=(j-1)*6+(i+1)%6;fs.append((b1,d,d+6,b1+6))
 fs.extend([tuple(range(6)),tuple(range(24,30))])
 geo(col,'Leaf',vs,fs,c,soft=True)
start('pier')
rect('Shoe',0,.039,.39,.37,.21,'e8a758',.028)
rect('Fillet',0,.174,.337,.328,.106,'ffc570',.018)
rect('Lower block',0,.313,.275,.277,.197,'edae60',.019)
rect('Upper block',0,.519,.275,.277,.222,'ffc478',.018)
rect('Neck',0,.647,.319,.31,.073,'ffce77',.017)
rect('Jade band',0,.725,.292,.284,.113,'27847c',.019)
head(.769,.389,.124,.158)
done()
start('corner')
for a,b,w,c,r in [(-.065,.135,.632,'f2ae5f',.028),(.117,.235,.54,'ffc775',.019),(.22,.73,.465,'f6b867',.023),(.71,.788,.518,'ffce78',.016),(.773,.904,.494,'247f76',.022)]:
 ring('Corner pier',[(a,w),(b,w)],c,.39,r)
head(.885,.612,.184,.479)
# A pressed shield and one three-toe print, facing diagonally out of the park.
shield=[(-.114,.602),(-.082,.62),(0,.637),(.082,.62),(.114,.602),(.114,.384),(.07,.345),(0,.306),(-.07,.345),(-.114,.384)]
for q,y,c in [(1.08,.242,'bf7632'),(.998,.249,'267970')]:
 solid(col,'Inset shield',[(x*q,.47+(z-.47)*q) for x,z in shield],-.221,-y,c,.009,2)
half=[(0,.116),(.014,.109),(.026,.074),(.024,.016),(.04,.039),(.071,.066),(.085,.063),(.091,.046),(.085,.019),(.049,-.055),(.021,-.087),(0,-.094)]
stamp=half+[(-x,z) for x,z in half[-2:0:-1]]
solid(col,'Crescent track',[(x,.468+z) for x,z in stamp],-.245,-.276,'ffbc34',.007,2)
done()
def beams(end=2,short=False):
 lo=.085;hi=end-.085
 for y,c in [(.307,'a85229'),(.559,'c36b34')]:
  rect('Cedar', (lo+hi)*.5,y,hi-lo,.135,.151,c,.026)
  for xx in [.30 if not short else .318,end-.30 if not short else .583]:
   for side in (-1,1):
    disk('Pin',xx,.067*side,y,.036,.023*side,'ffc047',9)
def curb(x,w,i):
 rect('Kerb',x,.044,w,.217,.196,['e6a451','f7b669','efaf5d'][i%3],.017)
start('span')
for i in range(3):curb(.168+(i+.5)*1.664/3,1.664/3,i)
beams()
done()
start('return')
# A scrolling haunch terminates both rails in the masonry of the gate.
beams(.875,True)
for i in range(2):curb(.19+(i+.5)*.214,.216,i)
rect('Landing',.741,.04,.366,.286,.204,'efa552',.023)
rect('Abutment collar',.744,.182,.349,.247,.096,'ffc069',.018)
solid(col,'Curved haunch',[(.582,.207),(.932,.207),(.932,.71),(.759,.71),(.751,.506),(.735,.435),(.709,.372),(.662,.324),(.582,.288)],-.11,.11,'f3b463',.016,2)
rect('Joint cap',.839,.714,.221,.258,.081,'ffca78',.018)
done()
start('sprig')
for x,y,h,t,r,c in [(-.054,0,.133,-.082,.03,'82a632'),(.024,-.017,.177,.042,.035,'91bd30'),(-.018,-.02,.19,-.028,.027,'587f24'),(.052,.002,.128,.084,.029,'648f24'),(-.01,-.04,.087,-.06,.022,'adc731')]:
 blade(x,y,h,t,r,c)
done()
start('daisies')
for x,y,z,r in [(-.055,0,.089,.037),(.054,.014,.139,.042)]:
 blade(x,y,z,0,.011,'699331')
 for i in range(5):disk('Petal',x+r*.69*cos(i*tau/5),y+r*.69*sin(i*tau/5),z,r*.575,.012,'ffde3b',6,True)
 disk('Heart',x,y,z+.011,r*.436,.012,'f49e16',7,True)
done()
for section,chunk in segments.items():
 exec((src/'extract.py').read_text())
