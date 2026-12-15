data=bpy.data.armatures.new('Para • Skeleton')
rig=bpy.data.objects.new('Para • Controls',data);ctl.objects.link(rig)
active(rig);rig.show_in_front=True;data.display_type='STICK'
bpy.ops.object.mode_set(mode='EDIT')
groups={}
def bone(name,hd,tl,parent=None,group='Spine',deform=True):
 b=data.edit_bones.new(name);b.head=hd;b.tail=tl;b.use_deform=deform
 if parent:b.parent=data.edit_bones[parent]
 if abs((b.tail-b.head).normalized().z)<.985:b.align_roll(Vector((0,0,1)))
 else:b.align_roll(Vector((0,1,0)))
 groups[name]=group
bone('Root',(0,0,.037),(1.1,0,.037),group='Move',deform=False)
bone('Hips',(-.428,0,3.56),(.51,0,3.69),'Root','Move')
bone('Spine',(.14,0,3.68),(1.972,0,3.877),'Hips')
bone('Neck',(1.972,0,3.877),(2.369,0,5.585),'Spine')
bone('Head',(2.369,0,5.585),(3.726,0,5.768),'Neck')
bone('Jaw',(2.647,0,5.603),(4.167,0,5.264),'Head','Face')
tails=[(-1.19,0,3.376),(-2.333,0,2.863),(-3.345,0,2.455),(-4.178,0,2.236),(-5.337,0,2.19)]
for i in range(4):
 bone('Tail.0'+str(i+1),tails[i],tails[i+1],('Tail.0'+str(i)) if i else 'Hips','Tail')
for s,l in S:
 h,k,a=hips[l];tip=(.786,s*1.027,.217)
 bone('Thigh.'+l,h,k,'Hips','Mechanics')
 bone('Shin.'+l,k,a,'Thigh.'+l,'Mechanics')
 bone('Foot.'+l,a,tip,'Shin.'+l,'Mechanics')
 bone('Foot_IK.'+l,a,tip,'Root','Feet',False)
 h,k,a=arms[l]
 bone('UpperArm.'+l,h,k,'Spine','Arms')
 bone('Forearm.'+l,k,a,'UpperArm.'+l,'Arms')
 bone('Hand.'+l,a,(2.728,s*.97,2.47),'Forearm.'+l,'Arms')
 e=Vector(eyes[l])
 for n,off in [('Blink',.195),('LowerLid',-.194),('Cheek',-.38)]:
  c=e+Vector((-.16 if n=='Cheek' else 0,.072*s,off))
  bone(n+'.'+l,c,c+Vector((.14,-s*.152,0)),'Head','Face')
 bone('Eye.'+l,e,e+Vector((.315,.228*s,0)),'Head','Face')
 p=e+Vector((.015,0,.202));bone('Brow.'+l,p,p+Vector((.183,-.245*s,0)),'Head','Face')
bpy.ops.object.mode_set(mode='OBJECT')
bones=rig.pose.bones
for s,l in S:
 ik=bones['Shin.'+l].constraints.new('IK');ik.target=rig;ik.subtarget='Foot_IK.'+l;ik.chain_count=2;ik.iterations=180;ik.use_stretch=False
 # Preserve the forward bend of the knee
 rot=bones['Foot.'+l].constraints.new('COPY_ROTATION');rot.target=rig;rot.subtarget='Foot_IK.'+l;rot.owner_space='POSE';rot.target_space='POSE'
for o,w in deforms.items():
 if callable(w):w=w(*pts(o).T)
 if isinstance(w,str):
  o.vertex_groups.new(name=w).add(list(range(len(o.data.vertices))),1.0,'REPLACE')
 else:
  t=np.sum(list(w.values()),axis=0)
  assert np.max(abs(t-1))<.00005
  for key,weight in w.items():
   g=o.vertex_groups.new(name=key)
   # Group indices by weight for efficiency
   vals=np.rint(np.clip(weight,0,1)*1024).astype('i')
   for i in np.unique(vals):
    if i:g.add(np.flatnonzero(vals==i).tolist(),float(i)/1024,'REPLACE')
 o.parent=rig
 mod=o.modifiers.new('Para • Skin','ARMATURE');mod.object=rig;mod.use_deform_preserve_volume=True
 if o==body:
  sm=o.modifiers.new('Joint volume • relaxed creases','CORRECTIVE_SMOOTH')
  sm.factor=.55;sm.iterations=6;sm.use_pin_boundary=True;sm.smooth_type='LENGTH_WEIGHTED'
# Sculpting controls, wire shapes only used in pose mode
def widget(name,coords,loop=True):
 d=bpy.data.meshes.new(name);d.from_pydata(coords,[(i,(i+1)%len(coords)) for i in range(len(coords) if loop else len(coords)-1)],[])
 return bpy.data.objects.new(name,d)
def loop(name,a,b,plane=0,offset=0):
 arr=[]
 for i in range(40):
  u=i*pi/20
  if plane==0:arr.append((a*cos(u),b*sin(u)+offset,0))
  if plane==1:arr.append((0,a*cos(u)+offset,b*sin(u)))
  if plane==2:arr.append((a*cos(u),offset,b*sin(u)))
 return widget(name,arr)
pad=widget('WGT • Foot',[(-.82,-.50,0),(.82,-.50,0),(.82,1.27,0),(0,1.73,0),(-.82,1.27,0)])
shapes={'Root':loop('WGT • Root',2.28,2.25),'Hips':loop('WGT • Hips',1.846,1.27),'Spine':loop('WGT • Chest',1.32,1.426,2,.82),'Neck':loop('WGT • Neck',.76,.756,2,.755),'Head':loop('WGT • Head',1.64,1.015,1,.608),'Jaw':loop('WGT • Jaw',.74,.224,1,.896)}
for key,col in {'Move':'THEME04','Spine':'THEME09','Feet':'THEME03','Tail':'THEME06','Arms':'THEME10','Face':'THEME02','Mechanics':'THEME13'}.items():
 bc=data.collections.new(key)
 for n,g in groups.items():
  if g!=key:continue
  b=bones[n];bc.assign(b.bone);b.bone.color.palette=col
  b.rotation_mode='QUATERNION'
  if key=='Feet':
   b.custom_shape=pad;b.custom_shape_translation=(0,0,-.512);b.custom_shape_rotation_euler[0]=rad(17.62)
  elif key=='Tail': b.custom_shape=loop('WGT • '+n,.47,.238,1,.453)
  elif n in shapes:b.custom_shape=shapes[n]
  elif key=='Arms':b.custom_shape=loop('WGT • '+n,.337,.246,1,.278)
  elif key=='Face':b.custom_shape=loop('WGT • '+n,.305,.167,2,0)
  b.use_custom_shape_bone_size=False
 if key in ['Mechanics','Face']:bc.is_visible=False
for b in data.bones:
 for c in list(b.collections):
  if c.name not in groups.values(): c.unassign(b)
log('Rig',len(bones))
# Local soft-tissue correctives on the master. Pose drivers are simple numeric expressions.
body.shape_key_add(name='Basis')
ref=pts(body)
xx,yy,zz=ref.T
def muscle(label,name,axis,expression,offset):
 k=body.shape_key_add(name=label)
 k.data.foreach_set('co',(ref+offset).astype('f').ravel())
 d=k.driver_add('value').driver
 d.type='SCRIPTED'
 v=d.variables.new();v.name='flex';v.type='TRANSFORMS';p=v.targets[0];p.id=rig;p.bone_target=name;p.transform_type=axis;p.transform_space='LOCAL_SPACE'
 d.expression=expression
for s,l in S:
 strength=gauss((xx-.014)/.672)*gauss((zz-2.173)/.455)*step(.24,1.315,s*yy)
 muscle('Knee volume.'+l,'Shin.'+l,'ROT_X','min(1.0,max(0,flex)*1.5)',np.stack([.064*strength,s*.133*strength,-.021*strength],1))
 muscle('Ankle padding.'+l,'Foot.'+l,'ROT_X','min(1.0,abs(flex)*1.27)',np.stack([-.045*gauss((xx+.5)/.58),s*.032*gauss((xx+.5)/.58),.014*gauss((xx+.5)/.58)],1)*gauss((zz[:,None]-1.11)/.224)*step(.52,.98,s*yy)[:,None])
facebase=pts(head);hx,hy,hz=facebase.T
head.shape_key_add(name='Basis')
for s,l in S:
 key=head.shape_key_add(name='Cheek dimple.'+l)
 region=gauss((hx-3.076)/.161)*gauss((hz-5.779)/.175)*step(.46,.676,hy*s)
 key.data.foreach_set('co',(facebase+np.stack([-.023*region,-.041*s*region,.032*region],1)).astype('f').ravel())
 d=key.driver_add('value').driver;d.type='SCRIPTED'
 v=d.variables.new();v.name='smile';v.type='TRANSFORMS';p=v.targets[0];p.id=rig;p.bone_target='Cheek.'+l;p.transform_type='LOC_Z';p.transform_space='LOCAL_SPACE'
 d.expression='min(1,max(0,smile*13.25))'
