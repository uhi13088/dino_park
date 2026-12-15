const {chromium}=require(process.env.P+'/node_modules/@playwright/test')
const path=require('path'),assert=require('node:assert/strict')
;(async()=>{
 const browser=await chromium.launch({args:['--enable-gpu','--use-angle=metal']})
 const errors=[]
 try{
  const p=await browser.newPage({viewport:{width:844,height:390},hasTouch:true,reducedMotion:'reduce'})
  p.setDefaultTimeout(12500)
  p.on('pageerror',e=>errors.push(e.message.slice(0,260)))
  p.on('console',e=>{if(e.type()==='error')errors.push(e.text().slice(0,320))})
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('external '+r.url().slice(0,40))})
  const loc=sel=>p.locator(sel),click=sel=>loc(sel).click(),btn=key=>p.getByRole('button',{name:key,exact:true}).click()
  const frame=()=>p.evaluate(()=>new Promise(res=>requestAnimationFrame(()=>requestAnimationFrame(()=>res(true)))))
  const shot=async name=>{await frame();await p.screenshot({path:'../checks/'+name+'.png'})}
  await p.goto('file://'+path.resolve('../Crescent-Bay.html'))
  await p.waitForSelector('body[data-ready]',{timeout:70000})
  await p.waitForFunction(()=>Array.from(document.images).every(i=>i.complete&&i.naturalWidth>1))
  for(const [width,height] of [[844,390],[640,296],[390,844],[320,670],[1280,720]]){
    await p.setViewportSize({width,height});await frame()
    await shot('hud'+width)
    const off=await p.evaluate(()=>[...document.querySelectorAll('header button,nav a,nav button,.park-hud__zoom button')].filter(n=>{
      const {left,top,right,bottom,width,height}=n.getBoundingClientRect()
      return width===0||left<-.1||right>innerWidth+.1||top<-.1||bottom>innerHeight+.1
    }).map(n=>n.textContent||n.getAttribute('aria-label')))
    console.log(width,height,'offscreen',JSON.stringify(off))
    if(off.length)errors.push('outside '+width+' '+off)
    await btn('더 보기')
    if(width===844||width===320)await shot('menu'+width)
    await click('[data-p="5"]')
    await loc('#back').waitFor()
    if(width===844)await shot('hudTrees')
    await click('#back')
  }
  await p.setViewportSize({width:844,height:390});await frame()
  await click('a[href="/exploration"]')
  await click('[data-p="6"]');await shot('hudCoast');await click('#back')
  await click('#plus');await frame();await click('#minus');await frame()
  await click('#fit');await shot('atlas')
  await click('.park-island-overview__parcels');await loc('#islandInfo').waitFor()
  await click('#plus');await click('#minus');await click('.park-island-overview__pin')
  await btn('건설');await btn('건설 격자 보기');await shot('plot');await click('#back')
  for(const sel of ['[aria-label="파크 리더"]','a[href="/great-figures"]','.park-hud__resources button:first-child','.park-hud__actions--management button:first-child']){
   await loc(sel).first().click();await loc('section.detail').waitFor();await click('.park-world__close')
  }
  await click('a[href="/dinosaur"]')
  for(const a of ['Walk','Graze','Nap','Greet','Idle']){
   await click('[data-a="'+a+'"]');await frame()
   assert.equal(await loc('[data-a="'+a+'"]').getAttribute('aria-pressed'),'true')
  }
  await btn('일시정지');await shot('hero');await click('#back')
  await btn('더 보기');await click('#hide');await click('#restore')
  for(const i of [2,3,4,7,8,9,10,11,12,13,0]){
   await btn('더 보기');await click('[data-p="'+i+'"]');await frame()
  }
  await p.mouse.move(330,180);await p.mouse.down();await p.mouse.move(315,149,{steps:4});await p.mouse.up()
  await p.mouse.wheel(0,-100);await p.keyboard.press('1');await frame()
  console.log('OK: 14 cameras, atlas, 5 moves, grid, zoom, menu, and pan')
  assert.deepEqual(errors,[])
 }finally{console.log('issues',JSON.stringify(errors).slice(0,980));await browser.close()}
})().catch(e=>{console.error(String(e).slice(0,660));process.exitCode=1})
