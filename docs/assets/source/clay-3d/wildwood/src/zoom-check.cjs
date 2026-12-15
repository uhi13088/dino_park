const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
const T=require(process.env.P+'/apps/client/node_modules/three')
const old=process.argv.includes('--prior')
const code=fs.readFileSync(old?'../checks/pre-zoom/controls.js':'controls.js','utf8').replace(/^import .*$/gm,'').replace('export function interfaceForPark','function interfaceForPark')
function test(w,h){
 let api,id=0,clock=0,queue=new Map(),events={},canvas={setPointerCapture(){},addEventListener(){}},cam=new T.OrthographicCamera(-20,20,11,-11,.2,200)
 let ctx={T,innerWidth:w,innerHeight:h,devicePixelRatio:3,location:{hash:''},document:{querySelector(){return {}},hidden:false,body:{dataset:{}},addEventListener(){}},addEventListener:(k,f)=>events[k]=f,matchMedia:()=>({matches:true}),mount:x=>{api=x;return ()=>{}},performance:{now:()=>clock},cancelAnimationFrame:i=>queue.delete(i),requestAnimationFrame:f=>{queue.set(++id,f);return id},clearTimeout(){},setTimeout:()=>0}
 vm.runInNewContext(code,ctx)
 ctx.interfaceForPark({scene:new T.Scene(),cam,canvas,reset(){},gl:{setSize(){},setPixelRatio(){}},motion(){},update(){return 0}})
 function flush(limit=300){for(let i=0;i<limit&&queue.size;i++){clock+=1000/60;let work=[...queue.values()];queue.clear();work.forEach(f=>f(clock))}}
 const get=()=>{flush();const dir=cam.position.clone().addScaledVector(cam.getWorldDirection(new T.Vector3()),80),ray=cam.position.clone().sub(dir).normalize()
 return [dir.x,dir.y,dir.z,cam.right-cam.left,Math.asin(ray.y)*180/Math.PI,Math.atan2(ray.x,ray.z)*180/Math.PI].map(x=>+x.toFixed(5))}
 const home=()=>{api.go(0);return get()}
 const ptr=(k,i,x,y,b=1)=>canvas['onpointer'+k]({pointerId:i,clientX:x,clientY:y,buttons:b})
 const wheel=(dy,x=w*.8,y=h*.6)=>canvas.onwheel({deltaY:dy,clientX:x,clientY:y,preventDefault(){}})
 const init=get()
 api.zoom(.8);const plus=get()
 api.zoom(1.25);const minus=get()
 home();wheel(-130);const wheelIn=get();wheel(130);const wheelOut=get()
 home();const pinch=(left,right,twist)=>{
   ptr('down',1,w/2-left,h/2);ptr('down',2,w/2+left,h/2)
   for(let i=1;i<=6;i++){
    const a=left+(right-left)*i/6
    ptr('move',1,w/2-a,h/2+twist*i/6);ptr('move',2,w/2+a,h/2-twist*i/6)
   }
   ptr('up',1);ptr('up',2)
   return get()
 }
 const jitter=pinch(75,137,5)
 home();const twist=pinch(104,97,48)
 home();canvas.ondblclick({clientX:w*.5,clientY:h*.378,preventDefault(){}});const double=get()
 console.log(w,h,JSON.stringify({init,plus,minus,wheelIn,wheelOut,jitter,twist,double}))
 if(old)return
 const eq=(a,b,eps=.001)=>assert(Math.abs(a-b)<eps,JSON.stringify([a,b]))
 const stable=(a,b)=>[0,1,2,4,5].forEach(i=>eq(a[i],b[i]))
 for(const v of [plus,minus,wheelIn,wheelOut,jitter])stable(init,v)
 eq(init[3],minus[3]);eq(init[3],wheelOut[3]);assert(Math.abs(twist[5])>5);eq(double[4],init[4]);eq(double[5],init[5]);assert.equal(api.read().where,0)
 for(let s=0;s<14;s++){
  api.go(s);const before=get()
  for(let i=0;i<16;i++){api.zoom(.8);get();api.zoom(1.25);get()}
  const back=get();stable(before,back);eq(before[3],back[3])
 }
 home();ptr('down',1,100,100,2);ptr('move',1,144,140,2);ptr('up',1)
 const manual=get();api.zoom(.8);const manualZoom=get();stable(manual,manualZoom)
 ctx.innerHeight+=24;events.resize();const resized=get()
 stable(manualZoom,resized);eq(manualZoom[3],resized[3])
 console.log('PASS',w,h,'angles, center, 224 cycles, deliberate rotation and viewport change')
}
for(const [w,h] of [[390,844],[844,390],[320,670],[1280,720]])test(w,h)
