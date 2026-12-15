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
 const stable=(a,b)=>{for(let j=0;j<4;j++)close(a[j],b[j])}
 const waitForSpan=n=>p.waitForFunction(w=>Math.abs(window.span-w)<.0001,n,{timeout:22000})
 const init=await read('portrait')
 await p.locator('#plus').tap();await waitForSpan(init[4]*.8)
 stable(init,await read('zoom in'))
 await p.locator('#minus').tap();await waitForSpan(init[4])
 stable(init,await read('zoom out'))
 const pinch=async rot=>{
  const points=a=>{
   const r=78*(rot?1:1+.57*a),t=(rot?.57:.042)*a
   return [[195-r*Math.cos(t),391-r*Math.sin(t)],[195+r*Math.cos(t),391+r*Math.sin(t)]]
  }
  await event('touchStart',points(0))
  for(let k=1;k<=7;k++)await event('touchMove',points(k/7))
  await event('touchEnd',[])
 }
 await pinch(false)
 await p.waitForFunction(()=>window.span<19.6)
 await p.waitForTimeout(1100)
 const after=await read('pinch with slight tilt')
 close(after[0],init[0]);close(after[1],init[1]);assert(after[4]<20)
 await p.screenshot({path:'../checks/portrait-zoom.png'})
 await pinch(true)
 await p.waitForFunction(()=>window.pose[1]>23)
 await p.waitForTimeout(1100)
 const turn=await read('intentional twist');close(turn[0],init[0]);assert(turn[1]>23)
 await p.mouse.move(299,188);await p.mouse.wheel(0,-112)
 await waitForSpan(turn[4]*Math.exp(-112*.0017))
 const wheel=await read('wheel after twist');stable(turn,wheel)
 await p.setViewportSize({width:390,height:793})
 await p.waitForTimeout(400)
 const resized=await read('height change');stable(wheel,resized);close(wheel[4],resized[4])
 assert.deepEqual(errors,[]);console.log('PASS gestures')
 }finally{await browser.close()}
})().catch(e=>{console.log(e.stack.slice(0,490));process.exitCode=1})
