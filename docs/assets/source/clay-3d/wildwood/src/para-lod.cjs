// The little park silhouette and the close-up use one animated skeleton and vertex buffer.
const fs=require('node:fs')
module.exports=function paraLod(simp,codec,packed){
 const glb=fs.readFileSync('../../para/model/Para-Detail.glb')
 const start=glb.readUInt32LE(12)+20
 const json=JSON.parse(glb.subarray(20,start).toString())
 function attr(i){
  const a=json.accessors[i],v=json.bufferViews[a.bufferView],type=({5126:Float32Array,5123:Uint16Array,5125:Uint32Array})[a.componentType]
  if(!type||v.byteStride)throw Error('Unexpected Para vertex layout')
  return new type(glb.buffer,glb.byteOffset+start+8+(v.byteOffset||0)+(a.byteOffset||0),a.count*({VEC3:3,SCALAR:1})[a.type])
 }
 let result=[]
 for(const mesh of json.meshes)for(const p of mesh.primitives){
  const ix=attr(p.indices),v=attr(p.attributes.POSITION),n=attr(p.attributes.NORMAL)
  if(ix.length<1300)continue
  const [low,err]=simp.simplifyWithAttributes(Uint32Array.from(ix),v,3,n,3,[.049,.049,.049],null,Math.ceil(ix.length*.112)*3,.037,['ErrorAbsolute','LockBorder'])
  const bytes=packed(codec.encodeIndexBuffer(low,low.length,4))
  result.push([ix.length,low.length,bytes]);console.log('Para',ix.length/3,low.length/3,err)
 }
 return result
}
