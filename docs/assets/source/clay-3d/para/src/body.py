# Union across both hips and shoulders. Smooth only the skin, keeping the claws separate.
parts=[body]+[o for o in deforms if o.name.startswith(('04  Haunch','05  Arm'))]
for ob in parts:del deforms[ob]
body=fuse('01  Continuous skin • 4 limbs, spine and tail',parts,.033,11)
a=pts(body);a[:,2]=np.where(a[:,2]<.014,.001,a[:,2])
x,y,z=a.T;lat=abs(y)
# Cut soft shallow toe grooves and ankle folds through the upper clay surface.
a[:,2]-=(.065*gauss((abs(lat-1.031)-.238)/.046)*step(.064,.69,x)*step(.22,.55,z)*step(.91,.7,z))
ring=gauss((z-.818+.043*np.sin(x*8))/.047)*step(.27,-.19,x)*step(-1.92,-1.1,-abs(x))
a[:,1]-=.016*ring*np.sign(y)*(lat-1.031)*2
body.data.vertices.foreach_set('co',a.ravel());body.data.update()
# Soft membership for the large thighs, free forearms and the blended shoulders.
yy=np.abs(y)
legzone=step(.59,1.27,yy)*step(4.20,2.91,z)*step(.98,.474,x)*step(-1.96,-1.08,x)
legzone=np.maximum(legzone,step(2.82,2.204,z)*step(.32,.601,yy)*step(1.58,1.077,x))
legzone=np.maximum(legzone,step(2.26,1.75,z))*step(-1.991,-1.468,x)
armlimit=step(1.155,1.47,x)*step(4.113,3.49,z)
armzone=step(.70,1.179,yy)*armlimit
armzone=np.maximum(armzone,step(2.07,2.412,x)*step(3.49,3.008,z)*step(.19,.5,yy))
armzone=np.maximum(armzone,step(1.37,1.535,x)*step(3.17,2.973,z)*step(.63,1.01,yy))
# Let the free parts of the elbow retain their mass.
armzone=np.maximum(armzone,step(.924,1.079,yy)*armlimit*step(3.785,3.502,z))
wt={key:val*(1-legzone)*(1-armzone) for key,val in torso(x,y,z).items()}
for s,l in S:
 d=legzone*(s*y>0)
 heel=step(1.075,.494,z);knee=step(1.44,2.55,z)
 hip=step(2.74,4.153,z)*.85
 wt['Foot.'+l]=d*heel
 wt['Shin.'+l]=d*(1-heel)*(1-knee)
 wt['Thigh.'+l]=d*knee*(1-hip)
 wt['Hips']+=d*hip
 side=armzone*(s*y>0)
 f=step(-.28,.34,x-1.836-(z-3.185)*1.205);b=step(2.254,2.634,x)
 wt['UpperArm.'+l]=side*(1-f)
 wt['Forearm.'+l]=side*f*(1-b)
 wt['Hand.'+l]=side*f*b
# diffuse weights along actual manifold edges, not between opposing surfaces of a fold
edge=np.empty(2*len(body.data.edges),np.int32);body.data.edges.foreach_get('vertices',edge)
left,right=edge.reshape(-1,2).T;neighbors=np.concatenate([left,right]);other=np.concatenate([right,left])
count=np.bincount(neighbors,minlength=len(x))
def blur(f,rep):
 for _ in range(rep):f=.36*f+.64*np.bincount(neighbors,weights=f[other],minlength=len(x))/np.maximum(1,count)
 return f
mat=np.array([blur(f,10) for f in wt.values()])
mat[mat<.002]=0
keep=np.argsort(mat,axis=0)[:-4];np.put_along_axis(mat,keep,0,axis=0)
mat/=mat.sum(axis=0)
weights=dict(zip(wt.keys(),mat));bind(body,weights)
c=striped(basegreen(x,y,z),x,y,z)
tail_mid=np.interp(x,[-5.4,-4.5,-3.76,-3,-2.36,-1.77,-1.22,-.56,.14,.77,1.39,1.9,2.26,2.65,3.1],[2.18,2.04,2.12,2.3,2.56,2.82,2.98,2.985,3.025,3.118,3.31,3.53,3.77,4.05,4.8])
u=x+.42*(z-tail_mid)+.16*y**2
bars=step(.255,.792,np.cos(2*pi*(u*1.36-.076*u**2)))*step(-1.76,-2.42,x)
c=mix(c,'657C28',bars*.72)
border=lat-np.interp(z,[3.45,4.05,4.68,5.18,5.7],[.66,.48,.311,.286,.38])
q=np.minimum(z-tail_mid,np.maximum(np.maximum(border,2.50-x),3.44-z))
belly=1-step(.411,.892,lat)*step(-2.05,-1.49,x)*step(1.17,.48,x)
belly*=1-step(.56,.842,lat)*step(1.11,1.52,x)
belly*=np.maximum(step(1.79,2.133,z),step(-1.48,-1.99,x))
c=mix(c,'DB9626',step(.14,.012,q)*belly)
c=mix(c,'FFC349',step(.037,-.065,q)*belly)
c=mix(c,'A3AE42',armzone*.59)
c=mix(c,'A3A339',step(2.422,.75,z)*.49)
# Pigment rubbed thin along the upper back, with a small cluster of warm flecks on each flank.
for cx,cz,r in [(-.895,3.41,.091),(-1.09,3.279,.054),(-.857,3.182,.049),(-1.206,3.48,.034),(-2.226,2.824,.061),(-2.404,2.742,.03)]:
 c=mix(c,'E8C858',step(r+.024,r-.019,np.hypot(x-cx,z-cz))*step(.36,.687,lat)*.79)
c=mix(c,'BBC353',step(4.61,5.45,z)*step(1.92,1.1,x)*.44)
c*=np.maximum(.83,1-.23*ring)[:,None]
tint(body,mottled(c,x,y,z))
log('Joined skin',len(x))
