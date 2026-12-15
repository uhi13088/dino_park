const T=require(process.env.P+'/apps/client/node_modules/three'),fs=require('node:fs'),assert=require('node:assert/strict')
const meta=JSON.parse(fs.readFileSync('mobile.json'))
const guestSrc=fs.readFileSync('guests.js','utf8').replace('export function animatePopulation','function animatePopulation')
const setup=new Function(guestSrc+';return animatePopulation')()
const scene=new T.Scene(),boat=new T.Group(),view={intersectsBox:b=>b.min.z<1,intersectsSphere:s=>s.center.z<3}
const {step,people}=setup(T,scene,boat,{},meta)
const {center:[cx,,cz],azimuth:a}=meta.lookout
let touches=0,onSteps=0,onDeck=0,min=1,max=-1,post=9,scope=9,closest=9
let around,nearest;let frames=0,maxError=0
for(let i=0;i<2400;i++){
 const time=i/30
 step(1/30,time,view);const arr=[]
 for(let j=0;j<people.count;j++){
  const m=new T.Matrix4;people.getMatrixAt(j,m)
  const elem=m.elements
  if(Math.abs(elem[0]**2+elem[2]**2-.14**2*(elem[5]/.161)**2)>.00001||elem[5]<.12||elem[5]>.152)continue
  const dx=elem[12]-cx,dz=elem[14]-cz
  const x=dx*Math.cos(a)-dz*Math.sin(a),z=dx*Math.sin(a)+dz*Math.cos(a)
  if(z>1.4||z<-.52)continue
  arr.push([x,z])
  if(z<=.945&&z>=.565){onSteps++;min=Math.min(min,x);max=Math.max(max,x)}
  if(z<.53)onDeck++
  for(const u of [-.117,.737])for(const w of [.527,.879]){if(Math.hypot(x-u,z-w)<post)around=[time,x,z,u,w];post=Math.min(post,Math.hypot(x-u,z-w))}
  scope=Math.min(scope,Math.hypot(x-.581,z+.257))
 }
 for(let k=0;k<arr.length;k++)for(let l=0;l<k;l++){
  const last=closest;closest=Math.min(closest,Math.hypot(arr[k][0]-arr[l][0],arr[k][1]-arr[l][1]));if(closest<last)nearest=[time,arr]
 }
 frames++
}
console.log(around,nearest);console.log({frames,post,scope,closest,min,max,onSteps,onDeck})
assert(onDeck>0&&onSteps>0)
assert(min>.115&&max<.505&&post>.231&&scope>.244&&closest>.39)
console.log('PASS guest stair alignment and post clearances')
