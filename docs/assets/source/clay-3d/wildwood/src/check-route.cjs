const T=require(process.env.P+'/apps/client/node_modules/three'),fs=require('node:fs'),assert=require('node:assert/strict')
const meta=JSON.parse(fs.readFileSync('mobile.json'))
const src=fs.readFileSync('guests.js','utf8').replace('export function animatePopulation','function animatePopulation').replace('return {step,people,wake','return {line,step,people,wake')
const setup=new Function(src+';return animatePopulation')()
const {line,step,people}=setup(T,new T.Scene(),new T.Group(),{},meta)
let seen=0
const view={intersectsBox:b=>b.min.z<1,intersectsSphere:s=>true}
const trace=[]
for(let i=0;i<2400;i++){
 step(1/30,i/30,view)
 for(let j=0;j<people.count;j++){
  const m=new T.Matrix4;people.getMatrixAt(j,m)
  const e=m.elements
  if(Math.abs(e[0]**2+e[2]**2-.14**2*(e[5]/.161)**2)>.00001||e[5]<.12||e[5]>.152)continue
  trace.push([e[12],e[14]])
 }
}
fs.writeFileSync('../checks/walk.json',JSON.stringify(trace))
console.log('Sampled',trace.length,'positions')
