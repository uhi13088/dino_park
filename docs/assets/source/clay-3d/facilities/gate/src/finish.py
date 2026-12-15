print('Built:',len(parts),flush=True)
def camera(name,e,a,w,z=4.58,x=0):
 c=bpy.data.cameras.new(name);c.type='ORTHO';c.ortho_scale=w;c.clip_end=300
 o=bpy.data.objects.new(name,c);stage.objects.link(o)
 aim=Vector((x,0,z));v=Vector((sin(rad(a))*cos(rad(e)),-cos(rad(a))*cos(rad(e)),sin(rad(e))))*64
 o.location=aim+v;o.rotation_euler=(-v).to_track_quat('-Z','Y').to_euler();return o
cams={'Gate':camera('01 · Public entrance',14,15,16.68,4.59),
 'Back':camera('02 · Staff door',18,203,17.1,4.49),
 'Park':camera('03 · Park angle',28,-23,17.62,4.25),
 'Front':camera('04 · Front',0,0,15.75,4.91),
 'Left':camera('05 · Left',0,-90,16,4.9),'Right':camera('06 · Right',0,90,16,4.9),
 'Print':camera('07 · Ceramic stamp',10,9,6.72,5.95,1.515)}
for name,watts,size,loc,tint in [('Honey softbox',2600,5,(-6,-8,16),(1,.931,.81)),('Sky',835,9,(9,-6,10),(.79,.871,1)),('Window',2160,6,(-2,6,13),(1,.883,.713)),('Bounce',168,7,(-1,-10,3),(1,.833,.674))]:
 dat=bpy.data.lights.new(name,'AREA');dat.energy=watts;dat.color=tint;dat.size=size;dat.shape='DISK'
 o=bpy.data.objects.new(name,dat);stage.objects.link(o);o.location=loc;o.rotation_euler=(Vector((0,0,3.91))-Vector(loc)).to_track_quat('-Z','Y').to_euler()
floor=box(stage,'Seamless table',0,0,-.202,550,550,.4,'f6ecdc',.01)
paper=floor.data.materials[0];nn=paper.node_tree;pr=nn.nodes.get('Principled BSDF')
for nm in ['Normal','Base Color']:nn.links.remove(pr.inputs[nm].links[0])
pr.inputs['Base Color'].default_value=(.766,.732,.665,1)
pr.inputs['Emission Color'].default_value=(.859,.822,.748,1)
pr.inputs['Emission Strength'].default_value=.38
# Keep the full contact shadow under the model. Fade the distant tabletop into the warm cyclorama.
wp=nn.nodes.new('ShaderNodeNewGeometry')
length=nn.nodes.new('ShaderNodeVectorMath');length.operation='LENGTH'
nn.links.new(wp.outputs['Position'],length.inputs[0])
fade=nn.nodes.new('ShaderNodeMapRange')
for i,x in enumerate([8,32,.38,1.264],1):fade.inputs[i].default_value=x
nn.links.new(length.outputs['Value'],fade.inputs[0]);nn.links.new(fade.outputs[0],pr.inputs['Emission Strength'])
sc.world=bpy.data.worlds.new('Gallery');sc.world.use_nodes=True
bg=sc.world.node_tree.nodes.get('Background');bg.inputs[0].default_value=(.926,.954,1,1);bg.inputs[1].default_value=.415
sc.render.engine='CYCLES';sc.cycles.samples=14;sc.cycles.use_denoising=True
sc.cycles.max_bounces=5;sc.cycles.diffuse_bounces=3;sc.cycles.glossy_bounces=2
sc.render.resolution_x=1920;sc.render.resolution_y=1440;sc.render.resolution_percentage=100
sc.view_settings.view_transform='Khronos PBR Neutral';sc.view_settings.exposure=-.716
sc.camera=cams['Gate'];sc.render.filepath='//Gate.png'
for screen in bpy.data.screens:
 for a in screen.areas:
  if a.type=='VIEW_3D':
   sp=a.spaces.active;sp.region_3d.view_perspective='CAMERA';sp.overlay.show_overlays=False;sp.shading.color_type='MATERIAL';sp.shading.show_cavity=True;sp.shading.cavity_type='BOTH'
bpy.ops.object.select_all(action='DESELECT')
if os.getenv('BUILD'):
 bpy.ops.wm.save_as_mainfile(filepath=str(root/'model'/'001-Gate.blend'),compress=True)
 exec((src/'extract.py').read_text())
if os.getenv('FAST'):
 sc.cycles.samples=5;sc.render.resolution_percentage=51
for key in os.getenv('VIEWS','Gate').split():
 sc.camera=cams[key];floor.hide_render=key in ['Front','Left','Right']
 sc.render.filepath=str(root/(('checks/draft-' if os.getenv('FAST') else '')+key+'.png'))
 bpy.ops.render.render(write_still=True)
