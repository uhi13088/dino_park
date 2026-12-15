import {mount} from './hud'
import * as T from 'three'
const $=id=>document.querySelector(id)
const {min,max,abs,sin,cos,exp,PI}=Math,rad=PI/180,clamp=(x,a,b)=>min(b,max(a,x))
const presets=[[0,.09,6.35,43.8,26.565,0],[-.69,.71,.06,4.68,28,1],[2.065,1.545,11.964,9.7,20,29],[5.82,.34,22.92,18.3,32,-12],[-18.62,1.1,22.01,15,29,8],[-18.18,1.064,8.63,12.15,35,-29],[19.77,.76,21.992,13.624,35,-15],[-.41,.517,13.54,5.47,23,-17],[-.203,.362,.431,6.81,40,22],[-.706,.415,.01,4.77,46,28],[.06,.23,6.51,17.36,41,66],[2.982,.177,13.39,16.77,40,-7],[1.936,.335,-14.01,21.96,39,-11],[14.76,.561,6.04,17.61,36,25]]
export function interfaceForPark({gl,scene,cam,canvas,update,motion,boat,para,reset}){
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
 let play=!reduced,where=0,t=0,arrived=false,id=0,last=null,view=[],goal=[],ratio=1,chosen='Idle'
 let activity=30,limit=30,slow=0,good=0,wait=0,due=0
 let manual=false,transition=false,pinch=null,drag=null,direct=false,skipDouble=false,dragUntil=0
 const pts=new Map()
 let notify=()=>{},grid=false,atlas=false
 const pts3=[]
 for(let i=-10;i<=10;i++)pts3.push(i,.045,-10,i,.045,10,-10,.045,i,10,.045,i)
 const lineGeo=new T.BufferGeometry()
 lineGeo.setAttribute('position',new T.Float32BufferAttribute(pts3,3))
 const lines=new T.LineSegments(lineGeo,new T.LineBasicMaterial({color:0xfffae1,transparent:true,opacity:.57,depthWrite:false}))
 lines.rotation.y=PI/4;lines.visible=false;scene.add(lines)
 function request(){
  if(wait){clearTimeout(wait);wait=0}
  if(!id&&!atlas&&!document.hidden)id=requestAnimationFrame(tick)
 }
 function idle(fps){
  // Leave most of the idle interval to the browser on high-refresh displays.
  const ms=due-performance.now()-18
  if(ms>6)wait=setTimeout(()=>{wait=0;request()},ms)
  else request()
 }
 function stop(){
  if(id)cancelAnimationFrame(id)
  if(wait)clearTimeout(wait)
  id=wait=due=slow=good=0;last=null
 }
 function pace(delta){
  const period=1000/limit
  if(delta>period+10){slow++;good=0}
  else {slow=max(0,slow-1);good++}
  if(slow>=9){limit=limit===30?20:15;slow=good=0}
  if(good>=110&&limit<30){limit=limit===15?20:30;slow=good=0}
 }
 function start(v){play=v;stop();notify();request()}
 function resize(){
  ratio=innerWidth/innerHeight
  gl.setPixelRatio(Math.min(devicePixelRatio,2,Math.sqrt((innerWidth<=960?1570000:2130000)/(innerWidth*innerHeight))))
  gl.setSize(innerWidth,innerHeight,false)
 }
 function preset(i){
  const goal=presets[i].slice()
  if(i===0){
   goal[3]=Math.max( Math.min(45,32*ratio+10),30,22.65*ratio)
   goal[2]=6.35
   if(ratio<.84)goal[4]=40; if(ratio<.62)goal[3]=max(30.6,ratio*51.2)
  }else{
   goal[3]=Math.max([0,3.71,5.85,11.96,13.2,7.76,8.9,3.39,5.62,4.18,14.99,14.34,11.34,10.62][i],goal[3]*Math.min(1,ratio/1.54),[0,3.04,5.91,10.66,10.92,6.67,7.51,2.73,4.31,3.69,9.92,10.52,13.4,10.9][i]*ratio)
  }
  if(i===1&&ratio<.9){goal[4]=34;goal[5]=-12;goal[3]=3.41}
  if(i===8&&ratio<.9){goal[4]=41;goal[5]=26;goal[3]=4.636;goal[0]=-.284}
  if(i===10&&ratio<1.14){
   goal[0]=.163;goal[1]=.23;goal[2]=6.12;goal[4]=47;goal[5]=4
   goal[3]=max(8.672,ratio*15.79)
  }
  if(i===11){
   goal[0]=4.89;goal[1]=.0;goal[2]=17.89;goal[4]=44;goal[5]=20
   goal[3]=max(9.23,ratio*15.58)
  }
  return goal
 }
 function go(i,first=false){
  grid=lines.visible=false;where=i;goal=preset(i)
  manual=false;transition=!(first||reduced)
  clearPointers();skipDouble=false
  if(!transition)view=goal.slice()
  notify();request()
 }
 function tick(now){
  id=0;if(document.hidden||atlas)return
  let moving=goal.some((a,i)=>abs(a-view[i])>.0005)
  const fps=moving?(limit===30?60:30):min(activity||30,limit)
  if(last!==null&&play&&(moving?now-last<1000/fps-1:now<due-.9)){request();return}
  if(playingSteady()&&last!==null)pace(now-last)
  function playingSteady(){return play&&!moving&&activity===30&&due!==0}
  due=moving?0:(due>0&&now-due<12?due:now)+1000/fps
  const dt=last===null?0:Math.min(.18,(now-last)/1000)
  last=now
  if(moving){
   const k=direct?1:1-exp(-dt*8.7)
   for(let j=0;j<6;j++)view[j]+=(goal[j]-view[j])*k
  }else{
   // Settle all six values together so a round trip lands exactly at the starting pose.
   view=goal.slice();transition=false
  }
  // Hold the motion mesh across gaps between pointer events rather than
  // alternating two levels of detail while the same drag is in progress.
  if(direct&&moving)dragUntil=now+170
  const inMotion=moving||(pts.size>0&&now<dragUntil)
  direct=false
  if(play)t+=dt
  const [x,y,z,w,el,az]=view,a=az*rad,e=el*rad
  cam.left=-w/2;cam.right=w/2;cam.top=w/ratio/2;cam.bottom=-cam.top;cam.updateProjectionMatrix()
  cam.position.set(x+80*sin(a)*cos(e),y+80*sin(e),z+80*cos(a)*cos(e));cam.lookAt(x,y,z);cam.updateMatrixWorld()
  activity=update(play?dt:0,t,inMotion,play,lines)
  if(!arrived){$('#status').hidden=true;document.body.dataset.ready='1';arrived=true}
  if(moving)request();else if(play&&activity)idle(fps);else stop()
 }
 function manualInput(){
  if(transition){goal=view.slice();transition=false}
  manual=true
 }
 function boundWidth(w){
  const maxWidth=max(preset(0)[3],min(48,ratio*52))
  return clamp(w,max(2.47,1.8*ratio),maxWidth)
 }
 function moveTo(x,z){
  goal[0]=clamp(x,-24,24);goal[2]=clamp(z,-6,29)
  request()
 }
 // World offset from the camera centre on the horizontal plane through its target.
 function offset(pose,x,y){
  const w=pose[3]/innerWidth,a=pose[5]*rad
  const u=(x-innerWidth/2)*w,v=(y-innerHeight/2)*w/sin(pose[4]*rad)
  return [u*cos(a)+v*sin(a),v*cos(a)-u*sin(a)]
 }
 function zoom(f){
  if(pts.size)return
  manualInput()
  goal[3]=boundWidth(goal[3]*f)
  request()
 }
 function action(a){
  chosen=a;motion(a)
  notify()
 }
 function pair(){
  const [p,q]=pts.values(),dx=q.clientX-p.clientX,dy=q.clientY-p.clientY
  return {x:(p.clientX+q.clientX)/2,y:(p.clientY+q.clientY)/2,d:max(1,Math.hypot(dx,dy)),a:Math.atan2(dy,dx)}
 }
 function clearPointers(){
  pts.clear();pinch=drag=null;direct=false;dragUntil=0
 }
 function grab(e,resuming=false){
  // Freeze the actual displayed pose, including any in-flight zoom or preset.
  goal=view.slice();transition=false;manual=true;direct=false
  const rotate=!resuming&&e.pointerType!=='touch'&&(e.button===2||e.buttons===2||e.shiftKey)
  drag={startX:e.clientX,startY:e.clientY,pose:goal.slice(),rotate}
 }
 function beginPair(){
  const p=pair(),[x,z]=offset(goal,p.x,p.y)
  const [first,second]=pts.values()
  pinch={...p,w:goal[3],yaw:goal[5],anchorX:goal[0]+x,anchorZ:goal[2]+z,mode:null,first,second,moves:[0,0]}
  drag=null;skipDouble=true
 }
 function twoFingers(changed){
  const p=pair(),s=pinch
  const da=p.a-s.a,turn=Math.atan2(sin(da),cos(da))/rad
  // Touch events for a parallel swipe arrive separately. Classify the gesture
  // from the two trajectories, never from the first finger's angle alone.
  if(!s.mode){
   const [a,b]=pts.values()
   s.moves[a.pointerId===changed?0:1]++
   const ax=a.clientX-s.first.clientX,ay=a.clientY-s.first.clientY
   const bx=b.clientX-s.second.clientX,by=b.clientY-s.second.clientY
   const both=Math.min(Math.hypot(ax,ay),Math.hypot(bx,by))>1.5
   const agreement=ax*bx+ay*by
   const shift=Math.hypot(p.x-s.x,p.y-s.y)
   const scale=abs(Math.log(p.d/s.d))
   const tx=-sin(s.a),ty=cos(s.a)
   const opposed=(ax*tx+ay*ty)*(bx*tx+by*ty)<-4
   if(both&&shift>=4&&agreement>0)s.mode='pan'
   else if(scale>.055&&(both||Math.max(...s.moves)>=3))s.mode='zoom'
   else if(both&&opposed&&agreement<0&&abs(turn)>8)s.mode='rotate'
  }
  goal[3]=s.mode==='zoom'?boundWidth(s.w*s.d/p.d):s.w
  goal[5]=s.mode==='rotate'?clamp(s.yaw+Math.sign(turn)*max(0,abs(turn)-8),-41,50):s.yaw
  const [x,z]=offset(goal,p.x,p.y)
  moveTo(s.anchorX-x,s.anchorZ-z)
 }
 canvas.onpointerdown=e=>{
  if(pts.size>=2)return
  canvas.setPointerCapture(e.pointerId);pts.set(e.pointerId,e)
  if(pts.size===1){skipDouble=false;grab(e)}
  else{grab(e,true);beginPair()}
 }
 canvas.onpointermove=e=>{
  const old=pts.get(e.pointerId)
  if(!old)return
  pts.set(e.pointerId,e)
  if(pts.size===2){direct=true;twoFingers(e.pointerId);return}
  if(!drag)grab(old,true)
  const {pose,startX,startY,rotate}=drag
  const dx=e.clientX-startX,dy=e.clientY-startY
  if(Math.hypot(dx,dy)>3)skipDouble=true
  direct=true
  if(rotate){
   goal[5]=clamp(pose[5]+dx*.21,-41,50)
   goal[4]=clamp(pose[4]-dy*.14,22,64)
   request()
  }else{
   const [x,z]=offset(pose,innerWidth/2+dx,innerHeight/2+dy)
   moveTo(pose[0]-x,pose[2]-z)
  }
 }
 canvas.onlostpointercapture=canvas.onpointerup=canvas.onpointercancel=e=>{
  if(!pts.delete(e.pointerId))return
  pinch=drag=null
  if(!pts.size){dragUntil=0;request()}
 }
 addEventListener('blur',clearPointers)
 canvas.oncontextmenu=e=>e.preventDefault()
 canvas.onwheel=e=>{e.preventDefault();zoom(exp(clamp(e.deltaY*.0017,-.45,.45)))}
 canvas.ondblclick=e=>{
  e.preventDefault()
  if(pts.size||skipDouble)return
  manualInput()
  const [x,z]=offset(goal,e.clientX,e.clientY)
  zoom(.63)
  const [u,v]=offset(goal,e.clientX,e.clientY)
  moveTo(goal[0]+x-u,goal[2]+z-v)
 }
 notify=mount({
  read:()=>({where,action:chosen,play,grid}),start,zoom,go,
  act:a=>{action(a);start(true)},
  grid:()=>{go(0);grid=lines.visible=true;notify();request()},
  island:show=>{atlas=show;stop();if(show)reset();else request()}
 })
 addEventListener('keydown',e=>{
  if(e.code==='Escape'){
   const b=$('#restore,.park-world__close,#atlas #fit,#back')
   if(b)b.click();else go(0)
   return
  }
  if(atlas)return
  if(e.code==='Space'&&e.target.tagName!=='BUTTON'){e.preventDefault();start(!play)}
  if(e.key==='+'||e.key==='=')zoom(.8)
  if(e.key==='-')zoom(1.25)
  if(e.key==='b'||e.key==='B')go(11)
  if(e.key==='p'||e.key==='P')go(10)
  if(/^[0-9]$/.test(e.key))go((Number(e.key)+9)%10)
 })
 addEventListener('resize',()=>{
  stop();reset()
  const portrait=ratio<1,prior=preset(where)[3]
  resize()
  const turned=portrait!==(ratio<1)
  if(turned&&!manual)goal=preset(where)
  else if(turned)goal[3]=boundWidth(goal[3]*preset(where)[3]/prior)
  // A collapsing mobile address bar must not reset the user's pose or building grid.
  if(turned)clearPointers()
  else if(pts.size===2)beginPair()
  else if(pts.size)drag=null
  if(turned||!transition){view=goal.slice();transition=false}
  request()
 })
 canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();stop()})
 canvas.addEventListener('webglcontextrestored',()=>{resize();last=null;request()})
 document.addEventListener('visibilitychange',()=>{if(document.hidden)clearPointers();stop();if(!document.hidden)request()})
 resize();action('Idle')
 const i=Number(location.hash.slice(1))
 go(Number.isInteger(i)&&presets[i]?i:0,true)
}
