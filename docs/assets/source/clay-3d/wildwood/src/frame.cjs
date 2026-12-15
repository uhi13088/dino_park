const {chromium}=require(process.env.P+'/node_modules/@playwright/test')
const fs=require('fs'), path=require('path')
;(async()=>{
 const browser=await chromium.launch({args:['--enable-gpu','--use-angle=metal']})
 try{
  for(const spec of process.argv.slice(2)){
   const [name,id=11,w=390,h=644,dpr=2,mode='clean',clock=0]=spec.split(',')
   const p=await browser.newPage({viewport:{width:+w,height:+h},isMobile:true,hasTouch:true,deviceScaleFactor:+dpr,reducedMotion:mode==='live'?'no-preference':'reduce'})
   p.on('console',e=>{if(e.type()==='error'||e.text().includes('cache'))console.log(e.text().slice(-1800))})
   p.on('pageerror',e=>console.log(String(e).slice(0,450)))
   await p.goto('file://'+path.resolve('../Crescent-Bay.html')+'#'+id)
   await p.waitForSelector('body[data-ready]',{timeout:35000})
   if(mode==='clean'||mode==='live')await p.addStyleTag({content:'#ui{display:none!important}'})
   if(mode==='cluster'){
    await p.addStyleTag({content:'#ui{display:none!important}'})
    for(let i=0;i<3;i++){await p.mouse.dblclick(+w*(i===0?.22:.21),+h*.32);await p.waitForTimeout(164)}
   }
   if(+clock)await p.waitForTimeout(+clock)
   await p.screenshot({path:'../checks/'+name+'.png'})
   console.log(name,await p.evaluate(()=>[document.querySelector('canvas').width,document.querySelector('canvas').height]))
   await p.close()
  }
 }finally{await browser.close()}
})()
