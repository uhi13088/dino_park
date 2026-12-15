import bpy, math, sys, os,random
from mathutils import Vector,Matrix
from math import sin,cos,pi,radians
from pathlib import Path
root=Path(__file__).resolve().parent.parent
sc=bpy.context.scene;rig=next(o for o in sc.objects if o.type=='ARMATURE')
bpy.context.view_layer.objects.active=rig
if rig.mode!='OBJECT':bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.object.select_all(action='DESELECT')
group=bpy.data.collections.new('06   /   Meadow • display base');sc.collection.children.link(group)
def clr(c):
 return tuple(((int(c[i:i+2],16)/255+.055)/1.055)**2.4 for i in [0,2,4])+(1,)
def mat(n,c,rough=.76):
 m=bpy.data.materials.new(n);m.use_nodes=True;m.diffuse_color=clr(c)
 nt=m.node_tree;bs=nt.nodes['Principled BSDF'];bs.inputs[0].default_value=clr(c)
 bs.inputs['Roughness'].default_value=rough;bs.inputs['Specular IOR Level'].default_value=.26
 noise=nt.nodes.new('ShaderNodeTexNoise');noise.location=(-670,166)
 t=nt.nodes.new('ShaderNodeTexCoord');t.location=(-890,154)
 noise.inputs['Scale'].default_value=18;noise.inputs['Detail'].default_value=3;noise.inputs['Roughness'].default_value=.67
 b=nt.nodes.new('ShaderNodeBump');b.location=(-332,95);b.inputs['Distance'].default_value=.038;b.inputs['Strength'].default_value=.36
 nt.links.new(t.outputs['Object'],noise.inputs['Vector']);nt.links.new(noise.outputs[0],b.inputs['Height']);nt.links.new(b.outputs[0],bs.inputs['Normal'])
 return m
moss=mat('Meadow • fresh','95BA55');dirt=mat('Meadow • burnt ochre','9F5632');band=mat('Meadow • loam','CE8246')
rim=mat('Meadow • mat','638F42')
plants=[mat('Meadow • leaves '+str(i),v) for i,v in enumerate(['2B7043','429347','5AAF43','91BA40','BAD146','397858','769D30'])]
rocks=[mat('Meadow • pebble '+str(i),v) for i,v in enumerate(['858075','9F9682','C5B692','6E7067'])]
petals=[mat('Meadow • flower '+str(i),v) for i,v in enumerate(['FFF7DE','F9BA39','EE7339','FFE78C'])]
def mesh(name,vs,fs,m):
 d=bpy.data.meshes.new(name);d.from_pydata(vs,[],fs);d.update();o=bpy.data.objects.new(name,d);group.objects.link(o);d.materials.append(m)
 for f in d.polygons:f.use_smooth=True
 return o
def lathe(n,profile,m,points=104,dim=(1,.754)):
 vs=[];fs=[]
 for i,(r,z) in enumerate(profile):
  for j in range(points):
   a=j*2*pi/points;dr=.025*(cos(5*a)+sin(7*a+.316))*min(1,r/2)
   vs.append(((r+dr)*cos(a)*dim[0],(r+dr)*sin(a)*dim[1],z))
   if i>0:
    x=i*points+j;y=i*points+(j+1)%points;fs.append((x-points,y-points,y,x))
 fs.append(tuple(range(points-1,-1,-1)));fs.append(tuple(range(len(vs)-points,len(vs))))
 return mesh(n,vs,fs,m)
lathe('Ochre • rounded foot',[(4.67,-.88),(4.98,-.88),(5.07,-.843),(5.14,-.76),(5.17,-.62),(5.18,-.35),(5,-.27)],dirt)
lathe('Honey • second stratum',[(5.13,-.638),(5.2,-.598),(5.233,-.509),(5.224,-.335),(5,-.297)],band)
lathe('Fern • overhang',[(5.13,-.478),(5.25,-.417),(5.325,-.339),(5.36,-.203),(5.32,-.16)],rim)
lathe('Moss • cap',[(5.24,-.32),(5.33,-.29),(5.385,-.216),(5.383,-.158),(5.322,-.071),(5.20,-.02),(5.07,-.002),(4.89,0),(.17,0)],moss)
rng=random.Random(647)
def sp(v,p):return math.copysign(abs(v)**p,v)
def seed(c,r,m,a=0,p=1,axis=None,k=10):
 vs=[];fs=[]
 for i in range(7):
  u=pi*(i/6-.5)*.997
  for j in range(k):
   b=j*2*pi/k
   v=Vector((sp(cos(b)*cos(u),p)*r[0],sp(sin(b)*cos(u),p)*r[1],sp(sin(u),p)*r[2]))
   if axis is not None:v=Vector(axis).to_track_quat('Z','Y')@v
   v=Matrix.Rotation(a,3,'Z')@v+Vector(c)
   vs.append(tuple(v))
   if i:
    x=i*k+j;y=i*k+(j+1)%k;fs.append((x-k,y-k,y,x))
 fs.extend([tuple(range(k-1,-1,-1)),tuple(range(k*6,k*7))]);return mesh('Seed',vs,fs,m)
def leaf(o,angle,w,h,span,m,thick=1.0):
 vs=[];fs=[];e=Vector((cos(angle),sin(angle),0));r=Vector((-sin(angle),cos(angle),0));z=Vector((0,0,1))
 for j in range(10):
  t=j/9;v=Vector(o)+e*span*(t*.45+t*t*.55)+z*h*(1.23*t-.23*t**4)
  d=(e*span*(.45+1.1*t)+z*h*(1.23-.92*t**3)).normalized()
  n=d.cross(r).normalized()
  radius=.033+max(0,sin(pi*t**1.17))**.685
  for k in range(10):
   a=2*pi*k/10
   point=v+w*radius*(r*cos(a)+n*(sin(a)*thick*.315+.34*cos(a)**2))
   vs.append(tuple(point))
   if j:
    i=j*10+k;l=j*10+(k+1)%10;fs.append((i-10,l-10,l,i))
 fs.extend([tuple(range(9,-1,-1)),tuple(range(90,100))])
 return mesh('Sculpted leaf',vs,fs,m)
def rosette(x,y,k):
 for i in range(9):
  a=i*2.4+.1*x-y
  leaf((x,y,-.03),a,k*(.155+.022*sin(i)),k*(.36+.72*(i/8)**1.74),k*(.72-.50*i/8),plants[[0,1,5,1,2,6,1,3,2][i]])
def stone(x,y,h,i):
 r=rng.uniform(.65,1.16)
 seed((x,y,h*.173),(h,.689*h,h*r*.66),rocks[i],x+y,.70,k=14)
def floret(x,y,h,s,i):
 base=Vector((x,y,h));normal=Vector((.44,-.72,.81)).normalized()
 seed(base/1-Vector((.031,0,h*.5)),(.029,.026,h*.55),plants[0],axis=(.062,0,h),k=7)
 u=Vector((.83,.507,0));v=normal.cross(u)
 for j in range(5):
  t=j*pi*.4;f=u*cos(t)+v*sin(t)
  seed(base+f*.108*s,(.081*s,.059*s,.125*s),petals[i],axis=f)
 seed(base+normal*.057*s,(.091*s,.091*s,.083*s),petals[1 if i!=1 else 2])
def fern(x,y,ang,k):
 e=Vector((cos(ang),sin(ang),0));w=Vector((-sin(ang),cos(ang),0));z=Vector((0,0,1))
 def point(t):return Vector((x,y,-.051))+k*(e*(.31*t+.69*t*t)+z*(1.66*t-.97*t*t))
 for j in range(7):
  a=point(j/7);b=point((j+1)/7);axis=b-a
  seed((a+b)*.5,(.021*k,.021*k,axis.length*.65),plants[0],axis=axis,k=6)
  if j==0:continue
  for s in (-1,1):
   am=.15+.104*sin(j*.78)
   f=k*(am*w*s+.11*e+.112*z)
   seed(b+f*.53,(.066*k,.051*k,f.length*.604),plants[3 if j>3 else 1],axis=f,k=8)
for x,y,z,i in [(-3.68,-1.578,.674,0),(-3.13,-1.87,.462,1),(-3.88,-2.02,.312,2),(-2.813,-2.189,.223,2),(3.728,.704,.72,1),(4.235,.262,.42,0),(3.32,.262,.24,2),(2.812,-2.76,.342,1),(2.39,-2.811,.208,2),(-4.61,.778,.342,1),(-3.722,1.19,.284,2),(.7,2.958,.42,0)]:stone(x,y,z,i)
for x,y,k in [(-3.864,-1.106,1.18),(-2.99,-2.26,.6),(3.88,1.17,1.28),(4.21,-.233,.529),(-4.32,.38,.565),(2.91,-2.413,.468),(.415,2.96,.87),(-.34,3.04,.658),(-1.464,-2.979,.328)]:rosette(x,y,k)
for x,y,ang,k in [(-3.46,-1.27,2.74,1.28),(-3.6,-1.71,-1.60,.892),(3.916,.899,.28,.901),(3.859,.587,2.068,1.184),(-.353,2.89,1.689,1.029),(-1.918,-2.746,2.691,.536)]:fern(x,y,ang,k)
for x,y,h,s,i in [(-3.246,-1.825,.815,.891,0),(-2.88,-1.871,.555,.736,1),(-3.015,-2.234,.432,.614,0),(3.388,.646,.766,.862,2),(3.098,.995,.642,.67,1),(2.85,-2.491,.48,.68,0),(2.574,-2.687,.29,.536,1),(-1.749,-2.848,.303,.541,1)]:floret(x,y,h,s,i)
for i in range(64):
 a=rng.uniform(0,pi*2);r=rng.uniform(3.14,5.047)
 x=cos(a)*r;y=sin(a)*r*.75;k=rng.uniform(.024,.086)
 seed((x,y,.003),(k*1.65,k,k*.446),rng.choice([plants[3],plants[4],moss,petals[3],rocks[2]]),a,k=7)
objs=list(group.objects)
for ob in objs:ob.select_set(True)
bpy.context.view_layer.objects.active=objs[0];bpy.ops.object.join();obj=objs[0];obj.name='Fern bank'
# Retain a studio shot with the loose objects warm and soft.
for ob in sc.objects:
 ob.hide_set(False)
 if ob.name=='Cyclorama':ob.location.z=-.883
 if ob.type=='LIGHT' and ob.name.startswith('03'):ob.data.energy=1910
camera=sc.camera
def pose(clip,frame,az,elev,scale,target):
 a=bpy.data.actions[clip];rig.animation_data.action=a;rig.animation_data.action_slot=a.slots[0];sc.frame_set(frame)
 el=radians(elev);az=radians(az)
 view=Vector((sin(az)*cos(el),-cos(az)*cos(el),sin(el)))
 camera.location=Vector(target)+view*27;camera.rotation_euler=(-view).to_track_quat('-Z','Y').to_euler();camera.data.ortho_scale=scale
sc.render.resolution_x=1552;sc.render.resolution_y=1344;sc.cycles.samples=24;sc.render.use_persistent_data=True
pose('Idle',34,23,13,12.43,(-.12,0,3.0))
sc.render.filepath=str(root/'render'/'Meadow.png')
palette=[m.diffuse_color[:] for m in obj.data.materials]
colors=obj.data.color_attributes.new(name='Pigment',type='FLOAT_COLOR',domain='CORNER')
for f in obj.data.polygons:
 for k in f.loop_indices:colors.data[k].color=palette[f.material_index]
obj.data.color_attributes.active_color=colors
for ob in sc.objects:
 if ob.name=='Cyclorama' or ob.type in ('LIGHT','CAMERA'):ob.hide_set(True)
for screen in bpy.data.screens:
 if screen.name.startswith('Layout'):
  for area in screen.areas:
   if area.type=='VIEW_3D':
    reg=area.spaces.active.region_3d
    reg.view_rotation=camera.rotation_euler.to_quaternion()
    reg.view_distance=13.2
    reg.view_location=(-.12,0,3.)
if 'proof' in sys.argv:
 sc.render.resolution_percentage=53;sc.cycles.samples=6;sc.render.filepath=str(root/'checks'/'mini.png')
else:
 bpy.context.preferences.filepaths.save_version=0
 sc.render.filepath='//../render/Meadow.png'
 bpy.ops.wm.save_as_mainfile(filepath=str(root/'model'/'Para-Meadow.blend'),compress=True)
bpy.ops.render.render(write_still=True)
# Export a separate single-material stage for the offline viewer.
obj.data.materials.clear();m=mat('Small oasis','FFFFFF')
nt=m.node_tree;vc=nt.nodes.new('ShaderNodeVertexColor');vc.layer_name='Pigment';nt.links.new(vc.outputs[0],nt.nodes['Principled BSDF'].inputs[0])
obj.data.materials.append(m)
mod=obj.modifiers.new('Display simplification','DECIMATE');mod.ratio=.42
bpy.ops.object.modifier_apply(modifier=mod.name)
bpy.ops.export_scene.gltf(filepath=str(root/'checks'/'base.glb'),use_selection=True,export_animations=False,export_yup=True,export_format='GLB')
