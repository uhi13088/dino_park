const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
const T=require(process.env.P+'/apps/client/node_modules/three')
const before=process.argv.includes('--prior')
const source=fs.readFileSync(before?'../checks/pre-pan/controls.js':'controls.js','utf8').replace(/^import .*$/gm,'').replace('export function interfaceForPark','function interfaceForPark')
const test=(w,h)=>{
 let api,id=0,t=0,raf=new Map(),events={},cam=new T.OrthographicCamera(-20,20,11,-11,.2,200)
 const canvas={setPointerCapture(){},addEventListener(){}}
 const ctx={T,innerWidth:w,innerHeight:h,devicePixelRatio:3,location:{hash:''},document:{querySelector(){return {}},hidden:false,body:{dataset:{}},addEventListener(){}},addEventListener:(k,v)=>events[k]=v,matchMedia:()=>({matches:false}),mount:x=>{api=x;return ()=>{}},performance:{now:()=>t},cancelAnimationFrame:i=>raf.delete(i),requestAnimationFrame:f=>{raf.set(++id,f);return id},clearTimeout(){},setTimeout:()=>0}
 vm.runInNewContext(source,ctx)
 ctx.interfaceForPark({scene:new T.Scene(),cam,canvas,reset(){},gl:{setSize(){},setPixelRatio(){}},motion(){},update(){return 0}})
 function step(n=1){for(let i=0;i<n;i++){t+=1000/60;const prev=Array.from(raf.values());raf.clear();prev.forEach(f=>f(t))}}
 function pose(){const ray=cam.getWorldDirection(new T.Vector3()).negate();return [Math.asin(ray.y)*180/Math.PI,Math.atan2(ray.x,ray.z)*180/Math.PI,cam.right-cam.left]}
 const ev=(k,id,x,y,buttons=1,shiftKey=false,pointerType='touch')=>canvas['onpointer'+k]({pointerId:id,clientX:x,clientY:y,buttons,button:buttons===2?2:0,shiftKey,pointerType})
 function jump(i){api.go(i,true);step(4)}
 function grab(){ev('down',1,126,190)}
 function delta(k,b=1,shift=false){ev('move',1,126+2*k,190+k,b,shift);step()}
 const end=()=>{ev('up',1,0,0);step(110)}
 const measure=(a,b)=>Math.max(...a.map((x,i)=>Math.abs(x-b[i])))
 let metrics={}
 jump(0);let a=pose();grab();delta(12);end();metrics.ordinary=measure(a,pose())
 jump(0);api.go(2);step(4);a=pose();grab();step(12);delta(16);end();metrics.preset=measure(a,pose())
 jump(0);grab();ev('down',2,266,190);ev('move',1,126,155);ev('move',2,266,225);step(3);ev('up',2,266,225);a=pose();delta(6);end();metrics.twistToDrag=measure(a,pose())
 jump(0);a=pose();grab();delta(6);delta(16,1,true);end();metrics.shiftMidPan=measure(a,pose())
 jump(0);a=pose();grab();ev('down',2,266,190)
 let peak=0
 for(let i=1;i<=4;i++){
  ev('move',1,126,190+30*i);step(2);peak=Math.max(peak,measure(a,pose()))
  ev('move',2,266,190+30*i);step(2);peak=Math.max(peak,measure(a,pose()))
 }
 ev('up',2,0,0);end();metrics.twoFingerPan=peak
 jump(0);api.zoom(.74);step(3);a=pose();grab();delta(5);end();metrics.zoomToDrag=measure(a,pose())
 console.log(w,h,JSON.stringify(Object.fromEntries(Object.entries(metrics).map(([k,v])=>[k,+v.toFixed(6)]))))
 if(before)return
 for(const [k,n] of Object.entries(metrics))assert(n<.00001,k+' drift '+n)
 for(let s=0;s<14;s++){
  jump(s);a=pose()
  for(let j=0;j<12;j++){
   grab();for(let i=1;i<=9;i++){delta(i);assert(measure(a,pose())<.00001)}
   end();assert(measure(a,pose())<.00001)
  }
 }
 console.log('PASS',w,h,'168 drags, all preset angles and zoom stable')
}
for(const [w,h] of [[390,844],[844,390],[320,670],[1280,720]])test(w,h)
