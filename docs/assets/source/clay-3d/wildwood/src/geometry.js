import * as T from 'three'
import {stand} from './instancing'
import {MeshoptDecoder as codec} from 'lod-codec'

const lut=Uint8Array.from({length:256},(_,i)=>Math.round(255*new T.Color().setRGB(i/255,0,0,T.SRGBColorSpace).r))
export async function landscape({meta,bytes,base,coatings,boat,scene}){
 await codec.ready
 let offset=0
 const take=size=>bytes.subarray(offset,offset+=size)
 const stands=[],regions=[],fixed=[],parts={},silhouette=new Map()
 const indexBuffer=(n,ib,count)=>{
  const array=count<65535?new Uint16Array(n):new Uint32Array(n)
  codec.decodeIndexBuffer(new Uint8Array(array.buffer),n,array.BYTES_PER_ELEMENT,take(ib))
  return array
 }
 const list=(cells,base)=>cells.map(([start,count,x,y,z,u,v,w])=>({
  start:start+base,count,box:new T.Box3(new T.Vector3(x,y,z).multiplyScalar(.001),new T.Vector3(u,v,w).multiplyScalar(.001))
 }))
 for(const [name,n,first,total,vb,ib,hi,lo] of meta.models){
  const raw=new Int32Array(n*5),stream=new Uint8Array(raw.buffer)
  codec.decodeVertexBuffer(stream,n,20,take(vb))
  const xyz=new Float32Array(n*3),norm=new Int8Array(n*3),rgb=new Uint8Array(n*3)
  for(let i=0;i<n;i++)for(let j=0;j<3;j++){
   xyz[i*3+j]=raw[5*i+j]*.001
   norm[i*3+j]=stream[20*i+j+12]
   rgb[3*i+j]=lut[stream[20*i+j+15]]
  }
  const geom=new T.BufferGeometry()
  geom.setAttribute('position',new T.BufferAttribute(xyz,3))
  geom.setAttribute('normal',new T.BufferAttribute(norm,3,true))
  geom.setAttribute('color',new T.BufferAttribute(rgb,3,true))
  geom.setIndex(new T.BufferAttribute(indexBuffer(total,ib,n),1))
  if(name==='Promenade'){
   const st=new Uint8Array(n*2)
   for(let i=0;i<n;i++){st[2*i]=stream[i*20+18];st[2*i+1]=stream[i*20+19]}
   geom.setAttribute('uv',new T.BufferAttribute(st,2,true))
  }
  geom.computeBoundingSphere()
  if(name.startsWith('@')){
   const coating=lo==='Rock'?coatings.Cairn:coatings.Leaves
   const group=stand(T,geom,coating,meta.stock[name.slice(1)],hi,lo)
   group.obj.name=name;fixed.push(group.obj);stands.push(group);scene.add(group.obj)
   continue
  }
  const ship=name.startsWith('Boat'),m=coatings[name]||base
  const obj=parts[name]=new T.Mesh(geom,ship?m:[m])
  obj.name=name;obj.receiveShadow=true;obj.matrixAutoUpdate=false
  if(!ship){
   regions.push({geom,first,hi:list(hi,0),lo:list(lo,first)})
   fixed.push(obj)
  }
  ;(ship?boat:scene).add(obj)
 }
 for(const [n,q,size] of meta.hero)silhouette.set(n,indexBuffer(q,size,0))
 if(offset!==bytes.length)throw Error('Mesh buffer length')
 bytes=null
 const all=()=>{for(const {clip} of stands)clip(null,0,false,true);for(const {geom,first} of regions){geom.clearGroups();geom.addGroup(0,first,0)}}
 const cull=(frustum,wide,px)=>{
  for(const batch of stands)batch.clip(frustum,px,wide)
  for(const {geom,hi,lo} of regions){
   geom.clearGroups()
   let last
   for(const {box,count,start} of (wide||px<25?lo:hi)){
    if(!frustum.intersectsBox(box))continue
    // A short hidden gap costs less than another state change on mobile.
    // Bound the number of extra indices when merging adjacent cells.
    const gap=last?start-last.start-last.count:Infinity
    if(gap===0||(gap<=((wide||px<25)?1278:1830)))last.count+=gap+count
    else {geom.addGroup(start,count,0);last=geom.groups.at(-1)}
   }
  }
 }
 function setupPara(para){
  const pieces=[]
  para.traverse(o=>{
   if(!o.isMesh)return
   const geo=o.geometry,source=geo.index.array,to=silhouette.get(source.length)
   if(!to)return
   // One index buffer, two ranges. The UVs, animations and joint transforms stay shared.
   const ix=new source.constructor(source.length+to.length)
   ix.set(source);ix.set(to,source.length);geo.setIndex(new T.BufferAttribute(ix,1))
   pieces.push([geo,source.length,to.length])
  })
  silhouette.clear()
  let far
  return pixels=>{
   const next=pixels<(far?44:38)
   if(next===far)return
   far=next
   for(const [geo,n,m] of pieces)geo.setDrawRange(far?n:0,far?m:n)
  }
 }
 const exclude=mask=>stands.forEach(batch=>batch.exclude(mask))
 return {fixed,parts,cull,all,setupPara,exclude}
}
