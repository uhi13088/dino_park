from mathutils import Euler
rig.animation_data_create()
def pose(n,xyz=(0,0,0),loc=None,scaling=None):
 b=bones[n];base=b.bone.matrix_local.to_3x3()
 b.rotation_quaternion=(base.transposed()@Euler(tuple(rad(angle) for angle in xyz),'XYZ').to_matrix()@base).to_quaternion()
 if loc is not None:b.location=base.transposed()@Vector(loc)
 if scaling is not None:b.scale=scaling
def keyframe(i):
 for n,g in groups.items():
  if g=='Mechanics':continue
  b=bones[n];b.keyframe_insert('rotation_quaternion',frame=i,group=n)
  if n in ('Root','Hips') or g=='Feet' or n.startswith(('Brow','Cheek','Blink','LowerLid')):b.keyframe_insert('location',frame=i,group=n)
  if n.startswith('Eye'): b.keyframe_insert('scale',frame=i,group=n);b.keyframe_insert('location',frame=i,group=n)
def blink(frame,peak):
 return .94*max(0,cos(min(pi,abs(frame-peak)*pi/3.4)*.5))**2
def expression(l,shut=0,happy=0,gaze=0):
 s=-1 if l=='R' else 1
 pose('Eye.'+l,(0,0,gaze*4),loc=(-.097*shut**2,-.084*s*shut**2,-.004*shut),scaling=(1,1,1))
 lift=.075*happy
 pose('Cheek.'+l,loc=(.014*happy,.028*happy*s,lift))
 for n in ['Blink.','LowerLid.']:
  close=min(1,shut*1.066+(.135*happy if n=='LowerLid.' else 0))
  # The upper lid travels over the full corneal bulge before meeting the lower lid.
  pose(n+l,loc=Vector(lid_pose[n+l])*close+Vector((.756,s*.65,0))*.027*sin(close*pi))
def idle(i):
 a=2*pi*i/72;t=sin(a);g=(.5-.5*cos(a))**2;look=sin(a-.63)
 pose('Root',loc=(0,0,0));pose('Hips',(.52*look,0,.72*t),(0,.07*look,.044*t-.022))
 pose('Spine',(0,-1.73*t,.95*look));pose('Neck',(1.7*t,-2.48*t,-3.5*g))
 pose('Head',(-4.74*g,2.61*sin(a-.77)-4*g,-12*g))
 pose('Jaw',(0,3.97*(.5-.5*cos(a))**6,0))
 for j in range(1,5):pose('Tail.0'+str(j),(0,1.66*sin(a-.54*j),3.75*sin(a-.66*j)))
 for s,l in S:
  pose('Foot_IK.'+l,loc=(0,0,0))
  pose('UpperArm.'+l,(s*1.2*t,4.25*sin(a-.41),-.9*s*look))
  pose('Forearm.'+l,(0,3.3*sin(a-.71),0));pose('Hand.'+l,(0,4.8*sin(a-.91),0))
  pose('Brow.'+l,(0,s*4.2*g,0),(0,0,max(0,-s)*.049*g))
  shut=blink(i,20)
  expression(l,shut,.27*g,look*.05)
def walk(i,travel=False):
 t=i/32;a=2*pi*t;push=sin(2*a);mid=-cos(2*a);swing=sin(a)
 pose('Root',loc=(4.8*t if travel else 0,0,0))
 pose('Hips',(1.33*swing,1.02*push,3.18*cos(a)),(0,-.134*swing,-.068+.072*mid))
 pose('Spine',(-1.8*swing,2.95+2.18*sin(2*a-.51),-5.68*cos(a)))
 pose('Neck',(1.1*swing,2.34*cos(2*a-.7),2.37*cos(a-.38)))
 pose('Head',(-1.74*swing,-3.52-1.73*sin(2*a+.22),-2.4*sin(a-.22)))
 pose('Jaw',(0,.76*(1+sin(2*a)),0))
 for j in range(1,5):pose('Tail.0'+str(j),(0,1.47*sin(2*a-.85*j),4.42*sin(a-.64*j+.25)))
 for s,l in S:
  phase=(t+(.5 if s>0 else 0))%1
  if phase<=.5:
   x=1.2-4.8*phase;lift=0;pitch=0;lateral=0
  else:
   q=(phase-.5)*2;lift=.507*sin(pi*q)**2
   x=2.4*(6*q*q-4*q**3-q)-1.2
   pitch=min(35*lift,sin(2*pi*q)*11.8*sin(pi*q));lateral=.098*sin(pi*q)**2
  pose('Foot_IK.'+l,(0,pitch,0),(x,lateral*s,lift))
  pose('UpperArm.'+l,(s*(3+2*sin(a)),s*-14.5*cos(a-.28),s*1.05))
  pose('Forearm.'+l,(0,3.94+s*8.9*sin(a-.71),0))
  pose('Hand.'+l,(0,s*10.9*cos(a-.946),0))
  expression(l,0,.1)
  pose('Brow.'+l,loc=(0,0,.017*sin(2*a)))
def smooth(a,b,x):
 f=max(0,min(1,(x-a)/(b-a)));return f*f*(3.-2*f)
def window(t,a,b,c,d):return smooth(a,b,t)*smooth(d,c,t)
def trot(i):
 # A short suspension phase precedes each contact. Flat soles over 40% of the stride.
 t=i/20;ph=2*pi*t;swing=sin(ph+.31);flight=cos(2*ph+.2*pi)
 pose('Root',loc=(0,0,0))
 pose('Hips',(2.24*swing,3+1.62*sin(2*ph),4.6*cos(ph)),(0,-.102*swing,-.17+.105*flight))
 pose('Spine',(-2.7*swing,7+2.4*sin(2*ph-.48),-7.4*cos(ph)))
 pose('Neck',(.8*swing,3.7*cos(2*ph-.62),2.4*cos(ph-.35)))
 pose('Head',(-2*swing,-7-2.15*sin(2*ph+.37),-3.1*sin(ph-.22)))
 pose('Jaw',(0,2.6+1.95*sin(2*ph+.26),0))
 for j in range(1,5):pose('Tail.0'+str(j),(0,1.77*sin(2*ph-.92*j),4.93*sin(ph-.74*j+.33)))
 for s,l in S:
  a=(t+(.5 if s>0 else 0))%1
  if a<=.4:
   x=1.27-6.35*a;lift=0;pitch=0;lat=0
  else:
   u=(a-.4)/.6;q=sin(pi*u)**2
   x=-1.27+6.35*(3*u*u-2*u*u*u-.6*u)
   lift=.71*q;pitch=min(34*lift,17*sin(2*pi*u)*sin(pi*u));lat=.095*q
  pose('Foot_IK.'+l,(0,pitch,0),(x,s*lat,lift))
  pose('UpperArm.'+l,(s*4,-6-s*22*cos(ph-.3),-2*s))
  pose('Forearm.'+l,(0,1+s*12*sin(ph-.51),0));pose('Hand.'+l,(0,6+10*s*cos(ph-.4),0))
  expression(l,0,.18);pose('Brow.'+l,loc=(0,0,-.021+.016*sin(2*ph)))
def gesture(kind,i,n):
 # Start and finish at the resting pose. Each action has its own anticipation, hold and release.
 t=i/n;ph=t*2*pi;wave=sin(ph);env=window(t,0,.22,.78,1)
 roll=0;pitch=0;yaw=0;posx=0;posy=0;z=0;spine=0;neck=0;head=0;turn=0;tilt=0;openjaw=0
 tail=0;wag=0;blinkv=0;happy=0;browlift=0;arm=0;elbow=0;wrist=0;reach=0
 if kind=='Graze':
  bend=window(t,.07,.33,.673,.91)
  peer=window(t,0,.115,.18,.31)
  chew=window(t,.307,.38,.822,.91)
  bite=chew*(.5-.5*cos((t-.312)*2*pi*7.1))**1.6
  gulp=window(t,.785,.875,.904,1)
  posx=-.31*bend;z=-.29*bend+.05*gulp
  pitch=5.8*bend;spine=16*bend;neck=35*bend-4*peer-6*gulp
  head=-16*bend+8*peer+4*bite-5.4*gulp
  turn=-6.0*env+2.2*sin(3*ph)*chew;tilt=2.5*chew
  openjaw=14*bite+1.3*chew;roll=1.8*wave
  blinkv=max(blink(i,19),blink(i,76))
  happy=.59*chew;browlift=.042*peer-.024*bend
  arm=4.3*bend;elbow=-17*bend-2.8*bite;wrist=6*bend
  tail=-1.16*bend;wag=2.65*env
 if kind=='Nap':
  curl=window(t,.061,.27,.748,.95)
  breath=sin(3*ph-.8)*curl
  z=-.754*curl+.04*breath;posx=-.512*curl
  pitch=-3.8*curl;spine=8.74*curl-1.56*breath
  neck=18.7*curl-1.6*breath;head=21*curl+2.11*breath
  tilt=-11.5*curl;turn=-17*curl
  blinkv=max(.94*window(t,.145,.227,.789,.876),blink(i,10),blink(i,n-8))
  happy=.37*curl;openjaw=1.16*(curl+.8*breath);browlift=-.037*curl
  arm=-12.1*curl;elbow=-6.6*curl;wrist=9*curl
  tail=-3.07*curl;wag=5.27*curl
 if kind=='Greet':
  gather=window(t,.032,.139,.162,.263)
  turnhead=window(t,.085,.279,.692,.956)
  chirp=window(t,.24,.335,.408,.518)
  nod=window(t,.46,.57,.6,.72)
  chirp2=window(t,.545,.64,.69,.802)
  posy=-.171*turnhead;z=-.139*gather+.084*chirp-.079*nod+.03*chirp2
  roll=1.6*turnhead;pitch=2.9*gather-2.02*chirp
  yaw=-3.59*turnhead;spine=2*gather-2.7*chirp+1.96*nod
  neck=-4*turnhead+6.4*nod
  head=6*gather-8.2*chirp+6*nod-3*chirp2
  turn=-29*turnhead+6.8*chirp2;tilt=10*chirp-9*chirp2
  openjaw=14.4*chirp+8.2*chirp2
  blinkv=max(blink(i,13),blink(i,46));browlift=.06*turnhead-.03*nod
  happy=turnhead;arm=-8*turnhead;elbow=-9*turnhead;wrist=-8*turnhead
  reach=window(t,.215,.367,.661,.806)
  tail=.72*turnhead;wag=6.72*turnhead
 pose('Root',loc=(0,0,0))
 pose('Hips',(roll,pitch,yaw),(posx,posy,z))
 pose('Spine',(0,spine,.182*turn))
 pose('Neck',(.33*tilt,neck,.29*turn))
 pose('Head',(.72*tilt,head,.71*turn))
 pose('Jaw',(0,openjaw,0))
 for j in range(1,5):
  bend=tail*(.86 if j<3 else .59)
  pose('Tail.0'+str(j),(0,bend+.96*env*sin(2*ph-.59*j),wag*(.81*sin(1.84*ph-.664*j)+.25)))
 for s,l in S:
  pose('Foot_IK.'+l,loc=(0,0,0))
  hello=reach if s<0 else 0
  pose('UpperArm.'+l,(s*(4*env+12*hello),arm-15*hello+1.93*s*env*wave,3.1*env*s))
  pose('Forearm.'+l,(0,elbow-13*hello,-4.12*s*hello))
  pose('Hand.'+l,(6*hello*sin(5*ph),wrist-14*hello+11*hello*sin(5*ph),3*hello))
  expression(l,blinkv,happy,turn/29)
  pose('Brow.'+l,(0,4*happy*s,0),(0,0,browlift+max(0,-s)*.026*happy))

actions={}
for name,count,make in [('Idle',72,idle),('Walk',32,walk),('Walk_Forward',64,lambda i:walk(i,True)),('Run',20,trot),('Graze',96,lambda i:gesture('Graze',i,96)),('Nap',120,lambda i:gesture('Nap',i,120)),('Greet',80,lambda i:gesture('Greet',i,80))]:
 act=bpy.data.actions.new(name);act.use_fake_user=True;act.use_frame_range=True;act.frame_start=1;act.frame_end=count+1;act.use_cyclic=name!='Walk_Forward'
 rig.animation_data.action=act
 for i in range(count+1):
  if name=='Idle' and i%3 and not 16<=i<=24:continue
  make(i);keyframe(i+1)
 for layer in act.layers:
  for strip in layer.strips:
   for bag in strip.channelbags:
    for fc in bag.fcurves:
     for k in fc.keyframe_points:k.interpolation='BEZIER' if name=='Idle' else 'LINEAR'
 actions[name]=act
 log('Action',name,len(act.slots))
def action(name,frame=1):
 rig.animation_data.action=actions[name]
 rig.animation_data.action_slot=actions[name].slots[0]
 sc.frame_start=1;sc.frame_end=int(actions[name].frame_end)-1
 sc.frame_set(frame);bpy.context.view_layer.update()
def verify():
 action('Walk_Forward')
 maxerr=maxslide=0;minz=100;contact=0;soles=[]
 vertex_sets={}
 for s,l in S:
  vertex_sets[l]=body
 for i in range(65):
  sc.frame_set(i+1);dg=bpy.context.evaluated_depsgraph_get()
  for s,l in S:
   foot=bones['Foot.'+l];ctrl=bones['Foot_IK.'+l]
   maxerr=max(maxerr,(ctrl.head-foot.head).length)
   phase=(i/32+(.5 if s>0 else 0))%1
   p=pts(body.evaluated_get(dg));p=p[p[:,1]*s>0]
   minz=min(minz,p[:,2].min())
   if phase<=.5:
    contact+=1
    soles.append(p[:,2].min())
    maxslide=max(maxslide,abs(foot.head.x-(-.481+i*.15+1.2-4.8*phase)),abs(foot.head.y-s*1.027))
 log('IK error',maxerr,'slide',maxslide,'sole height range',min(soles),max(soles),'min sole Z',minz,'contacts',contact)
 action('Idle')
verify()
