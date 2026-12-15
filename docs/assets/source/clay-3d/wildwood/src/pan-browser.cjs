const {chromium}=require(process.env.P+'/node_modules/@playwright/test')
const path=require('node:path'),assert=require('node:assert/strict')
;(async()=>{
 const browser=await chromium.launch({args:['--enable-gpu','--use-angle=metal']})
 const errors=[]
 try{
 const p=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true,reducedMotion:'reduce'})
 p.on('pageerror',e=>errors.push(e.message.slice(0,190)))
 p.on('console',e=>{if(e.type()==='error')errors.push(e.text().slice(0,250))})
 await p.addInitScript(()=>{
  const proto=WebGL2RenderingContext.prototype,loc=proto.getUniformLocation,uniform=proto.uniformMatrix4fv,fb=proto.bindFramebuffer,names=new WeakMap()
  let screen=true
  proto.getUniformLocation=function(program,name){const l=loc.call(this,program,name);if(l)names.set(l,name);return l}
  proto.bindFramebuffer=function(t,f){if(t!==this.READ_FRAMEBUFFER)screen=!f;return fb.call(this,t,f)}
  proto.uniformMatrix4fv=function(l,t,m,...args){
   if(screen&&names.get(l)==='viewMatrix')window.pose=[Math.asin(m[6])*180/Math.PI,Math.atan2(m[2],m[10])*180/Math.PI,m[12],m[13]]
   if(screen&&names.get(l)==='projectionMatrix')window.span=2/m[0]
   return uniform.call(this,l,t,m,...args)
  }
 })
 await p.goto('file://'+path.resolve('../Crescent-Bay.html'))
 await p.waitForSelector('body[data-ready]',{timeout:70000})
 const cdp=await p.context().newCDPSession(p)
 const event=(type,ps)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:ps.map(([x,y],id)=>({x,y,id:id+1}))})
 const read=async label=>{
  await p.waitForFunction(()=>!!window.pose&&window.span>0)
  const pose=await p.evaluate(()=>[...window.pose,window.span].map(v=>Number(v.toFixed(4))))
  console.log(label,pose)
  return pose
 }
 const close=(a,b)=>assert(Math.abs(a-b)<.001,a+' vs '+b)
 const panOnly=(a,b)=>{
  for(const i of [0,1,4])close(a[i],b[i])
  assert(Math.hypot(a[2]-b[2],a[3]-b[3])>.2,'map failed to move')
 }
 const initial=await read('portrait')
 await event('touchStart',[[180,340]])
 for(let i=1;i<=6;i++)await event('touchMove',[[180+i*8,340+i*5]])
 await event('touchEnd',[])
 await p.waitForTimeout(300)
 const pan=await read('touch drag')
 panOnly(initial,pan)
 // Dispatch the one-finger release independently from the second touch.
 await p.evaluate(()=>{
  const canvas=[...document.querySelectorAll('canvas')].find(c=>c.onpointerdown)
  const capture=canvas.setPointerCapture.bind(canvas)
  canvas.setPointerCapture=id=>{if(id!==71&&id!==72)capture(id)}
  window.input=(type,id,x,y)=>canvas.dispatchEvent(new PointerEvent('pointer'+type,{pointerId:id,bubbles:true,pointerType:'touch',button:0,buttons:type==='up'?0:1,clientX:x,clientY:y}))
  input('down',71,125,380);input('down',72,265,380)
  input('move',71,135,345);input('move',72,255,415)
 })
 await p.waitForFunction(()=>window.pose[1]>10,null,{timeout:6000})
 const twist=await read('two finger rotation')
 assert(twist[1]>10)
 const frames=await p.evaluate(async()=>{
  input('up',72,255,415)
  const samples=[]
  for(let i=1;i<=9;i++){
   input('move',71,135+5*i,345-3*i)
   await new Promise(requestAnimationFrame)
   samples.push([...window.pose,window.span])
  }
  input('up',71,180,318)
  return samples
 })
 for(const frame of frames)for(const i of [0,1,4])close(twist[i],frame[i])
 await p.waitForTimeout(310)
 const resumed=await read('one finger left')
 panOnly(twist,resumed)
 await p.mouse.move(170,365);await p.mouse.down()
 await p.mouse.move(185,358,{steps:3});await p.keyboard.down('Shift')
 await p.mouse.move(239,315,{steps:5});await p.keyboard.up('Shift');await p.mouse.up()
 await p.waitForTimeout(310)
 const mouse=await read('mouse drag + Shift mid-gesture')
 panOnly(resumed,mouse)
 assert.deepEqual(errors,[]);console.log('PASS browser drag')
 }finally{await browser.close()}
})().catch(e=>{console.log(e.stack.slice(0,490));process.exitCode=1})
