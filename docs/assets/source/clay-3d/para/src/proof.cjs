const {chromium}=require(process.env.P+'/node_modules/@playwright/test');
const assert=require('node:assert/strict');
const path=require('path');
(async()=>{
 const b=await chromium.launch({args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
 try{
  const p=await b.newPage({viewport:{width:1200,height:830},reducedMotion:'reduce'});
  let errors=[];p.on('pageerror',err=>errors.push(err.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,150))});
  await p.goto('file://'+path.resolve('../Para-Studio.html'));
  await p.waitForSelector('#status',{state:'hidden',timeout:8000});
  const set=async(k,v)=>p.locator('#'+k).evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event('input'))},v);
  const snap=async name=>p.screenshot({path:'../checks/demo-'+name+'.png'});
  // A label alone does not catch a stale Root translation. Compare the actual
  // canvas at the same frame after interrupted, restarted and completed travel.
  await p.setViewportSize({width:350,height:775});
  const pose=async (name,frame)=>{
   await p.evaluate(async ([name,frame])=>{
    document.querySelector('[data-act="'+name+'"]').click();
    const bar=document.querySelector('#frame');bar.value=frame;bar.dispatchEvent(new Event('input'));
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
   },[name,frame]);
  };
  const pixels=async()=>require('node:crypto').createHash('sha256').update(await p.locator('canvas').screenshot()).digest('hex');
  const stills=[['Walk',23],['Idle',18],['Run',7],['Greet',30],['Nap',52],['Graze',46]];
  const baseline={};
  for(const [name,frame] of stills){
   await pose(name,frame);baseline[name]=await pixels();
  }
  const forward='Walk_Forward';
  await pose(forward,28);const moving=await pixels();
  assert.notEqual(moving,baseline.Walk);
  for(const [name,frame] of stills){
   await pose(forward,58);await pose(forward,28);
   assert.equal(await pixels(),moving,'Travel restarted off center');
   await pose(name,frame);
   assert.equal(await pixels(),baseline[name],name+' shifted after interrupted travel');
  }
  console.log('6 in-place poses unchanged after restarting and interrupting travel');
  await set('rate',2);
  const tap=selector=>p.locator(selector).evaluate(e=>e.click());
  for(let i=0;i<2;i++){
   await tap('[data-act="Walk_Forward"]');
   if(i===0){
    for(let j=0;j<3;j++){
     await p.waitForFunction(()=>+document.querySelector('#frame').value>5);
     await tap('[data-act="Walk_Forward"]');
    }
   }
   await p.waitForFunction(()=>document.querySelector('#toggle').textContent==='재생'&&document.querySelector('#fval').textContent==='64 / 64',null,{timeout:12000});
   if(i===0){
    await tap('#toggle');
    await p.waitForFunction(()=>document.querySelector('#toggle').textContent==='재생'&&document.querySelector('#fval').textContent==='64 / 64',null,{timeout:12000});
   }
   await pose('Walk',23);assert.equal(await pixels(),baseline.Walk,'Walk shifted after completion');
  }
  console.log('Walk 23/32 pixel match after repeated travel and 3 full playbacks');
  await set('rate',1);
  await p.setViewportSize({width:1200,height:830});
  for(const [a,v,len] of [['Idle',55,72],['Greet',36,80],['Run',7,20],['Walk',18,32],['Walk_Forward',60,64],['Graze',43,96],['Nap',58,120]]){
   await p.click('[data-act="'+a+'"]');await set('frame',v);
   await p.waitForFunction(s=>document.querySelector('#fval').textContent===s,v+' / '+len,{timeout:3500});
   assert.equal(await p.locator('[data-act][aria-pressed=true]').getAttribute('data-act'),a);
   console.log(a,await p.innerText('#fval'));await snap(a);
   if(['Nap','Graze'].includes(a)){
    await p.click('[data-view=face]');await p.waitForTimeout(200);await snap(a+'-face');await p.click('[data-view=main]');
   }
   if(a==='Walk_Forward'){
    await set('rate',2);await p.click('#toggle');await p.waitForFunction(()=>document.querySelector('#toggle').textContent==='재생',undefined,{timeout:3000});
    assert.equal(await p.innerText('#fval'),'64 / 64');await p.click('#toggle');await p.waitForFunction(()=>Number(document.querySelector('#frame').value)<60);
   }
  }
  await p.click('[data-act=Walk]');await p.waitForFunction(()=>Number(document.querySelector('#frame').value)>3);await p.click('#toggle');
  await set('head',-35);await set('jaw',14);await set('tail',-45);await p.click('[data-view=park]');await p.waitForTimeout(150);await snap('controls');
  await p.click('#reset');for(const key of ['head','tail','jaw'])assert.equal(await p.inputValue('#'+key),'0');
  for(const width of [320,390,768,1024]){
   await p.setViewportSize({width,height:800});let scroll=await p.evaluate(()=>document.documentElement.scrollWidth);
   console.log('Viewport',width,'scroll width',scroll);assert.equal(scroll,width);
  }
  console.log('errors',errors);assert.equal(errors.length,0)
 }finally{await b.close()}
})()
