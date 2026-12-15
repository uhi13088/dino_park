const fs=require('fs'),path=require('path'),{chromium}=require(process.env.P+'/node_modules/@playwright/test');
(async()=>{
 const browser=await chromium.launch({args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
 try {
 const page=await browser.newPage({reducedMotion:'reduce',viewport:{width:1280,height:860}});page.on('pageerror',e=>console.log(e));
 await page.goto('file://'+path.resolve('../checks/take.html'));await page.waitForFunction(()=>typeof window.film==='function');
 fs.mkdirSync('../checks/cut',{recursive:true});let k=0;
 for(const [name,n,cycles,key,end] of [
  ['Idle',72,1,[19,11,1.02,-.12,3.05],[30,12,1.09,-.12,3.05]],
  ['Greet',80,1,[22,7,1.19,-.02,3.61],[12,10,1.16,-.18,3.56]],
  ['Walk',32,2,[4,10,1,-.21,3.07],[42,22,1,-.1,3.04]],
  ['Run',20,2,[23,11,1.05,0,2.97],[-5,12,1.03,-.1,3]],
  ['Graze',96,1,[22,10,1,-.1,2.89],[35,22,1,0,3]],
  ['Nap',120,1,[14,13,1.02,-.3,3.08],[26,14,1.03,-.34,3.07]]]){
   for(let i=0;i<n*cycles;i++){
    const t=i/(n*cycles-1),vals=key.map((v,j)=>v+(end[j]-v)*(.5-.5*Math.cos(t*Math.PI)));
    const buf=await page.evaluate(args=>window.film(...args),[name,i%n,...vals]);
    fs.writeFileSync('../checks/cut/'+String(k++).padStart(4,'0')+'.jpg',Buffer.from(buf,'base64'));
    if(k%32===0)console.log(k,name,new Date().toISOString());
   }
 }
 } finally {await browser.close()}
})()
