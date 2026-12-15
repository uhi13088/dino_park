import bpy,math,sys,os,json
from pathlib import Path
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view
root=Path(__file__).parent.parent;sc=bpy.context.scene
sc.render.use_persistent_data=True;sc.cycles.max_bounces=3
rig=next(o for o in sc.objects if o.type=='ARMATURE')
for ob in sc.objects:ob.hide_set(False)
def setup(act,f,cam,w,h,n):
 a=bpy.data.actions[act];rig.animation_data.action=a;rig.animation_data.action_slot=a.slots[0]
 sc.frame_set(int(f),subframe=f-int(f));sc.camera=next(c for c in sc.objects if c.type=='CAMERA' and c.name.startswith(cam))
 sc.render.resolution_x=w;sc.render.resolution_y=h;sc.cycles.samples=n
 sc.render.image_settings.file_format='PNG';sc.render.image_settings.color_mode='RGBA';sc.render.resolution_percentage=100
def render(file):
 sc.render.filepath=str(root/file);bpy.ops.render.render(write_still=True)
if 'park' in sys.argv:
 for o in sc.objects:
  if o.name=='Cyclorama':o.hide_render=True
 sc.render.film_transparent=True
 a=math.radians(11);e=math.atan(.5);width=13.18
 look=Vector((math.sin(a)*math.cos(e),-math.cos(a)*math.cos(e),math.sin(e)))
 pose=(-look).to_track_quat('-Z','Y');u=pose@Vector((1,0,0));v=pose@Vector((0,1,0))
 track={}
 for name,k in [('Walk',12),('Idle',12),('Greet',16),('Run',10),('Graze',18),('Nap',20)]:
  frames=[]
  for j in range(k):
   frame=1+j*(bpy.data.actions[name].frame_end-1)/k
   path='park/png/'+name+'-%02d.png'%(j+1)
   frames.append({'source':frame,'file':path})
   if (root/path).exists():continue
   setup(name,frame,'04',384,256,5);sc.camera.data.ortho_scale=width
   sc.camera.location=look*25+v*(91*width/384)-u*.23
   sc.camera.rotation_euler=pose.to_euler()
   render(path)
  track[name]=frames
 (root/'checks'/'frames.json').write_text(json.dumps(track))
elif 'photos' in sys.argv:
 for act,f,cam,photo,w,h,samples in [('Idle',36,'01','Portrait',1536,1216,18),('Greet',30,'04','Hello',1136,932,13),('Nap',61,'01','Rest',930,754,10),('Graze',43,'02','Graze',910,748,10)]:
  setup(act,f,cam,w,h,samples);render('render/'+photo+'.png')
else:
 for act,f,cam,label in [('Graze',39,'01','low'),('Nap',55,'01','nap'),('Run',16,'01','fast2'),('Idle',1,'05','back')]:
  setup(act,f,cam,560,452,4);render('checks/'+label+'.png')
