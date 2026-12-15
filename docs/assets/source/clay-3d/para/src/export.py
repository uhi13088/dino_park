import bpy, math, os, sys, struct,json
from pathlib import Path
dest=Path(__file__).resolve().parent.parent
low='field' in sys.argv; label='Field' if low else 'Detail'
size=768 if low else 1536
sc=bpy.context.scene;rig=next(o for o in sc.objects if o.type=='ARMATURE')
bpy.context.view_layer.objects.active=rig
if rig.mode!='OBJECT':bpy.ops.object.mode_set(mode='OBJECT')
rig.data.pose_position='REST'
rig.animation_data.action=None
meshes=[o for o in sc.objects if o.type=='MESH' and o.parent==rig]
def active(o,additional=[]):
 bpy.ops.object.select_all(action='DESELECT')
 bpy.context.view_layer.objects.active=o;o.select_set(True)
 for ob in additional:ob.select_set(True)
def join(obs):
 active(obs[0],obs[1:]);bpy.ops.object.join();return obs[0]
def dec(ob,count):
 f=len(ob.data.loop_triangles)
 if f==0:ob.data.calc_loop_triangles();f=len(ob.data.loop_triangles)
 if f<=count:return
 active(ob);mod=ob.modifiers.new('Simplify','DECIMATE');mod.ratio=min(1.,max(0.,count/f))
 bpy.ops.object.modifier_move_to_index(modifier=mod.name,index=0)
 bpy.ops.object.modifier_apply(modifier=mod.name)
def material(name,rough):
 m=bpy.data.materials.new(name);m.use_nodes=True
 nt=m.node_tree;bs=nt.nodes.get('Principled BSDF');bs.inputs['Roughness'].default_value=rough
 bs.inputs['Specular IOR Level'].default_value=.32;return m,nt,bs
def atlas_src(o,tex):
 hi=o.copy();hi.data=o.data.copy();hi.name=o.name+' • transfer';sc.collection.objects.link(hi)
 hi.modifiers.clear();hi.parent=None
 if hi.data.shape_keys:hi.shape_key_clear()
 hi.data.materials.clear();hi.data.materials.append(tex)
 return hi
def budget(o):
 nm=o.name
 for p,n in [('01 ',23100),('02 ',7010),('03 ',1030),('Crest • tangerine',1520),('Crest • golden',980),('Lid ',523),('Brow.',465),('Smile',610),('Claw',208),('Amber tip',106),('Tongue',195),('Ivory.',370),('Socket.',322),('Limbal.',244),('Dew.',96),('Spark.',44),('Pupil.',216),('Amber.',251)]:
  if nm.startswith(p):return max(32,int(n*(.404 if low else 1.0)))
 raise ValueError(nm)
def bake(o,hi):
 active(o);bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.select_all(action='SELECT')
 bpy.ops.uv.smart_project(angle_limit=math.radians(62),island_margin=.004,area_weight=.35,correct_aspect=True)
 bpy.ops.object.mode_set(mode='OBJECT')
 mat,nt,bs=material('Pigmented clay',.73);o.data.materials.clear();o.data.materials.append(mat)
 tex=nt.nodes.new('ShaderNodeTexImage');tex.location=(-610,230)
 tex.image=bpy.data.images.new('Clay colour',width=size,height=size,alpha=False)
 tex.image.colorspace_settings.name='sRGB'
 nt.nodes.active=tex
 active(o,[hi])
 sc.render.engine='CYCLES';sc.cycles.samples=2;sc.cycles.use_denoising=False;sc.render.bake.margin=7
 sc.render.bake.cage_extrusion=.068 if not low else .095
 sc.render.bake.max_ray_distance=.192;sc.render.bake.use_selected_to_active=True
 sc.render.bake.margin_type='EXTEND';sc.render.bake.use_clear=True
 bpy.ops.object.bake(type='EMIT')
 tex.image.pack();nt.links.new(tex.outputs['Color'],bs.inputs['Base Color'])
 if not low:
  n=nt.nodes.new('ShaderNodeTexImage');n.location=(-620,-36)
  n.image=bpy.data.images.new('Clay impression',width=1024,height=1024,alpha=False)
  n.image.colorspace_settings.name='Non-Color';nt.nodes.active=n
  sc.render.bake.use_selected_to_active=False
  active(o)
  # Micro relief follows the rest surface in UV space, even on tail and hands.
  tx=nt.nodes.new('ShaderNodeTexCoord');noise=nt.nodes.new('ShaderNodeTexNoise');noise.inputs['Scale'].default_value=92;noise.inputs['Roughness'].default_value=.63;noise.inputs['Detail'].default_value=2.5
  bump=nt.nodes.new('ShaderNodeBump');bump.inputs['Distance'].default_value=.019;bump.inputs['Strength'].default_value=.35
  nt.links.new(tx.outputs['Generated'],noise.inputs[0]);nt.links.new(noise.outputs[0],bump.inputs['Height']);nt.links.new(bump.outputs[0],bs.inputs['Normal'])
  bpy.ops.object.bake(type='NORMAL');n.image.pack()
  nm=nt.nodes.new('ShaderNodeNormalMap');nm.location=(-290,-34);nm.inputs['Strength'].default_value=.67
  nt.links.new(n.outputs[0],nm.inputs['Color']);nt.links.new(nm.outputs[0],bs.inputs['Normal'])
  for node in [tx,noise,bump]:nt.nodes.remove(node)
 for v in list(o.data.color_attributes):o.data.color_attributes.remove(v)
 bpy.data.objects.remove(hi,do_unlink=True)
skin=[];high=[];small=[]
m,nt,bs=material('Master bake',.8)
vc=nt.nodes.new('ShaderNodeVertexColor');vc.layer_name='Pigment'
em=nt.nodes.new('ShaderNodeEmission')
nt.links.new(vc.outputs[0],em.inputs[0]);nt.links.new(em.outputs[0],nt.nodes.get('Material Output').inputs[0])
for o in meshes:
 o.hide_select=False
 if o.data.shape_keys:o.shape_key_clear()
 for mod in list(o.modifiers):
  if mod.type!='ARMATURE':o.modifiers.remove(mod)
 if o.name.startswith(('01 ','02 ')):
  high.append(atlas_src(o,m));skin.append(o)
 else:small.append(o)
 dec(o,budget(o))
hi=join(high);main=join(skin);main.name='Body and face'
print('Main mesh before atlas',len(main.data.vertices),flush=True)
bake(main,hi)
detail=join(small);detail.name='Features'
classes=[0 if m.name[:2] not in ('05','06','07','08','09') else (1 if m.name[:2]!='09' else 2) for m in detail.data.materials]
idx=[classes[p.material_index] for p in detail.data.polygons]
detail.data.materials.clear()
for i,rough in enumerate([.68,.33,.2]):
 m,nt,bs=material(['Clay accents','Iris','Dew'][i],rough)
 a=nt.nodes.new('ShaderNodeVertexColor');a.layer_name='Pigment'
 nt.links.new(a.outputs[0],bs.inputs[0])
 if i==2:bs.inputs['Emission Color'].default_value=(1,1,1,1);bs.inputs['Emission Strength'].default_value=.65
 detail.data.materials.append(m)
for i,p in enumerate(detail.data.polygons):p.material_index=idx[i]
for o in [main,detail]:
 active(o);bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL',limit=4)
 bpy.ops.object.vertex_group_normalize_all(lock_active=False)
rig.data.pose_position='POSE'
for a in bpy.data.actions:
 t=rig.animation_data.nla_tracks.new();t.name=a.name;strip=t.strips.new(a.name,0,a);strip.name=a.name
sc.frame_start=0;sc.frame_end=120;sc.frame_set(0)
active(rig,[main,detail])
path=dest/'model'/('Para-'+label+'.glb')
bpy.ops.export_scene.gltf(filepath=str(path),export_format='GLB',use_selection=True,export_animation_mode='NLA_TRACKS',export_force_sampling=True,export_yup=True,export_tangents=False,export_materials='EXPORT',export_frame_range=False,export_anim_slide_to_zero=True)
raw=path.read_bytes();g=json.loads(raw[20:20+struct.unpack_from('<I',raw,12)[0]]);prims=[p for m in g['meshes'] for p in m['primitives']]
print(label,'bytes',len(raw),'triangles',sum(g['accessors'][p['indices']]['count']//3 for p in prims),'primitive count',len(prims),'baked textures',len(g.get('images',[])),'actions',[a['name'] for a in g.get('animations',[])],flush=True)
