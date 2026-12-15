import bpy, math, sys, os
from math import pi,sin,cos,radians as rad,exp,atan2,acos
from mathutils import Vector, Matrix, Quaternion
from pathlib import Path
import numpy as np
from time import monotonic
start=monotonic()
HERE=Path(__file__).parent.resolve()
OUT=HERE.parent
def log(*a): print(round(monotonic()-start,2), *a,flush=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version=0
sc=bpy.context.scene
def coll(n):
 c=bpy.data.collections.new(n); sc.collection.children.link(c); return c
mdl=coll('01   /   PARA     •     Clay')
studio=coll('03   /   Studio')
ctl=coll('02   /   Pose')
def color(h):
 if type(h)!=str: return np.array(h)
 u=np.array([int(h[i:i+2],16)/255 for i in (0,2,4)])
 return np.where(u<=.04045,u/12.92,((u+.055)/1.055)**2.4)
def paint(name,h,rough=.68,clay=False,vertex=False):
 m=bpy.data.materials.new(name);m.use_nodes=True
 m.diffuse_color=(*color(h),1); nt=m.node_tree; link=nt.links.new
 bs=nt.nodes.get('Principled BSDF');bs.inputs['Base Color'].default_value=(*color(h),1)
 bs.inputs['Roughness'].default_value=rough;bs.inputs['Specular IOR Level'].default_value=.32 if clay else .35
 def node(t,x,y):
  o=nt.nodes.new('ShaderNode'+t);o.location=(x,y);return o
 if vertex:
  a=node('VertexColor',-370,330);a.layer_name='Pigment';link(a.outputs[0],bs.inputs[0])
 if clay:
  tex=node('TexCoord',-1100,-110)
  n=node('TexNoise',-865,-110);n.inputs['Scale'].default_value=155;n.inputs['Detail'].default_value=3.2;n.inputs['Roughness'].default_value=.67
  link(tex.outputs['Generated'],n.inputs['Vector'])
  b=node('Bump',-350,-130);b.inputs['Strength'].default_value=.29;b.inputs['Distance'].default_value=.037
  link(n.outputs['Fac'],b.inputs['Height']);link(b.outputs['Normal'],bs.inputs['Normal'])
  w=node('TexNoise',-855,-490);w.inputs['Scale'].default_value=31;w.inputs['Detail'].default_value=2.5;link(tex.outputs['Generated'],w.inputs['Vector'])
  f=node('Bump',-590,-440);f.inputs['Strength'].default_value=.23;f.inputs['Distance'].default_value=.06
  link(w.outputs['Fac'],f.inputs['Height']);link(f.outputs[0],b.inputs['Normal'])
 return m
skin=paint('01   Lemongrass  /  clay','ABBF48',.74,True,True)
brow=paint('02   Moss  /  clay','656222',.78,True)
nail=paint('03   Almond  /  clay','FFE0AE',.42,True)
lip=paint('04   Raw umber','582314',.86)
cream=paint('05   Porcelain','FFF3DC',.33)
outline=paint('06   Espresso','361A13',.52)
pupil=paint('07   Velvet','221119',.24)
iris=paint('08   Honey','EB8D1C',.29)
glint=paint('09   Light','FFFFFF',.28)
glint.node_tree.nodes.get('Principled BSDF').inputs['Emission Color'].default_value=(1,1,1,1)
glint.node_tree.nodes.get('Principled BSDF').inputs['Emission Strength'].default_value=.72
gold=paint('10   Marigold  /  clay','FFBD33',.69,True)
leaf=paint('11   Citron  /  clay','ADC03E',.77,True)
ochre=paint('12   Butter  /  clay','F2AD30',.7,True)
tongue=paint('13   Hibiscus','DB6155',.58)
S=[(-1,'R'),(1,'L')]
def step(a,b,x):
 t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
def mix(a,b,w):
 a=color(a);b=color(b);w=np.asarray(w)[...,None]
 return a+(b-a)*w
def tint(o,cols):
 d=o.data.color_attributes.new(name='Pigment',type='FLOAT_COLOR',domain='POINT')
 d.data.foreach_set('color',np.column_stack((cols,np.ones(len(cols)))).astype('f').ravel())
 o.data.color_attributes.active_color=d
def pts(o):
 a=np.empty(len(o.data.vertices)*3,dtype='f');o.data.vertices.foreach_get('co',a);return a.reshape(-1,3)
def mesh(n,v,f,m):
 d=bpy.data.meshes.new(n);d.from_pydata(v,[],f);d.update()
 o=bpy.data.objects.new(n,d);mdl.objects.link(o);d.materials.append(m)
 d.polygons.foreach_set('use_smooth',np.ones(len(f),bool))
 return o
def spline(controls,sub=6):
 c=np.array(controls,dtype=float);p=np.vstack([2*c[0]-c[1],c,2*c[-1]-c[-2]])
 t=np.arange(sub)[:,None]/sub
 return np.vstack([.5*(2*b+(-a+d)*t+(2*a-5*b+4*d-e)*t**2+(-a+3*b-3*d+e)*t**3) for a,b,d,e in zip(p,p[1:],p[2:],p[3:])]+[c[-1:]])
def rings(n,arr,m):
 k=len(arr);l=len(arr[0]);v=np.array(arr).reshape(-1,3)
 faces=[(a+j,a+(j+1)%l,a+l+(j+1)%l,a+l+j) for a in range(0,(k-1)*l,l) for j in range(l)]
 faces+=[tuple(reversed(range(l))),tuple(range((k-1)*l,k*l))]
 return mesh(n,v.tolist(),faces,m)
def sp(v,p):return np.sign(v)*np.abs(v)**p
def tube(n,c,m=skin,ax='auto',count=32,sub=5,power=1):
 # x,y,z, radius along primary section axis, radius along second axis
 a=spline(c,sub);theta=np.arange(count)[:,None]*2*pi/count;arr=[]
 for j,row in enumerate(a):
  pt=row[:3];r=row[3];h=row[4] if len(row)>4 else r
  t=a[min(len(a)-1,j+1),:3]-a[max(0,j-1),:3]
  if ax=='x':t=np.array([1.,0,0])
  if ax=='z':t=np.array([0.,0,1.])
  t=t/np.linalg.norm(t)
  e=np.cross(t,[0,1,0] if ax!='y' else [1,0,0]);e=e/np.linalg.norm(e);d=np.cross(e,t)
  arr.append(pt+sp(np.cos(theta),power)*max(.001,r)*d+sp(np.sin(theta),power)*max(.001,h)*e)
 return rings(n,arr,m)
def ball(n,c,r,m=skin,rot=None,p=1,count=32):
 a=np.arange(count)[:,None]*2*pi/count;arr=[]
 for e in np.linspace(-pi*.499,pi*.499,int(count/2)+1):
  v=np.hstack([sp(np.cos(a),p)*cos(e)**p,sp(np.sin(a),p)*cos(e)**p,np.full_like(a,sp(sin(e),p))])*np.array(r)
  arr.append(v@(np.array(rot).T if rot is not None else np.eye(3))+np.array(c))
 return rings(n,arr,m)
def active(o):
 bpy.ops.object.select_all(action='DESELECT');o.select_set(True);bpy.context.view_layer.objects.active=o
def fuse(name,objects,voxel,it=9):
 o=objects[0];active(o)
 for b in objects:b.select_set(True)
 bpy.ops.object.join();o.name=name;o.data.name=name
 o.data.remesh_voxel_size=voxel;o.data.use_remesh_preserve_volume=False
 bpy.ops.object.voxel_remesh()
 mod=o.modifiers.new('Polish','SMOOTH');mod.iterations=it;mod.factor=.81
 bpy.ops.object.modifier_apply(modifier=mod.name)
 o.data.polygons.foreach_set('use_smooth',np.ones(len(o.data.polygons),bool));return o
def band(x,z):
 # Two tapering sweeps continue from rump across thigh
 u=(x+1.68)/3.42;v=(x+.58)/2.74
 def swoop(t,base,amp,tilt,thick):
  w=np.clip(t,0,1)
  mid=base+amp*(1-(1-w)**.56)+tilt*w+1.75*(1-w)*w
  return step(.038,-.03,np.abs(z-mid)-thick*np.maximum(0,np.sin(w*pi))**.70)*step(0,.04,t)*step(1,.96,t)
 # hand-shaped arcs
 def arc(t,y0,y1,bend,width):
  w=np.clip(t,0,1);q=np.sqrt(w)
  mid=y0+(y1-y0)*q+bend*q*(1-q)
  return step(.036,-.036,abs(z-mid)-width*np.maximum(0,np.sin(q*pi))**.80)*step(-.004,.01,t)*step(1.01,.99,t)
 return np.maximum(arc(u,3.25,4.70,2.05,.237),arc(v,3.07,4.30,1.57,.245))
def basegreen(x,y,z):
 return mix('95983D','A7AF48',step(2.4,5.4,z)*.94)
def mottled(c,x,y,z):
 f=np.sin(x*8+np.sin(7*y))*np.sin(9*z+y*6)*.018+.011*np.sin(y*23+z*31)*np.cos(x*27)
 return c*(1+f[:,None])
def striped(c,x,y,z):
 return mix(c,'5C7626',band(x,z)*step(.27,.74,abs(y)))
deforms={}
def bind(o,weights):
 deforms[o]=weights;return o
def chain(names,values,gates):
 weights={};remain=1.
 for name,(a,b) in zip(names,gates):
  f=step(a,b,values);weights[name]=remain*(1-f);remain=remain*f
 weights[names[-1]]=remain;return weights
def torso(x,y,z):
 tail=step(-.73,-1.91,x)
 a=chain(['Tail.01','Tail.02','Tail.03','Tail.04'],-x,[(1.72,2.96),(2.72,3.92),(3.67,4.64)])
 upper=step(-.15,1.87,x)
 neck=step(3.62,4.684,z)*step(1.427,1.749,x)
 skull=step(4.82,5.66,z)
 return {**{n:v*tail for n,v in a.items()},'Hips':(1-tail)*(1-upper)*(1-neck),'Spine':upper*(1-neck),'Neck':neck*(1-skull),'Head':neck*skull}
trunk=tube('Torso',[(x,0,z,w,h) for x,z,w,h in [
 (-5.40,2.21,.01,.01),(-5.32,2.22,.135,.105),(-5.02,2.18,.205,.17),(-4.50,2.19,.28,.246),(-3.76,2.32,.41,.38),(-3,2.565,.665,.535),(-2.36,2.89,.86,.746),(-1.77,3.238,1.075,.99),(-1.22,3.53,1.24,1.27),(-.56,3.722,1.36,1.505),(.14,3.79,1.355,1.60),(.77,3.80,1.255,1.524),(1.39,3.796,1.104,1.284),(1.9,3.76,.88,.948),(2.26,3.77,.56,.585),(2.47,3.85,.08,.085)]],ax='x',count=60)
neck=tube('Throat',[(x,0,z,w,h) for x,z,w,h in [
 (1.8,3.01,.13,.23),(1.995,3.39,.665,.64),(2.266,3.78,.71,.715),(2.46,4.22,.608,.629),(2.524,4.617,.537,.545),(2.47,5.06,.514,.54),(2.398,5.43,.59,.66),(2.36,5.83,.638,.644),(2.46,6.1,.25,.37)]],ax='z',count=44)
body=fuse('01  Body • tail and throat',[trunk,neck],.042,23)
x,y,z=pts(body).T
c=striped(basegreen(x,y,z),x,y,z)
tail_mid=np.interp(x,[-5.4,-4.5,-3.76,-3,-2.36,-1.77,-1.22,-.56,.14,.77,1.39,1.9,2.26,2.65,3.1],[2.18,2.04,2.12,2.3,2.56,2.82,2.98,2.985,3.025,3.118,3.31,3.53,3.77,4.05,4.8])
u=(x+.42*(z-tail_mid)+.16*y**2)
bars=step(.36,.78,np.cos(2*pi*(u*1.36-.076*u**2)))*step(-1.76,-2.42,x)
c=mix(c,'697D29',bars*.77)
q=(z-tail_mid)
d=np.minimum(np.minimum(abs(y)-(.291+.205*step(5.1,3.55,z)),(2.60-x)*1.23),1.4)
neckmask=step(1.4,2.58,x)*step(3.18,4,z)
border=(abs(y)-np.interp(z,[3.45,4.05,4.68,5.18,5.7],[.66,.48,.311,.286,.38]))
throat=np.maximum(border,2.50-x)
q=np.minimum(z-tail_mid,np.maximum(throat,3.44-z))
c=mix(c,'DE9D29',step(.16,.015,q))
c=mix(c,'FFCA47',step(.026,-.047,q))
bind(body,torso)
log('Body', len(x))
# Face. Cross sections run through the cheek and down the upper lip.
def muzzle(name,controls,upper=True):
 arr=[];theta=np.arange(64)*2*pi/64
 for xx,w,lo,hi in spline(controls,6):
  s=np.sin(theta)
  p=np.where(s>0,.94 if upper else .46,.42 if upper else .84)
  off=np.where(s>0, .43 if upper else .63, .43 if upper else .63)
  zz=lo+(hi-lo)*(off+np.where(s>0,1-off,off)*sp(s,p))
  yy=np.cos(theta)*max(.002,w)
  arr.append(np.stack([np.full_like(s,xx),yy,zz],1))
 return rings(name,arr,skin)
head=muzzle('02  Head',[
 (1.715,.015,5.772,5.79),(1.77,.315,5.51,6.12),(1.97,.60,5.36,6.35),(2.265,.786,5.295,6.536),(2.523,.871,5.30,6.644),(2.749,.853,5.383,6.675),(2.94,.75,5.613,6.656),(3.075,.626,5.772,6.586),(3.196,.529,5.759,6.425),(3.344,.435,5.628,6.197),(3.535,.378,5.513,6.00),(3.727,.384,5.445,5.873),(3.915,.43,5.395,5.874),(4.087,.444,5.35,5.846),(4.255,.38,5.299,5.765),(4.373,.25,5.27,5.654),(4.420,.128,5.30,5.552),(4.434,.012,5.379,5.412)])
# sculpted cheek accents flow into the beak
cheeks=[ball('Cheek', (2.653,s*.557,5.73),(.554,.419,.421),skin,Matrix.Rotation(rad(14),3,'Y')) for s,l in S]
pads=[ball('Superciliary arch',(2.925,s*.469,6.412),(.379,.294,.268),skin,Matrix.Rotation(rad(18),3,'Y')) for s,l in S]
head=fuse('02  Head • cheeks and bill',[head,*cheeks,*pads],.014,30)
xyz=pts(head);x,y,z=xyz.T
def gauss(v):return np.exp(-v*v)
lat=abs(y)
ax=(x-3.15)*.64-(lat-.55)*.77
ay=z-6.158+ax*.235
rd=np.sqrt((ax/.355)**2+(ay/.251)**2)
socket=step(2.78,3.1,x)*step(.08,.33,lat)
inset=(-.067*gauss(rd/.84)+.033*gauss((rd-1.14)/.34))*socket
# Friendly smile dimples at the cheek, pressed nostrils, a raised beak ridge.
smile=gauss((x-3.104)/.091)*gauss((z-5.79)/.064)*step(.32,.60,lat)
d=(x-4.22)*.732-(lat-.352)*.68
v=z-5.644+.37*d
rho=np.sqrt((d/.119)**2+(v/.067)**2)
noseMask=step(3.92,4.13,x)*step(.025,.24,lat)
pit=(-.067*gauss(rho/.85)+.026*gauss((rho-1.27)/.50))*noseMask
xyz[:,0]+=.715*inset+.59*pit-.016*smile
xyz[:,1]+=np.sign(y)*(.695*inset+.745*pit-.039*smile)
xyz[:,2]+=.32*pit
head.data.vertices.foreach_set('co',xyz.ravel());head.data.update()

x,y,z=pts(head).T
face_top=5.783-.363*step(3.1,3.94,x)+.16*step(3.3,2.57,x)
hc=mix('9A9E3B','A9B34B',step(5.32,6.58,z))
hc=mix(hc,'FFBE35',np.maximum(step(.147,-.098,z-face_top)*step(2.24,3.09,x),step(3.46,3.93,x)))
hc=mix(hc,'F8B135',step(5.544,5.25,z)*step(2.14,2.534,x))
# orange bridge below the crown
hc=mix(hc,'ED681D',step(.022,-.018,abs(y)-(.24+.07*step(6.12,6.58,z)))*step(5.79,5.924,z)*step(2.67,3.10,x))
hc=mix(hc,'786326',socket*step(1.37,.77,rd)*.83)
hc=mix(hc,'CB7222',.61*smile)
hc=mix(hc,'D88B26',gauss((rho-.94)/.43)*noseMask)
hc=mix(hc,'401710',step(1.09,.655,rho)*noseMask)
for xx,zz,r in [(2.507,5.918,.041),(2.638,5.966,.055),(2.578,5.826,.029)]:
 hc=mix(hc,'ECCA5D',step(r+.014,r-.007,np.hypot(x-xx,z-zz))*step(.7,.842,abs(y))*.81)
tint(head,mottled(hc,x,y,z))
hw=step(2.325,2.96,x)*step(3.38,3.04,x)*step(5.46,5.84,z)*step(6.125,5.864,z)*step(.2,.72,abs(y))
bind(head,{'Head':1-hw,'Cheek.L':hw*(y>0),'Cheek.R':hw*(y<=0)})

jaw=muzzle('03  Jaw • chin',[
 (2.25,.08,5.38,5.54),(2.45,.54,5.282,5.72),(2.658,.736,5.258,5.875),(2.86,.709,5.238,5.845),(3.056,.59,5.232,5.795),(3.211,.494,5.244,5.737),(3.344,.411,5.26,5.61),(3.535,.353,5.245,5.497),(3.727,.346,5.194,5.434),(3.949,.375,5.142,5.383),(4.107,.32,5.145,5.34),(4.255,.221,5.218,5.304),(4.29,.09,5.255,5.29)],False)
x,y,z=pts(jaw).T
jc=mix('F2A22A','FFC744',step(5.12,5.63,z));jc=mix(jc,'C89F27',step(3.02,2.414,x))
tint(jaw,jc);bind(jaw,'Jaw')
# profile of inside of mouth
inside=muzzle('Smile • mouth lining',[(2.777,.389,5.52,5.84),(3,.572,5.58,5.815),(3.177,.482,5.674,5.798),(3.341,.401,5.564,5.649),(3.535,.35,5.457,5.555),(3.727,.346,5.39,5.48),(3.953,.354,5.33,5.422),(4.117,.308,5.301,5.362),(4.185,.22,5.295,5.323),(4.219,.133,5.292,5.321),(4.249,.022,5.289,5.304)],False)
inside.data.materials[0]=lip;bind(inside,'Jaw')
bind(ball('Tongue',(3.66,0,5.468),(.544,.274,.063),tongue,Matrix.Rotation(rad(17),3,'Y')),'Jaw')
# crown in two layers, fully open arch
lower=tube('Crest • golden keel',[(x,0,z,w,h) for x,z,w,h in [
 (.022,6.44,.045,.031),(.205,6.59,.143,.087),(.505,6.765,.216,.143),(.905,6.849,.241,.197),(1.36,6.822,.254,.232),(1.785,6.715,.273,.265),(2.108,6.512,.30,.281),(2.37,6.266,.32,.225),(2.59,6.201,.21,.138)]],gold,count=44)
bind(lower,'Head')
crown=tube('Crest • tangerine',[(x,0,z,w,h) for x,z,w,h in [
 (-.102,6.25,.006,.006),(-.137,6.32,.169,.145),(-.135,6.477,.254,.232),(-.024,6.704,.234,.239),(.22,6.981,.242,.278),(.616,7.14,.245,.288),(1.083,7.196,.244,.285),(1.609,7.133,.255,.291),(2.123,6.972,.293,.299),(2.602,6.721,.345,.302),(2.98,6.458,.358,.267),(3.314,6.142,.295,.21),(3.587,5.955,.245,.134),(3.819,5.819,.205,.084),(3.957,5.773,.09,.025)]],skin,count=52)
x,y,z=pts(crown).T
cc=mix('C84311','FF8429',step(6.73,7.44,z-.46*(abs(y)-.1)+.48*step(1.61,2.85,x)+.38*step(.5,.08,x)))
cc=mix(cc,'F6771D',step(6.75,5.88,z)*step(2.56,3.64,x))
cc=mix(cc,'FFB530',.25*step(7.1,7.51,z))
cc=mix(cc,'B53E14',.35*gauss((z-6.255)/.34)*step(.4,-.08,x))
tint(crown,mottled(cc,x,y,z));bind(crown,'Head')
log('Head',len(head.data.vertices))
bpy.context.view_layer.update()
def surf(o,c,n):
 p=Vector(c);d=Vector(n).normalized()
 ok,loc,no,face=o.ray_cast(p+2*d,-d)
 if not ok:raise ValueError((c,n))
 return loc,no
def basis(n,roll=0):
 d=Vector(n).normalized(); u=Vector((0,0,1)).cross(d).normalized();v=d.cross(u)
 mat=Matrix([u,v,d]).transposed()
 return mat@Matrix.Rotation(rad(roll),3,'Z')
eyes={}
lid_pose={}
# Each eyelid has a deforming outer arc and a fine tapered lash.
for s,l in S:
 n=Vector((.758,.652*s,.04)).normalized()
 t=Vector((.652,-s*.758,0)).normalized()
 up=(n.cross(t)*(-s)).normalized()
 pos=Vector((3.145,s*.552,6.155))
 eyes[l]=tuple(pos)
 def vec(u,h,d):return pos+t*u+up*h+n*d
 def eye(name,u,h,depth,r,m,tilt=-12):
  ob=ball(name+'.'+l,vec(u,h,depth),r,m,basis(n,-s*tilt),count=32)
  return bind(ob,'Eye.'+l)
 eye('Socket',-.012,-.004,-.058,(.333,.237,.135),outline)
 eye('Ivory',-.009,-.012,-.042,(.309,.212,.145),cream)
 for nam,xx,yy,dp,rr,dep,m in [('Limbal',.034,-.009,.082,.17,.033,outline),('Amber',.034,-.011,.093,.153,.035,iris),('Pupil',.049,-.001,.118,.108,.027,pupil),('Dew',-.006,.061,.145,.036,.011,glint),('Spark',.101,-.065,.141,.012,.006,glint)]:
  ob=eye(nam,xx,yy,dp,(rr,rr,dep),m)
  if nam=='Amber':
   yy1=pts(ob)[:,2];ob.data.materials[0]=skin
   tint(ob,mix('FFBF24','B74D0B',step(5.989,6.26,yy1)))
 for top in (1,-1):
  # Translations along a curved section with the eyelid margin closing over the eye.
  label=('Blink.' if top>0 else 'LowerLid.')+l
  lift=(-.221 if top>0 else .207)
  lid_pose[label]=tuple(up*lift+n*.080)
  ulist=np.linspace(-1,1,41)
  arr=[];faces=[];ws=[];cols=[]
  for j,u in enumerate(ulist):
   a=.377*u-.011;q=max(.005,1-u*u)**.57
   h0=-.059*u-.014+.018*u*u
   h1=h0+top*(.208 if top>0 else .19)*q
   for k,(w,d) in enumerate([(1.53,-.084),(1.36,.053),(1.17,.092),(1.04,.104),(1,.109),(.979,.094),(1.055,.006)]):
    zz=h0+(h1-h0)*w
    v=(d+.085)*q-.085-.041*u*u
    arr.append(vec(a,zz,v))
    weight=q*[0,.06,.46,.86,.946,.96,.93][k]
    ws.append(weight if top>0 else weight*.98)
    cols.append(color((['92993A','A9B349','A5AD3B','879030','452612','392013','5E501D'] if top>0 else ['A1AA3D','AAB849','ADB74D','A1AC3E','78852F','6D7227','837D26'])[k]))
    if k and j:
     i=len(arr)-1;f=(i-8,i-1,i,i-7)
     faces.append(f if s*top>0 else f[::-1])
  ob=mesh('Lid • '+label,arr,faces,skin);tint(ob,np.array(cols))
  bind(ob,{label:np.array(ws),'Head':1-np.array(ws)})
 # thicker beveled, slightly arched brows; lower edge meets the upper eyelid
 arc=[]
 for a,h,r in [(-.46,.19,.010),(-.39,.26,.071),(-.251,.285,.118),(-.097,.251,.139),(.067,.183,.139),(.215,.164,.118),(.292,.157,.087),(.33,.19,.009)]:
  p=vec(a,h+.045,.123-.77*a*a)
  arc.append((*p,r,r*.9))
 b=tube('Brow.'+l,arc,skin,count=30)
 bx,by,bz=pts(b).T;tint(b,mix('4B411A','8D842F',step(6.24,6.55,bz)))
 bind(b,'Brow.'+l)

hips={};arms={}
for s,l in S:
 def legweights(x,y,z):
  heel=step(1.04,.46,z);b=step(1.57,2.52,z)
  hip=step(2.6,4.34,z)*.93
  return {'Foot.'+l:heel,'Shin.'+l:(1-heel)*(1-b),'Thigh.'+l:b*(1-hip),'Hips':hip}
 hips[l]=[(-.475,s*1.027,3.60),(.148,s*1.027,2.053),(-.481,s*1.027,.619)]
 leg=tube('Hind leg',[(x,s*y,z,w,h) for x,y,z,w,h in [
 (-.51,1.023,.152,.339,.332),(-.519,1.023,.395,.56,.522),(-.484,1.022,.68,.551,.519),(-.486,1.026,1.13,.461,.481),(-.38,1.033,1.556,.554,.655),(-.175,1.065,1.878,.553,.63),(-.116,1.082,2.116,.524,.605),(-.216,1.082,2.35,.621,.774),(-.401,1.047,2.889,.707,1.038),(-.558,.942,3.475,.791,1.146),(-.551,.785,3.925,.731,1.093),(-.461,.652,4.308,.553,.863),(-.36,.548,4.495,.349,.58),(-.342,.53,4.583,.03,.023)]],skin,ax='z',count=48)
 foot=ball('Foot',(-.145,s*1.031,.321),(.81,.68,.468),skin,p=.78)
 objs=[leg,foot]
 for j in [-1,0,1]:
  y=s*(1.031+j*.476);xx=.313-abs(j)*.092
  objs.append(ball('Toe',(xx,y,.267),(.643,.279,.478-abs(j)*.046),skin,p=.89))
  claw=ball('Claw %s.%s'%(j+2,l),(xx+.514,y+.027*s*j,.101),(.292,.244,.389-abs(j)*.044),nail,Matrix.Rotation(rad(11*s*j),3,'Z'),p=.92)
  a=pts(claw);a[:,2]=np.maximum(.004,a[:,2]);claw.data.vertices.foreach_set('co',a.ravel());claw.data.update()
  bind(claw,'Foot.'+l)
 leg=fuse('04  Haunch • '+l,objs,.034,13)
 a=pts(leg);a[:,2]=np.maximum(.001,a[:,2]);leg.data.vertices.foreach_set('co',a.ravel());leg.data.update()
 x,y,z=a.T
 c=striped(basegreen(x,y,z),x,y,z)
 bind(leg,legweights)
 # curved arms and soft three-digit hands
 arms[l]=[(1.954,s*.795,3.897),(1.68,s*1.395,3.196),(2.50,s*1.145,3.018)]
 ar=tube('Arm',[(x,s*y,z,w,h) for x,y,z,w,h in [
 (2.068,.657,4.052,.068,.108),(1.998,.753,3.969,.295,.307),(1.915,1.039,3.78,.365,.384),(1.748,1.287,3.49,.31,.317),(1.663,1.415,3.231,.28,.274),(1.75,1.402,3.14,.255,.278),(2.052,1.339,3.109,.242,.263),(2.309,1.22,3.09,.211,.21),(2.512,1.104,3.015,.189,.184),(2.618,.999,2.81,.197,.161)]],count=32)
 hand=ball('Palm',(2.615,s*.991,2.856),(.257,.309,.304),skin)
 objs=[ar,hand]
 for j in [-1,0,1]:
  a=2.68-j*.044;b=s*(.97+j*.228);h=2.47+abs(j)*.075
  objs.append(tube('Finger',[(a,b,h,.022),(a+.026,b,h+.079,.116),(a+.046,b,h+.213,.139),(a-.018,b,h+.376,.152),(a-.12,b,h+.48,.098)],ax='z',count=20))
  ob=ball('Amber tip %s.%s'%(j+2,l),(a+.069,b-.016*s,h+.009),(.111,.101,.166),nail,Matrix.Rotation(rad(22),3,'Y'))
  bind(ob,'Hand.'+l)
 ar=fuse('05  Arm • '+l,objs,.022,8)
 x,y,z=pts(ar).T

 def armw(x,y,z):
  a=step(-.14,.28,x-1.75-(z-3.24)*1.5)
  b=step(2.18,2.572,x)
  return {'UpperArm.'+l:1-a,'Forearm.'+l:a*(1-b),'Hand.'+l:a*b}
 bind(ar,armw)
 # store evaluated weights per side
 for ob,wt in [(leg,legweights),(ar,armw)]:deforms[ob]=wt(*pts(ob).T)
log('Geometry',len(deforms),sum(len(o.data.vertices) for o in deforms))
