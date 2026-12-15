"""001 • Single-lane admission, designed in the public frontage plane, right X, up Z."""
import os,sys,math,bpy,bmesh,random
from pathlib import Path
from math import cos,sin,pi,radians as rad
from mathutils import Vector,Matrix
import numpy as np
src=Path(__file__).resolve().parent;os.chdir(src);root=src.parent
sys.path.insert(0,str(src))
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version=0
sc=bpy.context.scene
rnd=random.Random(72191)
def layer(name):
 c=bpy.data.collections.new(name);sc.collection.children.link(c);return c
wall=layer('01  |  Honey limestone')
bridge=layer('02  |  Passage · one lane')
booth=layer('03  |  Ticket window')
crown=layer('04  |  Footprint')
roof=layer('05  |  Fired tiles')
cupola=layer('06  |  Belfry')
rear=layer('07  |  Staff entrance')
stage=layer('08  |  Studio · hide for export')
parts=[];mats={}
def tone(hex):
 return [((int(hex[j:j+2],16)/255+.055)/1.055)**2.4 for j in (0,2,4)]
def mat(code):
 if code in mats:return mats[code]
 m=bpy.data.materials.new('Clay · '+code)
 m.use_nodes=True;tree=m.node_tree;nodes=tree.nodes;link=tree.links.new
 p=nodes.get('Principled BSDF')
 p.location=(350,160);nodes.get('Material Output').location=(700,160)
 color=tone(code)+[1];m.diffuse_color=color;p.inputs['Base Color'].default_value=color
 p.inputs['Roughness'].default_value=.542
 p.inputs['Specular IOR Level'].default_value=.368
 coord=nodes.new('ShaderNodeTexCoord');coord.location=(-1040,20)
 def grain(freq,h):
  n=nodes.new('ShaderNodeTexNoise');n.location=(-770,h);n.inputs['Scale'].default_value=freq
  n.inputs['Detail'].default_value=3.1;n.inputs['Roughness'].default_value=.69
  link(coord.outputs['Object'],n.inputs['Vector'])
  return n.outputs['Fac']
 fine=grain(33,-160);soft=grain(5.25,220)
 def bump(f,strength,width,x,y):
  b=nodes.new('ShaderNodeBump');b.location=(x,y);b.inputs['Strength'].default_value=strength
  b.inputs['Distance'].default_value=width;link(f,b.inputs['Height']);return b
 lo=bump(soft,.42,.044,-420,-50);hi=bump(fine,.55,.013,-150,-155)
 link(lo.outputs[0],hi.inputs['Normal']);link(hi.outputs[0],p.inputs['Normal'])
 mix=nodes.new('ShaderNodeMixRGB');mix.location=(30,320);link(soft,mix.inputs[0])
 mix.inputs[1].default_value=[v*.798 for v in color[:3]]+[1];mix.inputs[2].default_value=[v*1.201 for v in color[:3]]+[1]
 link(mix.outputs[0],p.inputs['Base Color'])
 mats[code]=m
 return m
def bevel(o,r,k=2,soft=False):
 if r:
  b=o.modifiers.new('Rolled edges','BEVEL')
  b.width=r;b.segments=k;b.limit_method='ANGLE';b.angle_limit=.39;b.use_clamp_overlap=False
  b.harden_normals=True;b.miter_outer='MITER_ARC'
  if not soft:
   n=o.modifiers.new('Broad faces','WEIGHTED_NORMAL');n.keep_sharp=True;n.weight=45
 return o
def geo(col,name,vs,fs,color,r=0,k=2,soft=False):
 me=bpy.data.meshes.new(name)
 me.from_pydata(vs,[],fs);me.update()
 bm=bmesh.new();bm.from_mesh(me);bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces));bm.to_mesh(me);bm.free()
 for f in me.polygons:f.use_smooth=True
 obj=bpy.data.objects.new(name,me);col.objects.link(obj);me.materials.append(mat(color))
 if col!=stage:parts.append(obj)
 return bevel(obj,r,k,soft)
def solid(col,name,points,y0,y1,color,r=.03,k=2,axis=1):
 def v(a,b,h):
  return (a,h,b) if axis==1 else (h,a,b) if axis==0 else (a,b,h)
 n=len(points)
 return geo(col,name,[v(x,z,y) for y in [y0,y1] for x,z in points],
    [tuple(range(n)),tuple(reversed(range(n,n*2)))]+[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)],color,r,k)
def box(col,name,x,y,z,w,d,h,c,r=.04,k=2):
 return solid(col,name,[(x-w/2,z-h/2),(x+w/2,z-h/2),(x+w/2,z+h/2),(x-w/2,z+h/2)],y-d/2,y+d/2,c,min(w*.465,h*.465,d*.465,r),k)
def arc(x,z,w,h,a=0,b=180,n=32):
 return [(x+w*cos(rad(a+(b-a)*i/n)),z+h*sin(rad(a+(b-a)*i/n))) for i in range(n+1)]
def band(col,name,x,z,wi,hi,wo,ho,y0,y1,c,r=.018,a=0,b=180,n=32,k=2):
 return solid(col,name,arc(x,z,wo,ho,a,b,n)+arc(x,z,wi,hi,b,a,n),y0,y1,c,r,k)
def lathe(col,name,x,y,profile,c,n=32,phase=0,r=0,k=2,flute=0):
 vs=[];fs=[]
 for z,w in profile:
  for i in range(n):
   a=phase+2*pi*i/n;d=w*(1+flute*cos(8*a))
   vs.append((x+d*cos(a),y+d*sin(a),z))
 for j in range(len(profile)-1):
  for i in range(n):
   a=j*n+i;b=j*n+(i+1)%n;fs.append((a,b,b+n,a+n))
 tail=len(vs)-n
 fs.extend([tuple(reversed(range(n))),tuple(range(tail,tail+n))])
 return geo(col,name,vs,fs,c,r,k,soft=n>12)
def rod(col,name,a,b,r,c,n=10):
 d=Vector(b)-Vector(a);u=d.normalized();s=u.orthogonal().normalized()*r;t=u.cross(s)
 vs=[tuple(Vector(p)+s*cos(i*2*pi/n)+t*sin(i*2*pi/n)) for p in [a,b] for i in range(n)]
 fs=[tuple(range(n)),tuple(range(n,2*n))]+[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]
 return geo(col,name,vs,fs,c,.008,1,True)
def cut(obj,tool):
 b=obj.modifiers.new('Impression','BOOLEAN');b.operation='DIFFERENCE';b.solver='EXACT';b.object=tool
 bpy.context.view_layer.objects.active=obj
 bpy.ops.object.modifier_apply(modifier=b.name)
 parts.remove(tool);bpy.data.objects.remove(tool,do_unlink=True)
def between(x1,x2):return ((x1+x2)/2,x2-x1)
def row(col,label,x1,x2,z1,z2,d,c,r=.04,y=0,k=2):
 x,w=between(x1,x2);z,h=between(z1,z2);return box(col,label,x,y,z,w,d,h,c,r,k)
sand='f6c481';ochre='edac63';gold='ffc06c';cream='ffd594';shade='b26837'
jade='617e76';green='4b7367';bronze='d29042';burnt='b65a2c'
body=['f3ba72','f1b674','f7c182','efb578','f6bf7c','f2b571']
A=1.39;H=3.39;W=2.62;R=2.29;B=-3.565
# Thick sandstone piers and alternating courses at either end.
for x1,x2 in [(-5.93,A-W),(A+W,5.93)]:
 row(wall,'Foundation',x1-.16,x2+.16,0,.48,4.14,'d79c5d',.092,k=3)
 row(wall,'Heel',x1-.064,x2+.064,.435,1.17,3.90,'e9aa69',.052)
 row(wall,'High plinth',x1-.132,x2+.132,.733,1.075,4.026,gold,.061,k=3)
 row(wall,'Sloped reveal',x1-.027,x2+.027,1.04,1.53,3.85,'f1b773',.052)
for a,b in [(-5.96,-5.075),(-2.066,A-W),(A+W,5.96)]:
 row(wall,'Foot',a-.125,b+.125,.001,.49,4.328,'efb372',.097,k=3)
 row(wall,'Abacus',a-.072,b+.072,.74,1.089,4.085,'f8b861',.069,k=3)
for a,b in [(-5.075,-2.07),(-2.07,A-W),(A+W,4.997)]:
 row(wall,'Stone wall',a,b,1.1,H+.06,3.702,sand,.032)
row(wall,'Box office',-5.075,-2.07,H-.06,6.32,3.708,'f6c17d',.035)
for side in (-1,1):
 x1,x2=(-5.96,-5.064) if side<0 else (4.98,5.96)
 for i,(lo,hi) in enumerate(zip([1.06,1.52,2.73,3.89,5.01],[1.52,2.73,3.89,5.01,6.305])):
  cuts=[-1.907,1.907] if not i else [-1.907,-.83,1.08,1.907] if i%2==0 else [-1.907,.38,1.907]
  for y0,y1 in zip(cuts,cuts[1:]):
   row(wall,'Corner ashlar',x1,x2,lo,hi,y1-y0,rnd.choice(body),.036,(y0+y1)/2)
# Passage with a continuous vaulted intrados; neither the sill nor the crown spans the lane below.
solid(bridge,'Barrel vault',[(A-W,H)]+arc(A,H,W,R,180,0,44)[1:]+[(4.99,H),(4.99,6.42),(-2.07,6.42),(-2.07,H)],-1.84,1.84,'efb777',.024)
for side in (-1,1):
 x=A+side*(W+.428)
 box(bridge,'Jamb',x,0,2.155,.843,3.874,2.2,'fac585',.057,3)
 box(bridge,'Impost',x,0,3.235,1.022,4.096,.387,gold,.065,3)
 box(bridge,'Collar',x,0,1.15,.912,3.997,.143,cream,.038)
# Arch bands, individually cut voussoirs and verdigris spandrels on each elevation.
for sign in (-1,1):
 def face(a,b):return (sign*a,sign*b)
 def front(x,z,w,h,dep,d,c,r=.028,col=bridge,name='Fillet'):
  return box(col,name,x,sign*dep,z,w,d,h,c,r)
 for side in (-1,1):
  xx=A+side*3.45
  points=[(xx,4.43),(xx,6.144),(A+side*1.66,6.144)]
  points+= [(A+side*(x-A),z) for x,z in arc(A,H,3.61,3.205,58,19,12)]
  solid(bridge,'Sage inset',points,*face(1.836,1.87),jade,.009,1)
  front(A+side*3.52,5.38,.141,1.82,1.882,.093,sand)
  front(A+side*2.44,6.166,2.14,.123,1.89,.09,sand)
 band(bridge,'Inner ochre lining',A,H,2.583,2.26,2.766,2.466,*face(1.755,1.952),'cd813d',.029,n=44)
 band(bridge,'Oxidised copper',A,H,2.718,2.422,3.053,2.757,*face(1.817,1.93),jade,.019,n=44)
 band(bridge,'Bedding course',A,H,3.015,2.735,3.44,3.16,*face(1.818,1.954),'c87c3c',.019,n=44)
 for i in range(11):
  a=i*180/11;b=(i+1)*180/11
  band(bridge,'Arch block %02d'%(i+1),A,H,3.011,2.713,3.476,3.183,*face(1.869,2.029+rnd.uniform(-.012,.012)),rnd.choice([gold,'ffbd69','f5b164','fabb70']),.028,a+.027,b-.027,5)
# Perimeter frieze
for z,h,d,w,c in [(6.34,.215,4.018,12.018,gold),(6.632,.426,3.792,11.82,'deb072'),(6.91,.155,3.984,11.99,'ffd08b'),(7.117,.362,3.855,11.832,'ae622f'),(7.337,.105,4.272,12.34,'c87634'),(7.485,.242,4.514,12.505,'fdb557')]:
 box(roof,'Cornice',0,0,z,w,d,h,c,.045)
for sign in (-1,1):
 for u,v in [(-5.853,-5.139),(-4.965,-2.236),(-2.074,4.87),(5.08,5.85)]:
  row(roof,'Frieze inlay',u,v,6.459,6.825,.068,jade,.024,1.903*sign)
 box(roof,'Return inlay',sign*5.902,0,6.635,.062,3.539,.356,jade,.022)
 for i in range(18):
  x=-5.739+i*.675
  if sign<0 and x<-4.066:continue
  o=solid(roof,'Dentil',[(sign*y,z) for y,z in [(1.87,6.992),(2.045,6.992),(2.197,7.232),(2.197,7.335),(1.87,7.335)]],x-.15,x+.15,'e79348',.034,2,0)
 for j in range(6):
  y=-1.651+j*.66
  box(roof,'Dentil return',sign*6.005,y,7.155,.311,.285,.341,'e99a49',.045)
# Cashier's window with an inset fanlight and a solid knee wall.
def arched(x,z,r,base,h=None):
 return [(x-r,base),(x+r,base)]+arc(x,z,r,h or r,0,180,26)
J=3.89
solid(booth,'Glass · shadow',arched(B,J,1.228,2.425),-1.846,-1.933,'273f39',.023)
solid(booth,'Sage glass',arched(B,J,1.084,2.482),-1.92,-1.95,'405948',.009)
for ri,ro,y,d,c in [(1.065,1.254,2.015,1.879,'bc8c40'),(1.208,1.502,2.128,1.833,gold)]:
 band(booth,'Window archivolt',B,J,ri,ri,ro,ro,-d,-y,c,.032,n=32,k=3)
 for i in [-1,1]:
  box(booth,'Reveal',B+i*(ri+ro)/2,-(y+d)/2,(2.403+J)/2,ro-ri,y-d,J-2.396,c,.031,3)
brass='ddb05a'
for h in [J,2.535]:box(booth,'Transom',B,-1.988,h,2.168,.078,.095,brass,.029)
for i in [-1,1]:
 box(booth,'Mullion',B+i*.42,-1.999,3.18,.092,.091,1.448,brass,.032)
band(booth,'Sunrise',B,J,.379,.379,.466,.474,-1.952,-2.046,brass,.018,n=24)
for a in (45,90,135):
 rod(booth,'Sunbeam',(B+cos(rad(a))*.45,-1.995,J+sin(rad(a))*.45),(B+cos(rad(a))*1.082,-1.995,J+sin(rad(a))*1.082),.048,brass)
box(booth,'Counter',B,-2.097,2.321,3.106,.731,.28,'d77b39',.092,4)
box(booth,'Counter moulding',B,-2.019,2.129,2.954,.586,.147,'ad5728',.046)
for i in [-1,1]:
 x=B+i*1.002
 solid(booth,'Carved corbel',[(-1.82,2.109),(-2.264,2.109),(-2.26,1.951),(-2.105,1.77),(-2.066,1.419),(-1.82,1.419)],x-.212,x+.212,'cd7236',.051,3,0)
# North service door and the side air vent
box(rear,'Door shade',B,1.864,2.347,1.781,.12,4.058,'844327',.049)
for s in (-1,1):
 box(rear,'Door upright',B+s*.789,1.921,2.31,.249,.265,3.934,gold,.052,3)
 box(rear,'Plinth return',B+s*1.235,1.984,.906,.711,.195,.341,gold,.035)
for i in range(4):box(rear,'Sage boards',B+(i-1.5)*.331,1.962,2.322,.328,.131,3.709,['637e68','607b68','66836d','647d66'][i],.016)
box(rear,'Door head',B,1.923,4.271,1.82,.258,.258,gold,.069,3)
box(rear,'Staff threshold',B,2.026,.22,1.795,.441,.44,'efac62',.06)
rod(rear,'Latch',(B+.447,2.006,2.133),(B+.447,2.139,2.133),.081,'85482d')
lathe(rear,'Honey knob',B+.447,2.155,[(2.133+.136*sin(rad(i)),.136*cos(rad(i))) for i in range(-87,88, 29)],'ffaa36',16)
box(rear,'Vent frame',-5.971,.463,4.866,.178,1.284,.81,ochre,.045)
box(rear,'Vent shadow',-6.051,.463,4.866,.052,1.053,.591,'7b4120',.025)
for j in range(3):box(rear,'Louvre',-6.119,.463,4.665+.19*j,.182,1.025,.094,'edad5f',.026)
# Front keystone, separate rim and a real recessed tridactyl print.
def seal(s):
 return [(A+x*s,6.352+z*s) for x,z in [(-1.003,.132),(-.72,.319),(-.44,.46),(-.212,.521),(0,.543),(.212,.521),(.44,.46),(.72,.319),(1.003,.132),(.716,-.675),(.32,-.624),(.223,-.678),(-.223,-.678),(-.32,-.624),(-.716,-.675)]]
solid(crown,'Keystone',seal(1),-1.97,-2.221,'f9b96b',.049,3)
solid(crown,'Impression bed',seal(.887),-2.172,-2.249,'bb6a30',.02)
tablet=solid(crown,'Stamped limestone',seal(.874),-2.239,-2.321,'ffd089',0)
half=[(0,.32),(.031,.314),(.071,.222),(.117,.104),(.12,-.077),(.143,-.128),(.164,-.13),(.259,-.009),(.389,.098),(.432,.111),(.427,.044),(.377,-.093),(.288,-.227),(.238,-.327),(.209,-.406),(.14,-.468),(.071,-.482)]
stamp=[(A+x,z+6.34) for x,z in half+[ (0,-.486)]+[(-x,z) for x,z in half[:0:-1]]]
die=solid(crown,'Die',stamp,-2.225,-2.471,'b16a3f',0)
cut(tablet,die);bevel(tablet,.014,3)
# Low gabled roof, rows of gently arched tegulae; their free edges remain hollow.
for i in [-1,1]:
 solid(roof,'Gable',[(-2.115,7.573),(2.115,7.573),(0,8.816)],i*5.82,i*5.999,'f1b56e',.026,2,0)
 for j in (-1,1):
  solid(roof,'Barge board',[(0,8.759),(2.115*j,7.495),(2.248*j,7.625),(0,8.993)],5.886*i,6.152*i,'d98a47',.035,2,0)
palette=['a85634','bb5730','9f5130','793e31','944a2e','b75c37','8d482e','bb6846','a65537','c65d34','763f30']
def tile(x,y,z,w,l,h,side,pitch,c,name='Pan tile',drift=0):
 pts=[]
 for j in range(9):
  a=rad(82-164*j/8);pts.append((sin(a)*w*.5,cos(a)*h))
 pts+= [(sin(rad(a))*(w*.5-.037),cos(rad(a))*(h-.034)-.088) for a in range(-82,83,  164//4)]
 vs=[];n=len(pts)
 for k in (0,1):
  for i,(u,v) in enumerate(pts):
   t=k*l+(0 if k==0 else drift*u)
   vs.append((x+u*(.878+.122*k),side*(y+t),z+v-t*pitch))
 fs=[tuple(range(n)),tuple(range(n,2*n))]+[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]
 # round the exposed lip and preserve the shallow arch
 return geo(roof,name,vs,fs,c,.016,1)
for sign in (-1,1):
 solid(roof,'Tile bedding',[(sign*y,z) for y,z in [(0,8.72),(2.231,7.457),(2.232,7.604),(0,8.938)]],-6.185,6.185,'8b4225',.029,2,0)
 for k in range(4):
  for i in range(21):
   if sign<0 and k>=2 and i<3:continue
   x=(i-10)*.58+rnd.uniform(-.008,.008)
   y=k*.553-.059
   z=8.925-.579*y+rnd.uniform(-.012,.012)
   tile(x,y,z,.598,.674+rnd.uniform(-.011,.011),rnd.uniform(.135,.165),sign,.524,rnd.choice(palette),drift=rnd.uniform(-.04,.04))
# Ridge rolls with rounded ends and slight overlap
for j in range(16):
 x=-6.281+j*.779
 pro=arc(0,8.934,.274,.232,0,180,14)+[(-.265,8.857),(0,8.744),(.265,8.857)]
 solid(roof,'Ridge cap',pro,x,x+.809,rnd.choice(['af5236','be5a33','b35632','ba613e']),.041,2,0)
# Small octagonal copper lantern with two levels of arched recesses.
CX=-5.194;CY=-1.416
def octo(name,z,h,a,c,r=.037):
 return lathe(cupola,name,CX,CY,[(z,a/cos(pi/8)),(z+h,a/cos(pi/8))],c,8,pi/8,r,3)
for floor in [6.043,7.182]:
 block=octo('Lantern',floor,.988,.955,'f6be79',0)
 for a in [-pi*3/4,-pi/2,-pi/4,pi,0]:
  if floor<7 and cos(a)>.9:continue
  def patch(name,dep,far,w,h,shade):
   p=solid(cupola,name,arched(0,floor+.535,w,floor+.21,h),-dep,-far,shade,0)
   p.rotation_euler.z=a+pi/2;p.location=(CX,CY,0);return p
  die=patch('Window punch',.78,1.2,.183,.212,'915439')
  cut(block,die)
  win=patch('Recessed sage window',.794,.844,.183,.212,'526d60')
 bevel(block,.024,2)
for z,h,a,c in [(5.861,.185,.934,'cc8045'),(5.943,.257,1.034,gold),(7.003,.193,.963,'d68d46'),(7.127,.274,1.067,gold),(8.117,.194,.943,'d99047'),(8.238,.217,1.049,'ffbd6a')]:
 octo('Lantern string',z,h,a,c,.057)
lathe(cupola,'Ribbed cupola',CX,CY,[(8.406,.962),(8.474,.974),(8.551,.965),(8.684,.912),(8.809,.814),(8.924,.689),(9.046,.519),(9.163,.364),(9.272,.295)],'ac4f2e',48,0,0,2,.025)
for i in range(8):
 a=i*pi/4
 pts=[(CX+w*cos(a),CY+w*sin(a),z) for z,w in [(8.444,.977),(8.555,.987),(8.684,.938),(8.809,.835),(8.924,.702),(9.046,.523),(9.163,.369),(9.23,.312)]]
 for A0,A1 in zip(pts,pts[1:]):rod(cupola,'Fold',A0,A1,.021,'cc693a',7)
lathe(cupola,'Copper socle',CX,CY,[(9.174,.321),(9.199,.363),(9.237,.398),(9.307,.405),(9.375,.37),(9.406,.289),(9.538,.207),(9.591,.134)],'b7572d',32)
lathe(cupola,'Finial',CX,CY,[(9.742+.228*sin(rad(i)),.228*cos(rad(i))) for i in range(-88,89,11)],'ce6132',24)
# The lantern goes through both roof slopes and the deep projecting soffit.
carver=solid(stage,'Pocket · non-rendering',[(-6.91,-2.81),(-4.285,-2.81),(-4.285,-.992),(-4.726,-.507),(-5.602,-.507),(-6.125,-.996),(-6.91,-.996)],5.982,9.718,'ffd594',0,2,2)
carver.hide_render=True;carver.display_type='WIRE';carver.hide_set(True)
for o in list(roof.objects):
 pts=[v.co for v in o.data.vertices]
 if min(v.x for v in pts)>-4.29 or min(v.y for v in pts)>-.51:continue
 if max(v.x for v in pts)<-4.305 and max(v.y for v in pts)<-1.029:
  parts.remove(o);bpy.data.objects.remove(o,do_unlink=True);continue
 cutout=o.modifiers.new('Lantern rebate','BOOLEAN');cutout.operation='DIFFERENCE';cutout.solver='EXACT';cutout.object=carver
exec((src/'finish.py').read_text())
