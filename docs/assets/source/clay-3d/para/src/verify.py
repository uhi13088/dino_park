import bpy,math
from mathutils import Vector
sc=bpy.context.scene;rig=next(o for o in sc.objects if o.type=='ARMATURE')
print('CONTROLS',rig.mode,rig.name,rig.animation_data.action.name,'collections',[(c.name,c.is_visible,len(c.bones)) for c in rig.data.collections])
print('UI',[(s.name,[a.spaces.active.mode for a in s.areas if a.type=='DOPESHEET_EDITOR']) for s in bpy.data.screens if s.name.startswith(('Layout','Animation'))])
print('STUDIO',[(c.name,c.hide_render,c.hide_get()) for c in sc.objects if c.type=='CAMERA'])
print('ACTIONS',[(a.name,a.frame_range[:],a.use_fake_user) for a in bpy.data.actions])
issues=[]
for a in bpy.data.actions:
 rig.animation_data.action=a;rig.animation_data.action_slot=a.slots[0]
 length=int(a.frame_end-1);sc.frame_set(1)
 r=rig.pose.bones['Root'].head.copy()
 bones={b.name:b.matrix.copy() for b in rig.pose.bones}
 err=0;maxstep=0;minz=100;prev={}
 for i in range(length+1):
  sc.frame_set(i+1)
  dg=bpy.context.evaluated_depsgraph_get()
  for j,side in enumerate(['R','L']):
   foot=rig.pose.bones['Foot.'+side];target=rig.pose.bones['Foot_IK.'+side];err=max(err,(target.head-foot.head).length)
   if side in prev:maxstep=max(maxstep,(prev[side]-foot.head).length)
   prev[side]=foot.head.copy()
   if a.name=='Walk_Forward' and ((i/32+j*.5)%1)<=.5:
    t=(i/32+j*.5)%1
    assert abs(foot.head.x-(-.481+i*.15+1.2-4.8*t))<.00001
   for obj in (x for x in sc.objects if (x.name.startswith("01  Continuous") and j==0) or (x.name.startswith("Claw ") and x.name.endswith(side))):
    minz=min(minz,min(p[2] for p in obj.evaluated_get(dg).bound_box))
 delta=rig.pose.bones['Root'].head-r
 loop=max(abs((b.matrix[row][col]-bones[b.name][row][col])-(delta[row] if col==3 and row<3 else 0)) for b in rig.pose.bones for row in range(4) for col in range(4))
 print(a.name,'ground',minz,'max step',maxstep,'target error',err,'distance',delta.length,'loop error',loop)
 if loop>.00001 or err>.00001 or minz<-.0001: issues.append((a.name,err,minz,loop))
assert not issues,issues
