const fs=require('fs'),path=require('path')
const P=process.env.P,client=P+'/apps/client',src=client+'/src/features/park',modules=client+'/node_modules'
const es=require(P+'/node_modules/.pnpm/esbuild@0.27.2/node_modules/esbuild')
const images=client+'/public/assets/ui/park-hud/'
const atl=Object.fromEntries(fs.readdirSync(images).filter(i=>i.endsWith('.webp')).map(i=>[i.slice(0,-5),'data:image/webp;base64,'+fs.readFileSync(images+i).toString('base64')]))
const hud=fs.readFileSync(src+'/components/ParkHud.tsx','utf8').replace('src={`/assets/ui/park-hud/${name}.webp`}', 'src={embedded[name]}').replace('src={`/assets/ui/park-hud/${leaderId}.webp`}','src={embedded[leaderId]}')
if(hud.includes('/assets/ui/park-hud/'))throw new Error('Update local image references')
es.build({entryPoints:['scene.js'],alias:{'lod-codec':P+'/node_modules/.pnpm/meshoptimizer@0.22.0/node_modules/meshoptimizer/meshopt_decoder.module.js',react:modules+"/react","react-dom":modules+"/react-dom"},nodePaths:[modules],bundle:true,platform:'browser',format:'esm',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},legalComments:'inline',outfile:'bundle.js',logLevel:'error',minify:true,plugins:[{name:'original-hud',setup(build){
 build.onResolve({filter:/^game-hud$/},()=>({path:src+'/components/ParkHud.tsx',namespace:'local'}))
 build.onLoad({filter:/.*/,namespace:'local'},()=>({loader:'tsx',contents:'const embedded='+JSON.stringify(atl)+';\n'+hud,resolveDir:src+'/components'}))
}}]}).catch(e=>{console.error(String(e).slice(0,200));process.exitCode=1})
