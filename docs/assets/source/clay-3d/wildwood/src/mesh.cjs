// Preserve the original vertices, pigments, skin weights and normals. The second
// topology is for the moving, wide orthographic camera only.
const fs=require('node:fs')
const {MeshoptEncoder:codec,MeshoptSimplifier:simp}=require(process.env.P+'/node_modules/.pnpm/meshoptimizer@0.22.0/node_modules/meshoptimizer')
const input=fs.readFileSync('world.bin'),meta=JSON.parse(fs.readFileSync('bay.json'))
let off=0
function take(type,count){
 const a=new type(input.buffer,input.byteOffset+off,count*3);off=(off+a.byteLength+3)&~3
 return a
}
const payload=[],out=[]
function packed(a){payload.push(Buffer.from(a));return a.byteLength}
const bucket=new Map()
function prepare(){
 for(const [name,n,t] of meta.models){
  const pos=take(Int32Array,n),normal=take(Int8Array,n),rgb=take(Uint8Array,n),faces=take(Uint32Array,t)
  const field=name.startsWith('Cove')
  const group=name.startsWith('@')?name:['Banks','Stonecrop','Garden','Tidepool','Palmetto'].includes(name)?'Shore':name==='Pearl Pier'?'Pier':name.startsWith('Boat')?'Boat - ferry':field?'Cove ground':
    ['Distant grove','Forest canopy','Island pines'].includes(name)?'Foliage':
    ['Sea arch','Cliff stones','Sunstone'].includes(name)?'Stone':['Gate 001','Perimeter','Promenade'].includes(name)?name:['Prairie home','Lookout'].includes(name)?'Attractions':'Village'
  if(!bucket.has(group))bucket.set(group,[])
  // The lagoon is an opaque horizontal surface. The park is raised above
  // the outside meadow. Keep a 1.9-tile safety strip at the boundary.
  let idx=faces
  if(field&&!name.includes('400')){
   const hidden=new Uint8Array(n)
   for(let i=0;i<n;i++)hidden[i]=pos[3*i+1]<-468?1:Math.abs(pos[3*i])+Math.abs(pos[3*i+2])<11400?2:0
   idx=new Uint32Array(faces.length);let v=0
   for(let i=0;i<faces.length;i+=3){
    const a=faces[i],b=faces[i+1],c=faces[i+2]
    if(hidden[a]&hidden[b]&hidden[c])continue
    idx[v++]=a;idx[v++]=b;idx[v++]=c
   }
   idx=idx.subarray(0,v)
  }
  bucket.get(group).push({name,pos,normal,rgb,idx,n})
 }
 if(off!==input.length)throw Error('world layout')
}
function topo(list,pos,compact,spacing,ship){
 // Depth-first Morton order lets adjacent clipped cells use one draw call.
 const cells=new Map()
 function spread(x){x=(x|(x<<4))&0x0f0f;x=(x|(x<<2))&0x3333;return (x|(x<<1))&0x5555}
 const edge=spacing*3000
 let size=0
 for(const model of list){
  const f=compact?model.simple:model.full
  size+=f.length
  for(let i=0;i<f.length;i+=3){
   const a=f[i],b=f[i+1],c=f[i+2]
   const x=Math.floor((pos[a*3]+pos[b*3]+pos[c*3])/edge)+64
   const z=Math.floor((pos[a*3+2]+pos[b*3+2]+pos[c*3+2])/edge)+64
   const code=ship?0:spread(x)+spread(z)*2
   if(!cells.has(code))cells.set(code,[])
   cells.get(code).push(a,b,c)
  }
 }
 const idx=new Uint32Array(size),chunks=[]
 let base=0
 for(const key of [...cells.keys()].sort((a,b)=>a-b)){
  const f=cells.get(key),lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity]
  idx.set(f,base)
  for(const i of f)for(let k=0;k<3;k++){
   let v=pos[3*i+k];lo[k]=Math.min(lo[k],v-3);hi[k]=Math.max(hi[k],v+3)
  }
  if(!ship)chunks.push([base,f.length,...lo,...hi])
  base+=f.length
 }
 return {idx,chunks}
}
async function run(){
 await Promise.all([codec.ready,simp.ready]);simp.useExperimentalFeatures=true
 prepare()
 for(const [key,list] of bucket){
  if(key.startsWith('@')){
   // A single vertex stream and three index ranges per repeated species.
   const {pos,normal,rgb,idx,n}=list[0]
   const family=key.slice(1)
   const trees=['Tamarind','Acacia','Laurel','Cedar','Spruce'].includes(family)
   const herb=['Blades','Sedge'].includes(family), rock=['Ochre','Granite','Slate','Flint'].includes(family)
   const points=Float32Array.from(pos,x=>x*.001),attr=new Float32Array(n*6)
   for(let i=0;i<n;i++)for(let j=0;j<3;j++){attr[i*6+j]=normal[3*i+j]/127;attr[i*6+3+j]=rgb[i*3+j]/255}
   const cap=trees?[5280,1580,794]:herb?[218,84,31]:rock?[685,298,126]:[1450,458,147]
   const parts=cap.map((count,lod)=>{
    if(idx.length<=count*3)return idx
    const s=[1,.43,.12][lod],w=[.008,.008,.008,.026,.026,.026].map(a=>a*s)
    return simp.simplifyWithAttributes(idx,points,3,attr,6,w,null,count*3,[.014,.083,.196][lod]*(trees?1:herb?.27:.648),['ErrorAbsolute'])[0]
   })
   const sizes=parts.map(f=>f.length)
   const joined=new Uint32Array(sizes.reduce((x,y)=>x+y))
   let start=0;for(const f of parts){joined.set(f,start);start+=f.length}
   const [map,count]=simp.compactMesh(joined)
   const bytes=new Uint8Array(count*20),coords=new Int32Array(bytes.buffer)
   for(let i=0;i<n;i++){
    const k=map[i];if(k===0xffffffff)continue
    for(let j=0;j<3;j++){coords[k*5+j]=pos[3*i+j];bytes[k*20+j+12]=normal[3*i+j];bytes[k*20+j+15]=rgb[3*i+j]}
   }
   const vb=packed(codec.encodeVertexBuffer(bytes,count,20)),ib=packed(codec.encodeIndexBuffer(joined,joined.length,4))
   out.push([key,count,sizes[0],joined.length,vb,ib,sizes,trees?'Trees':rock?'Rock':herb?'Herb':'Underwood'])
   console.log(key,count,sizes.map(n=>n/3),meta.stock[family].length)
   continue
  }
  const ship=key.startsWith('Boat'),n=list.reduce((acc,o)=>acc+o.n,0)
  const pos=new Int32Array(n*3),normal=new Int8Array(n*3),rgb=new Uint8Array(n*3)
  const board=key==='Promenade'?fs.readFileSync('timber.bin'):null
  if(board&&board.length!==2*n)throw Error('deck UV length')
  let offset=0
  for(const m of list){
   pos.set(m.pos,offset*3);normal.set(m.normal,offset*3);rgb.set(m.rgb,offset*3)
   const field=key==='Cove ground',forest=key==='Foliage'
   const path=key==='Promenade',gate=key==='Gate 001'||key==='Attractions',wall=key==='Perimeter'
   const littoral=key==='Shore'
   const ratio=littoral?.289:path?.287:wall?.246:gate?.318:field?.195:forest?.334:key==='Stone'?.498:.447
   const attr=new Float32Array(m.n*6)
   for(let i=0;i<m.n;i++)for(let j=0;j<3;j++){
    attr[i*6+j]=m.normal[i*3+j]/127
    attr[i*6+3+j]=m.rgb[i*3+j]/255
   }
   const w=littoral?.005:path?.005:wall?.006:gate?.009:field?.104:forest?.034:.025
   const v=littoral?.009:path?.023:wall?.018:gate?.026:field?.51:forest?.089:.052
   if(littoral){
    const [high]=simp.simplifyWithAttributes(m.idx,Float32Array.from(m.pos,x=>x*.001),3,attr,6,[.006,.006,.006,.018,.018,.018],null,Math.floor(m.idx.length/3*(m.name==='Stonecrop'?.39:m.name==='Palmetto'?.421:.69))*3,m.name==='Stonecrop'?.013:m.name==='Palmetto'?.017:.005,['ErrorAbsolute'])
    m.idx=high
   }
   if(path){
    const [high,detailErr]=simp.simplifyWithAttributes(m.idx,Float32Array.from(m.pos,x=>x*.001),3,attr,6,[.009,.009,.009,.024,.024,.024],null,15800*3,.0036,['ErrorAbsolute'])
    console.log('Path source',m.idx.length/3,'detail',high.length/3,detailErr)
    m.idx=high
   }
   if(wall){
    const [high,e]=simp.simplifyWithAttributes(m.idx,Float32Array.from(m.pos,x=>x*.001),3,attr,6,[.011,.011,.011,.021,.021,.021],null,50800*3,.009,['ErrorAbsolute'])
    console.log('Perimeter source',m.idx.length/3,high.length/3,e)
    m.idx=high
   }
   if(gate){
    const p=Float32Array.from(m.pos,x=>x*.001)
    const [high,detailErr]=simp.simplifyWithAttributes(m.idx,p,3,attr,6,[.014,.014,.014,.041,.041,.041],null,(key==='Attractions'?(m.name==='Lookout'?12600:19200):35000)*3,key==='Attractions'?.0038:.008,['ErrorAbsolute'])
    console.log(m.name,'source',m.idx.length/3,'detail',high.length/3,detailErr)
    m.idx=high
   }
   const [low,err]=ship?[m.idx,0]:simp.simplifyWithAttributes(m.idx,Float32Array.from(m.pos,x=>x*.001),3,attr,6,[w,w,w,v,v,v],null,Math.floor(m.idx.length/3*ratio)*3,wall?.041:field?.022:forest?.053:littoral?.059:.025,field?['ErrorAbsolute','LockBorder']:['ErrorAbsolute'])
   console.log(m.name,m.idx.length/3,low.length/3,err.toFixed(4))
   m.full=Uint32Array.from(m.idx,i=>i+offset)
   m.simple=Uint32Array.from(low,i=>i+offset)
   offset+=m.n
  }
  const detail=topo(list,pos,false,key==='Shore'?1.35:key==='Village'?1.87:['Stone','Cove ground','Perimeter'].includes(key)?1.591:3.34,ship)
  const lite=ship?null:topo(list,pos,true,key==='Shore'?2.08:key==='Village'?2.96:4.61,ship)
  const joined=new Uint32Array(detail.idx.length+(lite?.idx.length||0))
  joined.set(detail.idx);if(lite)joined.set(lite.idx,detail.idx.length)
  const [map,count]=simp.compactMesh(joined)
  // Stride 20 bytes is a multiple of four. Split attributes again at load.
  const bytes=new Uint8Array(count*20),coords=new Int32Array(bytes.buffer)
  for(let i=0;i<n;i++){
   const k=map[i];if(k===0xffffffff)continue
   if(board){bytes[k*20+18]=board[2*i];bytes[k*20+19]=board[2*i+1]}
   for(let j=0;j<3;j++){
    coords[k*5+j]=pos[3*i+j];bytes[k*20+j+12]=normal[3*i+j];bytes[k*20+j+15]=rgb[3*i+j]
   }
  }
  const vb=packed(codec.encodeVertexBuffer(bytes,count,20))
  const ib=packed(codec.encodeIndexBuffer(joined,joined.length,4))
  out.push([key,count,detail.idx.length,joined.length,vb,ib,detail.chunks,lite?.chunks||[]])
 }
 const hero=require('./para-lod.cjs')(simp,codec,packed)
 fs.writeFileSync('mobile.bin',Buffer.concat(payload))
 fs.writeFileSync('mobile.json',JSON.stringify({models:out,hero,stock:meta.stock,lookout:meta.lookout,layout:{pier:meta.layout.pier},tracks:meta.tracks,shore:meta.shore}))
 console.log('base bytes',input.length,'packed bytes',fs.statSync('mobile.bin').size)
}
run().catch(e=>{console.log(String(e.stack).slice(0,430));process.exitCode=1})
