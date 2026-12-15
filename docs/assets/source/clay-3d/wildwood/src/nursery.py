"""Curved branching silhouettes, tiered boughs and folded leaves. One sculpt per family."""
import clay
from clay import *
zero=np.zeros(3)
def new(key):
 clay.geo=items[key]
 return clay.geo
def roundel(center,ax,s,patina,low=False,name='Cloud'):
 # A gently flattened, scalloped cushion behind each spray.
 u=np.linspace(-1.527,1.541,7 if not low else 6)[:,None]
 t=np.arange(14 if not low else 11)[None,:]*(tau/(14 if not low else 11))
 m=rand(0,tau)
 g=np.cos(u);b=np.sin(u)
 w=(.91+.126*g)*g*(1+.097*np.sin(4*t+m+u*.52)+.063*np.cos(5*t+2*m-u))
 y=b+.093*g*np.sin(4*t+m+1.)+.06*g*np.sin(2*t-m)
 a=axis(ax);v=axis(ax+pi/2)
 q=(w*np.cos(t))[...,None]*s[0]*a+(w*np.sin(t))[...,None]*s[2]*v+y[...,None]*s[1]*Y
 l,mid,hi=map(pigment,patina)
 c=mix(l,mid,smooth((y+.83)/1.18)[...,None])
 c=mix(c,hi,.861*smooth((y-.22)/.83)[...,None])
 shellgrid(center+q,c,name,center)
def blade(origin,d,reach,drop,width,bow,colors,tag='Blades',twist=None,thick=.16):
 # Elliptic cross section with a narrow raised centre line, underside and curved tip.
 side=axis(d+pi/2);front=axis(d)
 u=np.array([0.,.23,.476,.702,.87,.969,1.])
 if twist==None:twist=rand(-.221,.221)
 spine=origin+(u*reach)[:,None]*front+(bow*np.sin(pi*u)-u*u*drop)[:,None]*Y+(twist*reach*np.sin(u*pi*.71))[:,None]*side
 tangent=unit(np.gradient(spine,axis=0))
 up=unit(np.cross(side,tangent))
 across=unit(np.cross(tangent,up))
 w=width*np.array([.238,.79,1.,.927,.635,.274,.022])
 profile=np.array([[-1.,-.075],[-.72,.219],[-.11,.32],[0,.411],[.11,.32],[.72,.211],[1.,-.075],[.57,-thick],[0.,-thick-.114],[-.57,-thick]])
 p=spine[:,None]+w[:,None,None]*(profile[None,:,0:1]*across[:,None]+profile[None,:,1:]*up[:,None])
 low,mid,top=map(pigment,colors)
 c=mix(low,mid,smooth(u/.644)[:,None])
 c=mix(c,top,smooth((u-.422)/.59)[:,None])
 col=c[:,None]*np.array([.774,.981,1.012,1.169,.927,1.04,.869,.648,.675,.695])[None,:,None]
 shellgrid(p,col,tag,spine[:,None]+up[:,None]*w[:,None,None]*.048)
def trunk(h,w,bend,side):
 u=np.array([-.095,.0,.037,.116,.31,.47,.694])
 curve=side[None,:]*bend*(np.sin(u*5.5)-.48*np.sin(u*10.7))[:,None]+h*u[:,None]*Y
 t=np.arange(12)[None,:]*tau/12.
 r=w*np.array([1.62,1.52,1.26,.983,.788,.658,.273])[:,None]*(1+.117*np.cos(5*t)+.068*np.sin(3*t+u[:,None]*6.))
 p=curve[:,None]+r[...,None]*(E*np.cos(t[...,None])+S*np.sin(t[...,None]))
 c=np.array([[73,41,25],[101,51,29],[132,65,31],[154,81,40],[151,76,37],[115,61,31],[75,37,18]])
 shellgrid(p,c[:,None]*(.961+.132*np.cos(t*5+.5))[...,None],'Heartwood',curve[:,None])
 for j in range(5):
  a=axis(j*2.4+.73)
  r0=w*rand(1.67,2.38)
  q=cubic(curve[3],curve[3]+w*.9*a,w*1.14*a+Y*w*.091,r0*a-Y*w*.211,np.linspace(0,1,5))
  cane(q,w*np.array([.416,.509,.425,.271,.094]),'995029','Roots',7,np.cross(a,Y),[.81,1.,.95,.75,.6])
 return curve[4]
palettes=[['154729','49892a','88b92c'],['14462e','287537','72b13b'],['35441c','6c9422','c4ce49'],['194438','2d7243','62af59']]
def canopy(key,kind):
 g=new(key)
 h=3.3 if kind!=1 else 3.64
 root=trunk(h,.314 if kind==0 else .271,.132,axis(kind+1.4))
 phases=[0.,.59,1.88]
 # Lower crowns sit on widely splayed branches. Large lateral leaves carry the silhouette.
 m=5 if kind!=1 else 4
 for j in range(m+1):
  top=j==m;a=tau*j/m+phases[kind]+rand(-.21,.21)
  r0=rand(.69,.907) if not top else .107
  center=axis(a)*r0+Y*h*(rand(.525,.679) if not top else .833)
  if kind==2:
   center=axis(a)*r0*1.217+Y*h*(.86 if top else .676+.077*sin(a))
  span=rand(.641,.806) if not top else (.974 if kind!=1 else .878)
  if kind==1:span*=.929
  limb=cubic(root-Y*.14,root+axis(a)*.219+Y*.51,center-Y*.521,center,np.linspace(0,1,6))
  cane(limb,np.array([.198,.176,.154,.123,.082,.051]),'9b542b','Bough',8,axis(a+pi/2),[.692,.956,1.,.943,.801,.681])
  ink=[[1,0,1,0,0,0],[3,1,0,3,1],[0,2,0,2,0,2]][kind][j]
  paper=palettes[ink]
  if kind==2:
   span*=1.06
   roundel(center,a,[span,.355*span,span*1.04],paper)
   for k in range(7):
    az=a+k*tau/7
    near=center+axis(az)*span*.65+Y*span*.073
    swatch=palettes[2 if k%2 else 0]
    roundel(near,az,[span*.409,span*.324,span*.488],swatch,True)
    for t in [-.61,.0,.548]:
     blade(near+Y*.189*span,az+t,span*rand(.366,.52),span*rand(.121,.35),span*.146,span*.146,[swatch[1],pigment(swatch[1])*1.18,swatch[2]],'Scallops')
   for k in range(5):
    az=a+2.4*k
    blade(center+Y*span*.339,az,span*.669,.089*span,.266*span,.189*span,paper,'Crown')
   continue
  roundel(center,a,[span,.569*span,1.033*span],paper)
  # The plates rise from just inside each canopy and overlap visibly from above.
  cnt=9 if top else 7
  for k in range(cnt):
   az=a+(k/cnt)*tau+rand(-.109,.109)
   origin=center+Y*(span*rand(.055,.233))
   l=rand(1.,1.176)
   blade(origin,az,span*l,span*rand(.264,.604),span*rand(.327,.439),span*rand(.313,.461),[paper[0],pigment(paper[1])*1.061,pigment(paper[2])*.873],'Leaf tier',thick=.238)
  if kind==0 and not top and j in [1,3,4]:
   for side in [-.211,.078,.223]:
    pos=center+axis(a+side)*span*.959-Y*span*(.238+.044*cos(side*16.))
    pod(pos,[.079,.107,.085],'f29422' if side>.0 else 'e8681d','Fruit',8,5)
  for k in range(7 if top else 5):
   az=a+k*2.394+.35
   origin=center+Y*span*.493
   blade(origin,az,span*rand(.652,.852),span*.168,span*rand(.228,.371),span*rand(.17,.313),[pigment(paper[1])*.881,pigment(paper[1])*1.152,pigment(paper[2])*.958],'Tips')
  # Sprigs in the shade beneath the main boughs.
  if not top:
   for k in [-1,0,1]:
    az=a+k*.478+.19
    blade(center+axis(a)*span*.42-Y*span*.076,az,span*.598,span*.489,span*.198,span*.099,palettes[1 if kind==0 else 3],'Tips')
 return g
def fir(key,kind):
 h=4.1
 g=new(key)
 trunk(h,.217,.023,S)
 cane(np.stack([Y*.15,Y*h*.346,Y*h*.77,Y*h*.954]),[.192,.178,.101,.036],'72401f','Spire',8)
 for k in range(5):
  y=(.295+.133*k)*h
  r=(.29-.038*k)*h*(1 if kind==0 else .876)
  origin=Y*y;sz=(.194-.014*k)*h
  count=9-k
  samples=count*4
  az=np.arange(samples)[None,:]*tau/samples+(.282*k)
  lobe=(np.cos(np.arange(samples)*tau/4)+1)*.5
  rr=np.array([.078,.586,.812,.91,.747,.485,.204,.011])[:,None]
  theta=az+.09*rr
  length0=r*rr*(.921+.131*lobe+.056*np.sin(3*az))
  rise=sz*np.array([-.176,-.302,-.375,-.27,.057,.459,.846,1.068])[:,None]-rr**2*lobe*.19*sz
  q=(length0*np.cos(theta))[...,None]*E+(length0*np.sin(theta))[...,None]*S+rise[...,None]*Y
  tone=mix(pigment('164735' if kind==0 else '173e32'),pigment('6aa12d' if kind==0 else '54a249'),k/5)
  col=tone[None,None,:]*np.array([.59,.691,1.01,1.271,1.175,1.08,.878,.961])[:,None,None]*(.96+.15*lobe[:,None])
  shellgrid(q+origin,col,'Needle skirt',origin)
  for j in range(count):
   a=j*tau/count+.282*k
   p=origin+Y*sz*.417
   hue=mix(pigment('318442' if kind==0 else '267c55'),pigment('91bf39' if kind==0 else '72b461'),k/5)
   blade(p,a,r*rand(1.014,1.125),sz*rand(.891,1.084),r*.344,sz*.064,[tone*.869,hue*.889,hue*1.122],'Spruce tips',twist=rand(-.105,.124),thick=.366)
 return g
def bush(key,style):
 g=new(key)
 if style==0:
  for j in range(10):
   frond(zero-.048*Y,j*2.4,rand(.364,.537),rand(.331,.56)+.022*j,rand(.19,.313),rand(.137,.21),[1,2,0,4,0][j%5],palm=True)
 elif style==1:
  for j in range(9):
   frond(zero-Y*.043,j*2.4,rand(.401,.628),rand(.288,.639),rand(.175,.257),.145,[1,3,4][j%3],palm=True)
  curl(zero,.722,1)
  for j in [1.,2.36,3.4]:bloom(axis(j)*.361,.134,'ff9117')
 elif style==2:
  for j in range(3):
   pt=axis(2.4*j)*.212+Y*.208
   roundel(pt,j,[.36,.26,.356],palettes[[0,1,2][j]],True)
   for k in range(6):blade(pt+.171*Y,2.4*k,.366,.187,.139,.145,palettes[[0,1,2][j]],'Tips')
 elif style==3:
  for j in range(3):
   pt=axis(2.4*j)*.142
   tuft(pt,rand(.217,.354),6,1 if j else 3)
  for pt,t in [(E*.112,.125),(-E*.086+S*.087,.099),(-S*.164,.143)]:
   bloom(pt,t,'fff0aa' if t<.103 else 'ffab12')
 elif style==4:
  tuft(zero,.295,8,4)
 elif style==5:
  for j in range(6):
   frond(axis(j*2.4)*.076-Y*.021,j*2.4,rand(.091,.149),rand(.091,.166),.048,.044,3 if j%3==0 else 1,True)
 return g
def make():
 for j,name in enumerate(['Tamarind','Laurel','Acacia']):canopy(name,j)
 for j,name in enumerate(['Cedar','Spruce']):fir(name,j)
 for j,name in enumerate(['Cycad','Fern','Myrtle','Marigolds','Sedge','Blades']):bush(name,j)
if __name__=='__main__':
 make()
 for k,g in items.items():
  if g.items:
   p,n,c,f=g.collect()
   print(k,len(p),len(f),p.min(0).round(2),p.max(0).round(2))
