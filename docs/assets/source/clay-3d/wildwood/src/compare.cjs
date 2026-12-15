const {chromium}=require(process.env.P+'/node_modules/@playwright/test')
const fs=require('fs'),path=require('path'),assert=require('node:assert/strict')
const url=path.resolve('../Crescent-Bay.html')
;(async()=>{
 const b=await chromium.launch({args:['--enable-gpu','--use-angle=metal']})
 try{
 for(const target of [path.resolve(process.env.PREV,'Crescent-Bay.html'),url]){
 console.log(path.basename(path.dirname(target)))
 for(const [width,height,id] of [[390,844,0],[390,844,5],[844,390,5],[390,844,6]]){
  const p=await b.newPage({viewport:{width,height},deviceScaleFactor:3,isMobile:true,hasTouch:true,reducedMotion:'reduce'})
  const errors=[]
  p.on('console',e=>{if(e.type()==='error'||e.text().includes('cache disabled'))errors.push(e.text().slice(0,195))})
  p.on('pageerror',e=>errors.push(e.message.slice(0,155)))
  await p.addInitScript(()=>{
   let now=-1,table=[]
   const step=window.requestAnimationFrame.bind(window)
   window.requestAnimationFrame=fn=>step(t=>{now=t;fn(t)})
   window.info=table
   let at=-2,fb=true
   const proto=WebGL2RenderingContext.prototype,bind=proto.bindFramebuffer
   proto.bindFramebuffer=function(t,b){if(t!==this.READ_FRAMEBUFFER)fb=!b;return bind.call(this,t,b)}
   for(const name of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced']){
    const draw=proto[name]
    proto[name]=function(...args){
     const n=args[name.includes('Arrays')?2:1],instances=name.includes('Instanced')?args.at(-1):1
     if(now>=0){
      if(now!==at){table.push([0,0,0]);at=now}
      if(fb){table.at(-1)[0]++;table.at(-1)[1]+=n/3*instances}
      else table.at(-1)[2]+=n/3*instances
     }
     return draw.apply(this,args)
    }
   }
  })
  await p.goto('file://'+target+'#'+id)
  await p.waitForSelector('body[data-ready]',{timeout:60000})
  await p.waitForFunction(()=>window.info.length>0)
  const measure=await p.evaluate(()=>({frame:[document.querySelector('canvas').width,document.querySelector('canvas').height],start:info[0],last:info.slice(-3)}))
  console.log(width,height,id,JSON.stringify(measure))
  assert.deepEqual(errors,[])
  await p.close()
 }}
 }finally{await b.close()}
})()
