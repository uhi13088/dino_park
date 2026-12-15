#include <vector>
#include <algorithm>
#include <cmath>
#include <cstdio>
using namespace std;
struct V{float x,y,z;float dot(V b){return x*b.x+y*b.y+z*b.z;} V cross(V b){return {y*b.z-z*b.y,z*b.x-x*b.z,x*b.y-y*b.x};}};
int main(int argc,char**argv){
 int nv=atoi(argv[1]),nt=atoi(argv[2]);
 vector<V> pos(nv),norm(nv),uv(nv);vector<int> f(nt*3);vector<float> sum(nv),maxs(nv);
 fread(pos.data(),12,nv,stdin);fread(norm.data(),12,nv,stdin);fread(f.data(),12,nt,stdin);
 constexpr int size=800,S=30;vector<float> buf(size*size);
 for(int l=0;l<S;l++){
  float a=l*2.4,h=(l+.6)/S,k=sqrtf(1-h*h);
  V dir={k*cosf(a),h,k*sinf(a)},right={sinf(a),0,-cosf(a)},up=dir.cross(right);
  fill(buf.begin(),buf.end(),-1e6);
  for(int i=0;i<nv;i++){
   V p=pos[i];p.y-=.45f;p.x-=.87f;
   uv[i]={size*.5f+right.dot(p)*255,size*.5f+up.dot(p)*255,dir.dot(p)};
  }
  for(int i=0;i<nt*3;i+=3){
   V A=uv[f[i]],B=uv[f[i+1]],C=uv[f[i+2]];
   float dx=B.x-A.x,dy=B.y-A.y,ex=C.x-A.x,ey=C.y-A.y,det=dx*ey-dy*ex;
   if(fabsf(det)<1e-4)continue;
   int left=max(0,int(min({A.x,B.x,C.x}))),bottom=max(0,int(min({A.y,B.y,C.y})));
   int top=min(size-1,int(max({A.y,B.y,C.y}))),r=min(size-1,int(max({A.x,B.x,C.x})));
   for(int y=bottom;y<=top;y++)for(int x=left;x<=r;x++){
    float u=((x-A.x)*ey-(y-A.y)*ex)/det,v=(dx*(y-A.y)-dy*(x-A.x))/det;
    if(u>=0&&v>=0&&u+v<=1)buf[x+y*size]=max(buf[x+y*size],A.z+u*(B.z-A.z)+v*(C.z-A.z));
   }
  }
  for(int i=0;i<nv;i++){
   V w=uv[i];float nd=norm[i].dot(dir),weight=clamp(.32f+nd,0.f,1.f);
   if(weight<=0||w.x<0||w.y<0||w.x>size-1||w.y>size-1)continue;
   float dz=buf[int(w.x+.5f)+size*int(w.y+.5f)]-w.z;
   maxs[i]+=weight;
   if(dz>.0055f/max(nd,.23f))sum[i]+=weight*(.25f+.75f*expf(-dz*3.5f));
  }
 }
 for(int i=0;i<nv;i++)sum[i]=1-.47f*sum[i]/max(1.f,maxs[i]);
 fwrite(sum.data(),4,nv,stdout);
}
