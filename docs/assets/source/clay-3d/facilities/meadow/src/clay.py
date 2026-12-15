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
stage=layer('04  |  Studio')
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
  n.inputs['Detail'].default_value=3.5;n.inputs['Roughness'].default_value=.69
  source=coord.outputs['Object']
  if code in ['a85229','c36b34','d88040','aa562c']:
   mapping=nodes.new('ShaderNodeVectorMath');mapping.location=(-969,h);mapping.operation='MULTIPLY';mapping.inputs[1].default_value=(.115,1.56,1.87)
   link(source,mapping.inputs[0]);source=mapping.outputs[0]
  link(source,n.inputs['Vector'])
  return n.outputs['Fac']
 fine=grain(78,-160);soft=grain(13,220)
 def bump(f,strength,width,x,y):
  b=nodes.new('ShaderNodeBump');b.location=(x,y);b.inputs['Strength'].default_value=strength
  b.inputs['Distance'].default_value=width;link(f,b.inputs['Height']);return b
 lo=bump(soft,.39,.018,-420,-50);hi=bump(fine,.52,.005,-150,-155)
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
