import bpy
from pathlib import Path
root=Path(__file__).resolve().parent.parent
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
for name,pt in [('Seaside-Boardwalk',(0,0,0)),('Garden-Walk',(0,0,0)),('Path-T',(5,0,0)),('Path-Straight',(9,0,0)),('Path-Curve',(12,0,0))]:
 bpy.ops.import_scene.gltf(filepath=str(root/'model'/(name+'.glb')))
 obj=next(o for o in bpy.context.selected_objects if o.type=='MESH')
 obj.location=pt
 obj.name=name
 for slot in obj.material_slots:
  mat=slot.material
  mat.name=name+' · Clay'
  tree=mat.node_tree
  bs=next(n for n in tree.nodes if n.type=='BSDF_PRINCIPLED')
  bump=tree.nodes.new('ShaderNodeBump')
  bump.inputs['Strength'].default_value=.23;bump.inputs['Distance'].default_value=.003
  tex=tree.nodes.new('ShaderNodeTexNoise');tex.inputs['Scale'].default_value=86
  coords=tree.nodes.new('ShaderNodeTexCoord')
  tree.links.new(coords.outputs['Object'],tex.inputs['Vector'])
  tree.links.new(tex.outputs['Fac'],bump.inputs['Height'])
  tree.links.new(bump.outputs[0],bs.inputs['Normal'])
  tex.location=(-400,-530);coords.location=(-690,-530);bump.location=(-80,-480)
for scr in bpy.data.screens:
 for area in scr.areas:
  if area.type=='VIEW_3D':
   v=area.spaces.active;v.overlay.show_overlays=False;v.region_3d.view_distance=21;v.region_3d.view_location=(4,-9,0);v.shading.color_type='VERTEX'
bpy.ops.object.select_all(action='DESELECT')
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(root/'model'/'Crescent-Paths.blend'),compress=True)
