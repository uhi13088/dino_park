const fs=require('fs'),path=require('path'),{chromium}=require(process.env.P+'/node_modules/@playwright/test');
(async()=>{
const file=path.resolve('../checks/geometry.html');
fs.writeFileSync(file,'<canvas></canvas><pre id="report"></pre>'+['Detail','Field'].map(n=>'<script type="application/octet-stream" id="'+n+'">'+fs.readFileSync('../model/Para-'+n+'.glb').toString('base64')+'</script>').join('')+'<script>'+fs.readFileSync('../checks/test.js','utf8')+'</script>');
const b=await chromium.launch({args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
try{
const p=await b.newPage({viewport:{width:990,height:800}});p.on('pageerror',console.log);
await p.goto('file://'+file);await p.waitForFunction(()=>document.body.dataset.done,{}, {timeout:90000});const output=await p.locator('pre').textContent();
console.log(output);fs.writeFileSync('../checks/validation.json',output);
await p.locator('canvas').screenshot({path:'../checks/twelve.png'});
if(await p.locator('body').getAttribute('data-done')==='error')throw Error(output)
}finally{await b.close()}
})()
