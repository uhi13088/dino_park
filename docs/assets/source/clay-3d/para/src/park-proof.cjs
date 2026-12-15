const {chromium}=require(process.env.P+'/node_modules/@playwright/test'),path=require('path'),assert=require('node:assert/strict');
(async()=>{
const b=await chromium.launch();
try{
 const p=await b.newPage({viewport:{width:1160,height:800},reducedMotion:'reduce'});
 let errors=[];p.on('pageerror',e=>errors.push(e.message));
 p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,120))});
 await p.goto('file://'+path.resolve('../Para-Park.html'));await p.waitForSelector('body[data-ready=true]',{timeout:4500});await p.screenshot({path:'../checks/park-view.png'});
 const shot=()=>p.locator('canvas').evaluate(e=>e.toDataURL().slice(-35000));
 await p.click('#toggle');const s=await shot();await p.waitForTimeout(560);assert.notEqual(s,await shot());
 console.log('WebP playback OK');
 for(let name of ['Walk','Idle','Graze','Run','Nap','Greet','mix']){await p.click('[data-clip='+name+']');assert.equal(await p.locator('[data-clip][aria-pressed=true]').getAttribute('data-clip'),name)}
 await p.click('[data-n="6"]');await p.click('#zoom');assert.equal(await p.innerText('output'),'6마리 · 프레임 너비 132px');
 await p.screenshot({path:'../checks/park-zoom.png'});
 await p.click('[data-n="1"]');await p.click('[data-clip=Walk]');await p.waitForTimeout(300);await p.click('#toggle');
 const still=await shot();await p.waitForTimeout(320);assert.equal(still,await shot());
 await p.click('#zoom');await p.click('[data-clip=mix]');await p.click('[data-n="12"]');
 for(let width of [320,390,780]){await p.setViewportSize({width,height:800});await p.waitForTimeout(130);assert.equal(await p.evaluate(()=>document.body.scrollWidth),width);if(width===390)await p.screenshot({path:'../checks/park-phone.png',fullPage:true})}
 console.log('Pause, zoom, count, clip, widths OK',errors);assert.equal(errors.length,0);
}finally{await b.close()}
})()
