export function animatePopulation(T,scene,boat,parts,meta){
 const v=(x,y,z)=>new T.Vector3(x,y,z)
 const {abs,cos,sin,PI,min,max}=Math,clamp=x=>min(1,max(0,x)),smooth=x=>clamp(x)**2*(3-2*clamp(x))
 const path=p=>new T.CatmullRomCurve3(p.map(q=>v(...q)),false,'centripetal')
 const {center:[cx,,cz],azimuth,entrance:entry,floor:deck}=meta.lookout
 function local(x,y,z){return [cx+cos(azimuth)*x+sin(azimuth)*z,y,cz-sin(azimuth)*x+cos(azimuth)*z]}
 const [[px,pz],[bx,bz]]=meta.layout.pier
 const pierLength=Math.hypot(px-bx,pz-bz)
 const foot=(x,z)=>.040-.249*smooth((z-11.55)/5.9)+.073*(1-smooth((((x-px)*(px-bx)+(z-pz)*(pz-bz))/pierLength-.32)/.692))
 const line=path([[5.79,-.122,25.04],[6.084,-.128,24.55],[7.56,-.134,20.59],...meta.tracks.slice(0,-2).map(([x,z])=>[x,foot(x,z),z]),local(.304,.04,1.081),local(entry,.045,.975),local(entry,.11,.893),local(entry,.18,.779),local(entry,.25,.665),local(entry,deck,.553),local(entry,deck,.286),local(entry,deck,-.194)])
 // Keep the two walking lanes through the stair. Fan out only after passing the sign.
 line.arcLengthDivisions=960
 const stops=[[-.508,-.271],[-.542,.15],[.011,-.268],[.562,.085]]
 const ferry=path([[5.57,0,25.927],[9.42,0,27.418],[12.85,0,30.1],[14.16,0,33.36],[12.55,0,36.91],[6.2,0,38.48],[-2,0,37.88],[-5.68,0,34.1],[-5.94,0,28.29],[-3.4,0,25.71],[1.296,0,24.3],[5.57,0,25.927]])
 function dots(n,transparent=false){
  const mat=transparent?new T.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:.52,depthWrite:false}):new T.MeshStandardMaterial({roughness:.818})
  // Wake glints have no visible underside. A 10-sided fan preserves the silhouette.
  const geometry=transparent?new T.CircleGeometry(1,10).rotateX(-Math.PI/2):new T.SphereGeometry(1,9,6)
  const m=new T.InstancedMesh(geometry,mat,n)
  m.instanceMatrix.setUsage(T.DynamicDrawUsage);m.frustumCulled=false;m.receiveShadow=!transparent;scene.add(m);return m
 }
 const people=dots(160),wake=dots(58,true),p=new T.Object3D(),m=new T.Object3D(),temp=new T.Matrix4(),color=new T.Color()
 const sphere=new T.Sphere(),guestArea=new T.Box3(new T.Vector3(-3.32,-.65,.045),new T.Vector3(8.92,1.52,26.1))
 const ferryArea=new T.Box3(new T.Vector3(-10,-1.54,21.42),new T.Vector3(19.08,2.989,43.45))
 let volume
 function visible(pt,radius,h){
  sphere.center.copy(pt);sphere.center.y+=h;sphere.radius=radius
  return volume.intersectsSphere(sphere)
 }
 const shirts=[0xe94e35,0x187da5,0xffbe18,0x117666,0xff8468,0x3968c8,0xffd276,0x519436]
 function dot(batch,x,y,z,w,h,d,c,a=0){
  m.position.set(x,y,z);m.rotation.x=a;m.scale.set(w,h,d);m.updateMatrix()
  batch.setMatrixAt(batch.count,temp.multiplyMatrices(p.matrix,m.matrix))
  batch.setColorAt(batch.count++,color.setHex(c))
 }
 function guest(j,route,u,side,time,direction,walking=true,looking=null){
  const pt=route.getPointAt(clamp(u));if(!visible(pt,1.05,.38))return
  const dir=route.getTangentAt(clamp(u))
  p.position.copy(pt);p.position.x+=dir.z*side;p.position.z-=dir.x*side
  const [dx,dz]=stops[j%4],spread=smooth(1-(1-u)*line.getLength()/.468)
  p.position.x+=spread*(cos(azimuth)*(dx-entry)+sin(azimuth)*(dz+.194))
  p.position.z+=spread*(-sin(azimuth)*(dx-entry)+cos(azimuth)*(dz+.194))
  const turn=spread*(1-spread)*4*Math.atan2(entry-dx,.274-dz)
  p.rotation.y=looking??(Math.atan2(dir.x,dir.z)+turn+(direction===-1?PI:0));p.scale.setScalar(j%4===3?.81:.937)
  p.updateMatrix()
  const body=shirts[j%8],skin=[0xffc183,0xba653a,0xffd398,0xdd8f51][j%4],hair=[0x55291f,0x44201a,0x942e19,0x3a2522][j%4],hat=j%2?0xffca4e:0xf5e2b0
  const step=walking?sin(time*10.711+j*2.74):0,bob=abs(step)*.022+.006*cos(time*3+j)
  const part=(...args)=>dot(people,...args)
  // Offset towards the ground projection of the key light, independent of walking direction.
  const yaw=p.rotation.y
  const ox=.099*cos(yaw)+.09*sin(yaw),oz=.099*sin(yaw)-.09*cos(yaw)
  const slope=direction*dir.y
  dot(wake,ox,.017+slope*oz,oz,.216,.19,.199,0x6f4121,-slope)
  dot(wake,0,.018,0,.132,.11,.111,0x572f13,-slope)
  part(0,.312+bob,0,.14,.161,.121,body)
  part(0,.307+bob,-.107,.103,.119,.061,j%3?0xab4927:0x236e69)
  part(0,.525+bob,.014,.164,.171,.159,skin)
  part(0,.592+bob,-.027,.176,.145,.167,hair)
  for(const k of [-1,1]){
   part(k*.066,.533+bob,.158,.016,.024,.014,0x351d16)
   part(k*.144,.303+bob,-k*.065*step,.046,.096,.049,skin,k*.57*step)
   part(k*.066,.155,k*.045*step,.059,.126,.055,0x29556c,-k*step*.593)
   part(k*.066,.041+max(0,k*step*.038),.022+k*.092*step,.063,.045,.098,0x5d3526)
  }
  if(j%3!==2){
   part(0,.651+bob,.037,.224,.03,.238,hat)
   part(0,.686+bob,0,.16,.115,.156,hat)
   part(0,.679+bob,0,.169,.046,.169,body)
  }else part(.094,.701+bob,-.049,.081,.081,.081,hair)
 }
 function step(dt,t,view){
  volume=view
  const showFerry=view.intersectsBox(ferryArea),showGuests=view.intersectsBox(guestArea)
  people.count=wake.count=0
  boat.visible=false
  if(showFerry){
  const trip=(t+8)%40,run=clamp((trip-12)/28),u=smooth(run)
  const center=ferry.getPointAt(u),dir=ferry.getTangentAt(u)
  boat.position.set(center.x,-.467+sin(t*2.52)*.032,center.z)
  boat.rotation.set(.019*sin(t*1.934),-Math.atan2(dir.z,dir.x),.021*sin(t*2.1),'YXZ')
  boat.visible=visible(boat.position,4.72,.48)
  if(boat.visible){
  p.position.copy(boat.position);p.position.y=-.454;p.rotation.set(0,boat.rotation.y,0);p.scale.setScalar(1);p.updateMatrix()
  dot(wake,0,-.002,0,2.454,.009,1.023,0x07586a)
  for(let i=0;i<28;i++){
   const f=(i/28+t*.26)%1,k=(i%2)*2-1,s=(.042+.052*Math.sin(f*PI))*(1-f)*1.32
   dot(wake,1.91-3.84*f-1.87*f*Math.sin(PI*run),.003,k*(.599+Math.sin(f*PI)*.383+.29*f+.124*cos(i*13)+f*Math.sin(PI*run)),s*1.93,.012,s*.69,0xd0fff7)
  }
  }
  }
  // Two shore parties, each stays in the park for one sailing.
  if(showGuests)for(let j=0;j<8;j++){
   const groupAge=(t+88-40*Math.floor(j/4))%80
   // Visitors closest to the stairs leave first. Ease back to the original
   // boarding order during the long return so the ferry cycle stays continuous.
   const slot=j%4,reverse=groupAge>40?1-smooth((groupAge-57)/22):0
   const age=(groupAge+80-1.7*(slot+(3-2*slot)*reverse))%80
   const arrival=age<32, returning=age>49
   const f=arrival?age/32:returning?(80-age)/31:1
   const side=(returning?-.174:.174)*smooth((1-f)*line.getLength()/.823)
   guest(j,line,f,side,t,returning?-1:1,arrival||returning,arrival||returning?null:azimuth-PI+stops[j%4][0]*.415+.072*cos(j+t))
  }
  for(const b of [people,wake]){
   b.visible=b.count>0
   if(!b.visible)continue
   for(const attr of [b.instanceMatrix,b.instanceColor]){
    attr.clearUpdateRanges();attr.addUpdateRange(0,b.count*attr.itemSize);attr.needsUpdate=true
   }
  }
  return showGuests||showFerry
 }
 return {step,people,wake
 }
}
