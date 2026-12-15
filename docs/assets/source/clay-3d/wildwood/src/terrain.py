"""Sample the actual park ground and preserve the existing pier, fence and buildable square."""
from trail import *
from anchors import R,D
def mix(a,b,t):return a+(b-a)*t
class Datum:
 def __init__(self,tag):
  self.tag=tag
  p,n,c,f=models[tag]
  w=int(np.where(p[:,0]==p[0,0])[0][1])
  self.p=p.reshape(-1,w,3)*.001
  self.color=c.reshape(self.p.shape)
  self.x=self.p[0,:,0]
  self.rect=(self.x[0],self.x[-1],self.p[0,0,2],self.p[-1,0,2])
 def height(self,x,z):
  i=min(max(np.searchsorted(self.x,x)-1,0),len(self.x)-2)
  t=(x-self.x[i])/(self.x[i+1]-self.x[i])
  row=mix(self.p[:,i],self.p[:,i+1],t)
  return np.interp(z,row[:,2],row[:,1])
landscapes=[Datum(k) for k in models if k.startswith('Cove') and '400' not in k]
def land(x,z):
 if abs(x)+abs(z)<14.141:return 0.
 for a in landscapes:
  l,r,b,e=a.rect
  if l<=x<=r and b<=z<=e:return float(a.height(x,z))
 return -.623
def water(x):return np.interp(x,np.arange(-600,601)/10,meta['shore'])-.902
def place(xz,h=0):
 x,z=xz
 return np.array([x,land(x,z)+h,z])
