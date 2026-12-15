def area(n,xyz,power,size,col,target=(0,0,3.45)):
 d=bpy.data.lights.new(n,'AREA');d.energy=power;d.color=col;d.shape='DISK';d.size=size
 o=bpy.data.objects.new(n,d);studio.objects.link(o);o.location=xyz
 o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()
area('01 / Silkbox',(.3,-6,12.5),1810,4.85,(1,.87,.71))
area('02 / Cool fill',(6,6,7),575,6,(.71,.88,1))
area('03 / Apricot rim',(-5,4,8),2270,3.3,(1,.78,.46))
area('04 / Eye light',(8,-5,5),220,4.1,(1,.9,.74))
world=bpy.data.worlds.new('Sky • porcelain');world.use_nodes=True
bg=world.node_tree.nodes.get('Background');bg.inputs[0].default_value=(.72,.84,1,1);bg.inputs[1].default_value=.29
sc.world=world
bpy.ops.mesh.primitive_plane_add(size=2000,location=(0,0,-.012))
plane=bpy.context.object;plane.name='Cyclorama';studio.objects.link(plane);sc.collection.objects.unlink(plane)
plane.data.materials.append(paint('Linen','E2DACA',.89))
def cam(n,az,el,scale,focus=(-.19,0,3.73)):
 c=bpy.data.cameras.new(n);c.type='ORTHO';c.ortho_scale=scale;c.clip_end=2000
 obj=bpy.data.objects.new(n,c);studio.objects.link(obj)
 vec=Vector((sin(rad(az))*cos(rad(el)),-cos(rad(az))*cos(rad(el)),sin(rad(el))))*28.
 obj.location=Vector(focus)+vec;obj.rotation_euler=(-vec).to_track_quat('-Z','Y').to_euler()
 return obj
hero=cam('01 • Portrait',30,11,11.65,(-.205,0,3.69))
side=cam('02 • Profile',0,4.5,11.85,(-.48,0,3.7))
front=cam('03 • Front',90,3,10.65,(0,0,3.74))
park=cam('04 • Park',45,26.565,11.65,(-.17,0,3.75))
rear=cam('05 • Reverse',-144,10,11.85,(-.35,0,3.64))
nt=plane.data.materials[0].node_tree
pbs=nt.nodes.get('Principled BSDF')
pbs.inputs['Emission Color'].default_value=(.82,.79,.685,1)
pbs.inputs['Emission Strength'].default_value=.024
sc.camera=hero
sc.render.engine='CYCLES';sc.cycles.samples=6;sc.cycles.use_denoising=True;sc.cycles.max_bounces=3;sc.cycles.diffuse_bounces=2;sc.cycles.glossy_bounces=1;sc.cycles.transmission_bounces=0
sc.render.use_persistent_data=True
sc.view_settings.view_transform='Khronos PBR Neutral'
sc.view_settings.exposure=-.56
sc.render.resolution_percentage=100;sc.render.fps=24
def shot(which,path,w=700,h=574,spp=5):
 sc.camera=which;sc.render.resolution_x=w;sc.render.resolution_y=h;sc.cycles.samples=spp;sc.render.filepath=str(HERE/path)
 bpy.ops.render.render(write_still=True)
 log('Shot',path)
# A warm graduated sweep that still receives light and shadows
geo=nt.nodes.new('ShaderNodeNewGeometry');geo.location=(-1050,300)
dist=nt.nodes.new('ShaderNodeVectorMath');dist.operation='LENGTH';dist.location=(-850,300)
nt.links.new(geo.outputs['Position'],dist.inputs[0])
fall=nt.nodes.new('ShaderNodeMapRange');fall.location=(-610,300)
fall.inputs['From Min'].default_value=2;fall.inputs['From Max'].default_value=18
fall.inputs['To Min'].default_value=0;fall.inputs['To Max'].default_value=1.32
nt.links.new(dist.outputs['Value'],fall.inputs['Value'])
ray=nt.nodes.new('ShaderNodeLightPath');ray.location=(-630,0)
mult=nt.nodes.new('ShaderNodeMath');mult.operation='MULTIPLY';mult.location=(-389,200)
nt.links.new(fall.outputs[0],mult.inputs[0]);nt.links.new(ray.outputs[0],mult.inputs[1])
nt.links.new(mult.outputs[0],pbs.inputs['Emission Strength'])
pbs.inputs['Emission Color'].default_value=(.86,.88,.78,1)
