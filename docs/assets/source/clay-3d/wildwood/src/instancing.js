// Static plants remain instanced. Rebuild only visible lists after a camera change.
export function stand(T,geometry,material,transforms,counts,kind){
 const tree=kind==='Trees',herb=kind==='Herb',rock=kind==='Rock'
 const obj=new T.InstancedMesh(geometry,material,transforms.length)
 obj.frustumCulled=false;obj.receiveShadow=true;obj.matrixAutoUpdate=false
 const p=new T.Object3D()
 geometry.computeBoundingBox()
 const groups=transforms.map(([x,y,z,w,h,a,r,g,b])=>{
  p.position.set(x,y,z);p.scale.set(w,h,w);p.rotation.y=a;p.updateMatrix()
  const bounds=geometry.boundingSphere.clone().applyMatrix4(p.matrix)
  const box=geometry.boundingBox.clone().applyMatrix4(p.matrix)
  return {box,matrix:p.matrix.clone(),color:new T.Color(r*r,g*g,b*b),bounds}
 })
 const offsets=[0,counts[0],counts[0]+counts[1]]
 let level=2,last=new Int32Array(groups.length).fill(-1)
 // Published layouts can acquire land beyond the original plot.
 function exclude(mask){
  for(const item of groups){
   const e=item.matrix.elements
   item.excluded=mask(e[12],e[14],item.bounds.radius)
  }
 }
 function clip(frustum,density,wide,baking=false){
  const hi=tree?69:herb?77:rock?62:67,mid=tree?23:herb?34:27
  const threshold=density*(wide?.82:1)
  if(baking)level=tree?1:herb?2:1
  else if(threshold>(level===0?hi*.92:hi))level=0
  else level=threshold>(level===2?mid:mid*.92)?1:2
  geometry.setDrawRange(offsets[level],counts[level])
  let written=0,dirty=false
  for(let j=0;j<groups.length;j++){
   if(groups[j].excluded)continue
   const {matrix,color,bounds,box}=groups[j]
   // Include the full northern ridge in the one-time shadow pass, even when off screen.
   if(!baking&&(bounds.radius*density<1.6||!frustum.intersectsSphere(bounds)||!frustum.intersectsBox(box)))continue
   if(last[written]!==j){
    obj.setMatrixAt(written,matrix);obj.setColorAt(written,color)
    dirty=true;last[written]=j
   }
   ++written
  }
  obj.count=written
  if(dirty){
   for(const attr of [obj.instanceMatrix,obj.instanceColor]){
    attr.clearUpdateRanges();attr.addUpdateRange(0,written*attr.itemSize);attr.needsUpdate=true
   }
  }
 }
 return {obj,clip,exclude}
}
