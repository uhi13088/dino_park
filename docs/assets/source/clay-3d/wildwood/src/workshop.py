"""Design file: preserve separate categories, colour attributes and true dimensions."""
from pathlib import Path
import os,sys,numpy as np,math
import bpy
from mathutils import Vector
folder=Path(__file__).resolve().parent; target=folder.parent/'model'
sys.path.insert(0,str(folder));os.environ['PREV']=str(folder.parent)
from survey import models,meta
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
scene.unit_settings.system='METRIC'
scene.render.resolution_x=1920;scene.render.resolution_y=1220
scene.render.resolution_percentage=100
scene.world=bpy.data.worlds.new('Soft sky')
scene.world.color=(.48,.58,.641)
scene.view_settings.view_transform='AgX'
scene.view_settings.look='AgX - Medium High Contrast'
scene.view_settings.exposure=.34
collections={}
def group(name):
 if name not in collections:
  g=bpy.data.collections.new(name);scene.collection.children.link(g)
  collections[name]=g
 return collections[name]
def move(o,g):
 for cc in list(o.users_collection):cc.objects.unlink(o)
 group(g).objects.link(o)
def mat(name):
 m=bpy.data.materials.new(name)
 m.use_nodes=True
 t=m.node_tree;bs=t.nodes.get('Principled BSDF')
 bs.inputs['Roughness'].default_value=.79
 rgb=t.nodes.new('ShaderNodeVertexColor');rgb.layer_name='Coast';rgb.location=(-350,305)
 t.links.new(rgb.outputs['Color'],bs.inputs['Base Color'])
 return m
def add(name,k,co):
 p,n,c,f=models[k];p=p.astype(float)*.001
 indices,local=np.unique(f.reshape(-1),return_inverse=True)
 def rot(a):return a[:,[0,2,1]]*[1,-1,1]
 xyz=rot(p[indices]);normals=rot(n[indices]/127)
 normals/=np.maximum(np.linalg.norm(normals,axis=1,keepdims=True),.0001)
 mesh=bpy.data.meshes.new(name)
 center=np.zeros(3) if k.startswith('@') or k=='Boat - ferry' else xyz.mean(0)
 mesh.from_pydata((xyz-center).tolist(),[],local.reshape(-1,3).tolist())
 mesh.update()
 mesh.polygons.foreach_set('use_smooth',np.ones(len(mesh.polygons),dtype=bool))
 mesh.normals_split_custom_set_from_vertices(normals.tolist())
 color=mesh.color_attributes.new(name='Coast',type='BYTE_COLOR',domain='POINT')
 color.data.foreach_set('color_srgb',np.column_stack([c[indices]/255.,np.ones(len(indices))]).astype('f').ravel())
 mesh.color_attributes.active_color=color
 o=bpy.data.objects.new(name,mesh);group(co).objects.link(o);o.location=center
 if k=='Boat - ferry':o.location=(5.57,-25.927,-.467);o.rotation_euler.z=-math.atan2(1.491,3.85)
 o.data.materials.append(mat(name+' • Clay'))
 return o
trees=['Tamarind','Laurel','Acacia','Cedar','Spruce']
rocks=['Ochre','Granite','Flint','Slate']
names={'Tamarind':'타마린드','Laurel':'월계수','Acacia':'아카시아','Cedar':'삼나무','Spruce':'가문비','Cycad':'소철','Fern':'고사리','Myrtle':'도금양','Marigolds':'꽃무리','Sedge':'사초','Blades':'잔풀','Ochre':'황토색 바위','Granite':'화강암','Flint':'자갈','Slate':'이끼 바위'}
def static(k):
 if k.startswith('Cove'):return '01 · 지형'
 if k in ['Perimeter','Lookout','Gate 001','Prairie home','Visitor lane','Promenade','Boat - ferry','Pearl Pier']:return '02 · 시설과 동선'
 if k in ['Sea arch','Cliff stones','Sunstone','Stonecrop']:return '03 · 암벽과 이끼'
 return '04 · 해안 식생'
for k in models:
 if not k.startswith('@'):
  add(k,k,static(k))
  continue
 family=k[1:];name=names[family]
 category='05 · 나무' if family in trees else '07 · 돌' if family in rocks else '06 · 관목과 풀'
 src=add(name,k,category)
 for j,(x,y,z,w,h,angle,r,g,b) in enumerate(meta['stock'][family]):
  if j==0:ob=src
  else:
   ob=bpy.data.objects.new(name,src.data)
   group(category).objects.link(ob)
  ob.location=(x,-z,y);ob.scale=(w,w,h);ob.rotation_euler.z=angle
  ob.color=(r*r,g*g,b*b,1.)
  ob['family']=family
  ob['placement']=j
# A water plane is just a level guide. The interactive water is drawn by the runtime shader.
bpy.ops.mesh.primitive_plane_add(size=2,location=(1,-16.,-.462))
pool=bpy.context.object
pool.name='해수면 · 기준 높이';pool.scale=(58,47.,1)
move(pool,'08 · 수면과 조명')
m=bpy.data.materials.new('Lagoon');m.diffuse_color=(.015,.482,.532,1.);pool.data.materials.append(m)
def aim(o,point):o.rotation_euler=(Vector(point)-o.location).to_track_quat('-Z','Y').to_euler()
for v,e,t in [((-29,-32,45),3.,(1.,.863,.648)),((9,14,26),1.68,(.78,.917,1.))]:
 bpy.ops.object.light_add(type='SUN',location=v)
 ob=bpy.context.object;move(ob,'08 · 수면과 조명')
 ob.data.energy=e;ob.data.angle=.157;ob.data.color=t;aim(ob,(0,0,0))
az,el=map(math.radians,(0,26.565))
c=Vector((0,-6.35,.09));eye=c+Vector((math.sin(az)*math.cos(el),-math.cos(az)*math.cos(el),math.sin(el)))*43
bpy.ops.object.camera_add(location=eye)
cam=bpy.context.object;move(cam,'08 · 수면과 조명');aim(cam,c)
cam.data.type='ORTHO';cam.data.ortho_scale=45.;cam.name='초승달 만 전경';scene.camera=cam
for s in bpy.data.screens:
 for a in s.areas:
  if a.type=='VIEW_3D':
   sp=a.spaces.active;sp.overlay.show_overlays=False;sp.shading.color_type='VERTEX'
   sp.shading.show_cavity=True;sp.shading.cavity_type='WORLD'
   sp.region_3d.view_distance=22.;sp.region_3d.view_location=c;sp.region_3d.view_perspective='CAMERA'
bpy.ops.object.select_all(action='DESELECT')
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(target/'Wildwood.blend'),compress=True)
for o in scene.objects:
 if o.type=='MESH' and o!=pool:o.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(target/'Wildwood.glb'),use_selection=True,export_format='GLB',export_animations=False,export_materials='EXPORT',export_extras=True)
print('Saved',len(scene.objects),'named objects.')
