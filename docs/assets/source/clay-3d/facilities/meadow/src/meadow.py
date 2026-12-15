from pathlib import Path
exec(Path(__file__).with_name('clay.py').read_text())
from math import tau,sqrt
D=layer('002 | Observation deck')
G=layer('003 | Grassland')
R=rnd.uniform
pick=rnd.choice
def ball(col,name,x,y,z,a,b,d,color,seg=10,rings=6,tilt=0,turn=0):
 vs=[(0,0,-d)]
 for j in range(1,rings):
  t=pi*(j/rings-.5)
  for i in range(seg):
   q=tau*i/seg
   vs.append((a*cos(q)*cos(t),b*sin(q)*cos(t),d*sin(t)))
 vs.append((0,0,d))
 fs=[]
 for i in range(seg):
  u=i+1;v=(i+1)%seg+1
  fs.append((0,u,v))
  for j in range(rings-2):
   fs.append((u,u+seg,v+seg,v));u+=seg;v+=seg
  fs.append((len(vs)-1,v,u))
 o=geo(col,name,vs,fs,color);o.location=(x,y,z);o.rotation_euler=(0,tilt,turn);return o
def rod(col,name,p,q,r,color,seg=12,edge=.008,k=2,end=None):
 a=Vector(p);b=Vector(q);axis=b-a
 vs=[(cos(j*tau/seg)*radius,sin(j*tau/seg)*radius,h) for h,radius in [(0,r),(axis.length,end or r)] for j in range(seg)]
 fs=[tuple(range(seg)),tuple(range(seg,2*seg))]+[(j,(j+1)%seg,(j+1)%seg+seg,j+seg) for j in range(seg)]
 o=geo(col,name,vs,fs,color,edge,k);o.location=a;o.rotation_euler=axis.to_track_quat('Z','Y').to_euler();return o
def plaque(col,name,x,y,z,w,d,h,cut,c,b):
 points=[(-w/2,-h/2+cut),(-w/2+cut,-h/2),(w/2-cut,-h/2),(w/2,-h/2+cut),(w/2,h/2-cut),(w/2-cut,h/2),(-w/2+cut,h/2),(-w/2,h/2-cut)]
 return solid(col,name,[(x+a,z+j) for a,j in points],y-d/2,y+d/2,c,b,3)
def deck():
 # Public edge is -Y.  Stair centre +.31, from 0.94 to 0.565.
 rail='d68038';cap='f8ae58';stile='e99742';toe='886047';gold='ffcf76'
 box(D,'Timber sill',0,0,.123,1.864,1.21,.274,'b9672e',.056,3)
 box(D,'Upper apron',0,0,.212,1.876,1.213,.093,'d47c34',.028,3)
 for i in range(13):
  x=(i-6)*.144
  box(D,'Deck plank',x,0,.273,.1435,1.21,.073,pick(['e59442','ed9b49','f3a354','efa152']),.0095,2)
 for i in range(3):
  h=.103+.069*i
  box(D,'Tread '+str(i+1),.31,-.769+.057*i,(h+.013)/2,1.038,.37-.114*i,h-.013,'d17934',.024)
  box(D,'Rounded nosing',.31,-.889+.114*i,h-.022,1.055,.141,.059,pick(['f3a650','efa156']),.021)
 def post(x,y,z=.3,top=.752):
  box(D,'Railing post',x,y,(z+top)*.5,.114,.116,top-z,stile,.017)
  box(D,'Burnished socket',x,y,z+.053,.133,.135,.11,toe,.017)
  box(D,'Post cap',x,y,top,.142,.143,.098,cap,.026,3)
  for side in [-1,1]:
   for a in [-.031,.031]:
    ball(D,'Pin',x+a,y+side*.067,z+.055,.012,.009,.012,'d4a377',7,4)
 for x,y in [(-.856,-.527),(-.856,.522),(.856,.522),(.856,-.527),(-.117,-.527),(.737,-.527),(0,.522)]:post(x,y)
 def guard(x0,y0,x1,y1,N):
  for z,e,c in [(.382,.061,rail),(.68,.085,'e78b3e')]:
   box(D,'Guardrail',(x0+x1)/2,(y0+y1)/2,z,(x1-x0) or .086,(y1-y0) or .086,e,c,.016)
  for j in range(1,N+1):
   t=j/(N+1)
   box(D,'Rounded spindle',x0+(x1-x0)*t,y0+(y1-y0)*t,.515,.064,.065,.258,stile,.019)
 for x in [-.856,.856]:guard(x,-.526,x,.522,5)
 guard(-.856,.522,0,.522,4);guard(0,.522,.856,.522,4);guard(-.856,-.527,-.117,-.527,3)
 for x in [-.117,.737]:
  post(x,-.879,.087,.531)
  for h in [.0,-.284]:
   solid(D,'Slant handrail',[(-.889,.424+h),(-.526,.639+h),(-.526,.73+h),(-.889,.515+h)],x-.043,x+.043,'eb9241',.017,axis=0)
  box(D,'Baluster',x,-.705,.41,.06,.061,.291,stile,.015)
 for x in [-.655,-.318]:
  box(D,'Sign bracket',x,-.587,.473,.082,.069,.339,'c16c31',.014)
 plaque(D,'Map frame',-.486,-.612,.621,.615,.067,.305,.069,'b75924',.015)
 plaque(D,'Sign rim',-.486,-.638,.621,.574,.048,.268,.058,'e28934',.013)
 plaque(D,'Blank sign',-.486,-.659,.621,.518,.028,.217,.044,'ffca6c',.012)
 # Single mounted pair of binoculars with double lip, smoked sapphire and glints
 def scope():
  steel='637f8e';iron='435969';bright='8ea8b5'
  rod(D,'Base',(0,0,.30),(0,0,.388),.133,steel,20,.015)
  rod(D,'Plinth',(0,0,.369),(0,0,.413),.078,bright,16,.01)
  rod(D,'Column',(0,0,.396),(0,0,.802),.053,steel,16,.007,end=.046)
  rod(D,'Swivel',(0,0,.742),(0,0,.813),.072,iron,14,.011)
  for side in [1,-1]:
   rod(D,'Wishbone',(side*.023,0,.784),(side*.181,0,.831),.024,steel)
   rod(D,'Wishbone',(side*.18,0,.817),(side*.194,0,.931),.025,steel)
   rod(D,'Tilt pin',(side*.168,0,.916),(side*.222,0,.916),.049,iron)
   rod(D,'Tilt pin end',(side*.218,0,.916),(side*.232,0,.916),.029,bright,12,.006)
  box(D,'Optics hood',0,.009,.921,.367,.183,.201,steel,.088,5)
  box(D,'Bezel',0,-.064,.92,.329,.073,.166,iron,.036,3)
  for x in [-.078,.078]:
   for sign in [-1,1]:
    rod(D,'Eyecup',(x,.067*sign,.92),(x,.122*sign,.92),.066,bright if sign>0 else '263f50',16,.01)
    rod(D,'Lens housing',(x,.121*sign,.92),(x,.133*sign,.92),.054,'193652',16,.005)
    ball(D,'Glass',x,.131*sign,.92,.044,.014,.044,'157ab0',16,8)
    ball(D,'Reflection',x-.012,.143*sign,.937,.012,.004,.012,'b5f9ff',9,5)
 start=len(parts);scope()
 move=Matrix.Translation((.581,.257,0))@Matrix.Rotation(.26,4,'Z')
 bpy.context.view_layer.update()
 for o in parts[start:]:o.matrix_world=move@o.matrix_world
deck()
def ranch():
 # Low front wall, double timber rails opposite. Three metre planting bed.
 buff='edb873';sand='f2c17c';ivory='ffda91';beech='d98032';ash='e99743';oak='b46029';honey='f3ac53';gold='ffc358'
 box(G,'Earth',0,0,.026,2.982,2.982,.139,'b77639',.051,3)
 grid=48;vs=[];fs=[]
 for j in range(grid+1):
  for i in range(grid+1):
   vs.append(((i/grid-.5)*2.936,(j/grid-.5)*2.936,.120))
   k=(grid+1)*j+i
   if i*j:fs.append((k-grid-2,k-grid-1,k,k-1))
 geo(G,'Bentgrass',vs,fs,'b5d442')
 def pin(x,y,h,sign=1,side=False):
  ball(G,'Brass peg',x+(.06*sign if side else 0),y+(0 if side else .06*sign),h,.012 if side else .026,.026 if side else .012,.026,'f8b041',9,5)
 for sign in [-1,1]:
  for j in [-1,1]:
   x=1.396*sign;y=1.396*j;z=.381 if j<0 else .575
   box(G,'Corner footing',x,y,.104,.265,.265,.232,buff,.033,3)
   box(G,'Sandstone upright',x,y,(z+.205)*.5,.219,.22,z-.205,sand,.025)
   box(G,'Sandstone cap',x,y,z+.014,.234,.234,.081,ivory,.023)
   box(G,'Stepped crown',x,y,z+.072,.177,.177,.054,sand,.018)
  for i in range(3):
   y=(i-1)*.919
   box(G,'Boundary stone',1.416*sign,y,.092,.167,.806,.202,pick([buff,sand]),.021)
   for z,c in [(.29,'da8537'),(.447,'ee9f4c')]:
    box(G,'Long return',1.415*sign,y,z,.069,.947,.077,c,.016)
  for y in [-.46,.46]:
   box(G,'Mortise',1.415*sign,y,.102,.195,.197,.214,buff,.023)
   box(G,'Cheek post',1.415*sign,y,.374,.128,.137,.371,beech,.019)
   for z in [.297,.464]:
    for j in [-1,1]:pin(1.415*sign,y,z,j,True)
 # Front
 for j in [-1,0,1]:
  x=j*.926
  box(G,'Dressed stone',x,-1.421,.089,.782,.167,.201,sand,.022)
  box(G,'Viewing rail',x,-1.421,.301,.944,.074,.067,'ea9440',.017)
 for x in [-.482,.482]:
  box(G,'Foot',x,-1.421,.099,.193,.193,.212,buff,.023)
  box(G,'Rail end',x,-1.421,.29,.135,.134,.226,ash,.018)
  for j in [-1,1]:pin(x,-1.421,.303,j)
 # timber entrance
 for j in range(3):
  x=-1.1+j*.53
  box(G,'Boundary stone',x,1.407,.094,.489,.161,.2,buff,.017)
  for z in [.326,.501]:box(G,'Back rail',x,1.408,z,.57,.079,.082,ash,.014)
 for x in [-.811,-.28]:
  box(G,'Mortise',x,1.409,.117,.186,.198,.197,sand,.022)
  box(G,'Hickory',x,1.41,.389,.13,.137,.439,beech,.018)
  for z in [.313,.503]:
   for j in [-1,1]:pin(x,1.41,z,j)
 cx=.759
 for s in [-1,1]:
  x=cx+s*.496
  box(G,'Gate base',x,1.338,.127,.289,.293,.269,'e7aa5c',.032,3)
  box(G,'Gate pillar',x,1.338,.496,.228,.226,.491,sand,.023)
  box(G,'Capital',x,1.338,.766,.291,.282,.112,ivory,.027,3)
  box(G,'Pillow crown',x,1.338,.839,.215,.206,.069,buff,.024)
  for j in range(4):
   dist=(j+.5)*.094;z=.728-.143*((j+.5)/4)**2
   pts=[(-.046,.102),(.046,.102),(.046,z-.009*(j+.5)),(-.046,z+.009*(j+.5))]
   solid(G,'Cedar leaf',[(cx+s*(dist+a+.003),h) for a,h in pts],1.302,1.387,[beech,'d97b28','c86a23','d87e32'][j],.009)
  arc=[(cx+s*(.004+i*.047),.75-.143*(i/8)**2) for i in range(9)]
  solid(G,'Bent cedar',arc+[(a,h-.066) for a,h in reversed(arc)],1.277,1.411,ash,.012)
  for z in [.247,.479]:
   for face in [1,-1]:
    x=cx+s*.286;y=1.34+.079*face
    box(G,'Bronze hinge',x,y,z,.237,.047,.077,'985426',.018)
    for t in [-.063,.069]:ball(G,'Brass stud',x+t,y+face*.028,z,.018,.012,.018,gold,8,5)
   rod(G,'Hinge pin',(cx+s*.367,1.234,z-.049),(cx+s*.367,1.234,z+.049),.029,'c58a39',10,.008)
ranch()
def plant(x,y,z,h,N=8,c='8fc434'):
 for i in range(N):
  a=tau*i/N+R(-.24,.24);length=h*R(.63,1.03);w=h*R(.069,.124)
  bend=length*(.26+.55*i/N)
  v=[];f=[]
  for t,m in [(0,.6),(.35,1),(.72,.64),(1,.022)]:
   for u,b in [(-1,0),(0,.51),(1,0),(0,-.51)]:
    s=bend*t*t+w*b;l=t*length*(1-.25*i/N)
    v.append((x+s*cos(a)-u*w*sin(a),y+s*sin(a)+u*w*cos(a),z+l))
  for k in range(0,12,4):
   for j in range(4):f.append((k+j,k+(j+1)%4,k+(j+1)%4+4,k+j+4))
  geo(G,'Meadow blade',v,f+[(0,1,2,3),(12,13,14,15)],pick([c,'a7cc39','83b82d','6d9d29']))
def flower(x,y,z,w,c):
 for j in range(5):
  a=tau*j/5
  ball(G,'Petal',x+w*.55*cos(a),y+w*.55*sin(a),z,w*.49,w*.357,w*.249,c,7,4,0,a)
 ball(G,'Sun drop',x,y,z+.009,w*.382,w*.382,w*.236,'ffc02f',8,4)
def meadow():
 # shallow spring
 x=.942;y=.61
 ball(G,'Pool rim',x,y,.111,.412,.386,.051,'48958b',32,10)
 ball(G,'Water',x,y,.126,.38,.362,.043,'35c2cc',32,12)
 ball(G,'Lagoon',x-.018,y-.003,.149,.314,.286,.023,'5fdfda',32,8)
 for i in range(15):
  a=tau*i/15
  ball(G,'River stone',x+.376*cos(a),y+.351*sin(a),.149,R(.059,.083),R(.075,.115),R(.045,.094),pick(['c0ae8b','b29a7a','b6ab96','e2c896','a08b72']),9,6,R(-.23,.22),a)
 for a,b,w in [(-.136,-.078,.075),(-.077,-.129,.037),(.128,.11,.059)]:
  ball(G,'Reflection',x+a,y+b,.171,w,.012,.004,'c1f9dc',12,4)
 for a,b,h in [(1.22,.845,.255),(.704,.917,.138),(1.219,.369,.157),(1.17,1.06,.278),(.081,1.176,.12),(-1.246,.57,.201),(-1.173,-.793,.164),(.896,-1.162,.119),(-.92,-1.208,.095),(1.221,-.324,.122),(-1.234,-.39,.123),(-.112,.97,.185)]:plant(a,b,.105,h)
 for i in range(6):
  a=1.064-i*.081
  ball(G,'Granite',a,1.441,.37,R(.092,.184),.114,R(.211,.391),'a69b88',8,5,R(-.36,.43))
 # Feed stand
 x=-.536;y=1.163
 for s in [-1,1]:
  for t in [-1,1]:
   box(G,'Leg',x+.219*s,y+.096*t,.189,.077,.073,.18,'aa5521',.012)
  box(G,'Rim',x,y+.136*s,.317,.626,.049,.124,'e68c32',.014)
  box(G,'Side',x+.29*s,y,.31,.043,.247,.12,'d87629',.012)
 box(G,'Basin',x,y,.262,.582,.267,.042,'8a4423',.01)
 for i in range(5):
  a=x+(i-2)*.102
  for sign in [-1,1]:
   ball(G,'Pumpkin',a,y+sign*.05,.361+R(-.009,.012),.054,.058,.057,pick(['ffa02d','ed6e1b','ed7c18','97bf37']),10,6)
  plant(a,y+.06,.374,R(.073,.118),5,'6eaf23')
 # Flowering shrub, small clumps against frame
 for i in range(19):
  t=tau*i/19;q=.142*sqrt(i/19)
  ball(G,'Boxwood',-1.097+q*cos(t),1.087+q*sin(t),.369-q*.809,.113,.117,.114,pick(['7eaa24','85bb2e','6b9925','9bc137']),9,5)
 for i in range(5):
  t=tau*i/5
  flower(-1.09+.151*cos(t),1.068+.154*sin(t),.381,.041,'ff8125')
 flower(-1.098,1.069,.48,.057,'ffb332')
 for x,y in [(-1.09,-.564),(.786,-1.031),(.116,1.065),(-1.202,.295)]:
  for i in range(3):
   t=tau*i/3;flower(x+.052*cos(t),y+.046*sin(t),.132,R(.024,.039),'fff7c6')
 for x,y in [(-1.103,.741),(-1.046,.688),(-1.227,-.119),(.179,1.102),(.262,1.032),(1.271,-.836),(.647,-1.231),(-.686,-1.221)]:
  ball(G,'Pebble',x,y,.124,R(.024,.052),.032,.027,pick(['cbb68a','eddb99','af9469']),8,4)
meadow()
for section,chunk in [('meadow',list(G.objects)),('lookout',list(D.objects))]:
 exec((src/'extract.py').read_text())
# Display the two modular assets in their working relation. Editable parts retained.
for col,origin in [(D,(.18,-2.16,0)),(G,(0,0,0))]:
 anchor=bpy.data.objects.new(col.name,None);col.objects.link(anchor);anchor.empty_display_size=.16
 for obj in list(col.objects):
  if obj!=anchor:obj.parent=anchor
 anchor.location=origin
def place(o,p,l):
 o.location=p;o.rotation_euler=(Vector(l)-o.location).to_track_quat('-Z','Y').to_euler()
for p,power,size,tint in [((-3,-4,6),510,4,(1,.894,.736)),((4,-.5,4),263,5,(.81,.887,1)),((-1,4,3.5),310,3,(1,.85,.69))]:
 ld=bpy.data.lights.new('Softbox','AREA');ld.energy=power;ld.shape='DISK';ld.size=size;ld.color=tint
 o=bpy.data.objects.new(ld.name,ld);stage.objects.link(o);place(o,p,(0,0,.15))
cd=bpy.data.cameras.new('Diorama');cd.type='ORTHO';cd.ortho_scale=5.52
o=bpy.data.objects.new(cd.name,cd);stage.objects.link(o);sc.camera=o;place(o,(4.55,-8.6,6.34),(0,-.65,.2))
sc.render.engine='CYCLES';sc.cycles.samples=20;sc.cycles.use_denoising=True;sc.render.film_transparent=True
sc.render.resolution_x=1600;sc.render.resolution_y=1250;sc.render.resolution_percentage=100
sc.world=bpy.data.worlds.new('Pearl');sc.world.color=(.34,.37,.41)
for screen in bpy.data.screens:
 for area in screen.areas:
  if area.type=='VIEW_3D':
   v=area.spaces.active;v.overlay.show_overlays=False;v.region_3d.view_perspective='CAMERA';v.shading.color_type='MATERIAL'
bpy.ops.wm.save_as_mainfile(filepath=str(root/'model'/'002-003-Meadow.blend'),compress=True)
