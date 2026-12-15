import {bakeSun} from './sunshine'
import {landscape} from './geometry'
import {stillView} from './cache'
import {finishes} from './brush'
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {gunzipSync} from 'three/addons/libs/fflate.module.js'
import {ocean} from './water'
import {animatePopulation} from './guests'
import {interfaceForPark} from './controls'
const $=q=>document.querySelector(q);
const unpack=id=>{const elem=$('#'+id),s=atob(elem.textContent.trim()),b=new Uint8Array(s.length)
 for(let i=0;i<s.length;i++)b[i]=s.charCodeAt(i);elem.remove();return gunzipSync(b).buffer}
async function init(){
 const canvas=$('canvas'),gl=new T.WebGLRenderer({canvas,alpha:false,antialias:true,powerPreference:'low-power'})
 gl.toneMapping=T.NeutralToneMapping;gl.toneMappingExposure=1.04
 gl.shadowMap.enabled=true;gl.shadowMap.type=T.PCFShadowMap
 const scene=new T.Scene(),cam=new T.OrthographicCamera(-20,20,11,-11,.2,200)
 scene.background=new T.Color(0x92dac9)
 const meta=JSON.parse($('#meta').textContent);$('#meta').remove()
 const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:.88})
 const coatings=await finishes(mat,unpack('contact'))
 const boat=new T.Group;scene.add(boat)
 const {fixed,parts,all,cull,setupPara}=await landscape({meta,bytes:new Uint8Array(unpack('geo')),base:mat,coatings,boat,scene})
 const sea=await ocean(meta,unpack('prism'),unpack('brine'));scene.add(sea)
 const hemi=new T.HemisphereLight(0xf0fbff,0xffe1cd,1.23);scene.add(hemi)
 function light(color,intensity,x,y,z){
  const l=new T.DirectionalLight(color,intensity);l.position.set(x,y,z);scene.add(l,l.target);return l
 }
 const sun=light(0xfff7e9,2.56,-29,45,32)
 sun.castShadow=true;sun.target.position.set(0,0,6)
 Object.assign(sun.shadow.camera,{left:-29,right:29,top:25,bottom:-25,near:.1,far:110})
 const ctx=gl.getContext(),mapDim=Math.min(gl.capabilities.maxTextureSize,ctx.getParameter(ctx.MAX_RENDERBUFFER_SIZE),3072);sun.shadow.mapSize.set(mapDim,mapDim);sun.shadow.normalBias=.021;sun.shadow.bias=-.00018;sun.shadow.radius=2.3
 sun.shadow.autoUpdate=false;sun.shadow.needsUpdate=true
 light(0xffe2af,1.37,-3,7,-8);light(0xc9e7ff,.79,7,4,1)
 const data=await new GLTFLoader().parseAsync(unpack('para'),'')
 const para=data.scene;para.scale.setScalar(.193);para.position.set(-.707,.123,0);para.rotation.y=-.21;scene.add(para)
 para.traverse(o=>{if(o.isMesh){o.castShadow=o.receiveShadow=true;o.frustumCulled=false}})
 const mixer=new T.AnimationMixer(para),actions=Object.fromEntries(data.animations.map(c=>[c.name,mixer.clipAction(c)]))
 let action,elapsed=0;
 function motion(name){
  if(action===actions[name])return
  action?.fadeOut(.21);action=actions[name];action.reset().fadeIn(.21).play();elapsed=0
 }
 motion('Idle');mixer.update(.25)
 // Dedicated moving contact and silhouette shadow on the habitat turf.
 const key=light(0xfff5df,.001,-4.7,6.6,4.4);key.target.position.set(-.707,0,0);key.castShadow=true
 Object.assign(key.shadow.camera,{left:-1.68,right:1.68,top:1.65,bottom:-1.65,near:.1,far:15})
 key.shadow.mapSize.set(768,768);key.shadow.normalBias=.004;key.shadow.bias=-.00028;key.shadow.radius=2.4
 const floor=new T.Mesh(new T.PlaneGeometry(2.99,2.99),new T.ShadowMaterial({color:0x311c0a,opacity:.43,depthWrite:false}))
 floor.position.set(-.707,.126,0);floor.rotation.order='YXZ';floor.rotation.set(-Math.PI*.5,Math.PI/4,0,'YXZ');floor.receiveShadow=true;scene.add(floor)
 const population=animatePopulation(T,scene,boat,parts,meta)
 const detail=setupPara(para)
 const cache=stillView(gl,scene,cam,fixed,[boat,sea,para,population.people,population.wake,floor])
 const volume=new T.Frustum,clip=new T.Matrix4,previous=new T.Matrix4
 const habitat=new T.Box3(new T.Vector3(-3.012,-.03,-2.282),new T.Vector3(1.595,1.956,2.282))
 let narrow=null,animGap=0
 function reset(){
  cache.release();previous.identity();narrow=null
 }
 function bake(){
  reset();all()
  for(const obj of fixed)obj.castShadow=obj!==parts['Cove ground']
  para.traverse(o=>{if(o.isMesh)o.castShadow=false})
  key.shadow.autoUpdate=false;key.shadow.needsUpdate=false
  cam.position.set(0,48,59);cam.lookAt(0,0,3)
  bakeSun(gl,sun,()=>gl.render(scene,cam))
  // Three updates instance buffers once per render cycle. Finish the shadow
  // pass before uploading the camera's visible list, without redrawing the park.
  gl.render(new T.Scene(),cam)
  for(const obj of fixed)obj.castShadow=false
  para.traverse(o=>{if(o.isMesh)o.castShadow=true})
  key.shadow.autoUpdate=false
 }
 gl.setSize(4,4,false);bake()
 // Drop attachments while their original context is lost. Never delete old
 // WebGL handles after Three has created the replacement context.
 canvas.addEventListener('webglcontextlost',()=>{
  reset()
  for(const light of [sun,key]){
   light.shadow.map?.dispose()
   light.shadow.map=null
  }
 })
 canvas.addEventListener('webglcontextrestored',bake)
 document.addEventListener('visibilitychange',()=>{if(document.hidden)reset()})
 function update(dt,t,moving,playing,grid){
  const px=canvas.clientWidth/(cam.right-cam.left)
  const high=!moving||px>46||cam.right-cam.left<20
  clip.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse)
  if(!clip.equals(previous)||high!==narrow){
   cache.invalidate();narrow=high
   previous.copy(clip);volume.setFromProjectionMatrix(clip)
   cull(volume,!high,px)
   detail(px)
   para.visible=floor.visible=volume.intersectsBox(habitat)
   sea.visible=sea.inView(volume)
  }
  const crowdZone=population.step(dt,t,volume)
  sea.material.uniforms.clock.value=t
  const hull=sea.material.uniforms.hull.value
  if(boat.visible)hull.set(boat.position.x,boat.position.z,Math.cos(boat.rotation.y),Math.sin(boat.rotation.y))
  else hull.x=300
  if(para.visible){
   mixer.update(animGap+dt);animGap=0
   elapsed+=dt
   if(action===actions.Walk){
    para.position.x=-.707+.29*Math.sin(elapsed*1.75)
    para.rotation.y=-.21+1.57*(1-Math.tanh(Math.cos(elapsed*1.75)*3.6))
   }else{
    para.position.x+=(-.707-para.position.x)*Math.min(1,dt*6)
    para.rotation.y+=(-.14-para.rotation.y)*Math.min(1,dt*6)
   }
  }else{animGap+=dt;elapsed+=dt}
  const activity=para.visible||crowdZone?30:sea.visible?20:0
  if(cache.pending||(!moving&&playing&&activity&&!cache.valid&&!cache.disabled)){
   key.shadow.needsUpdate=false
   cache.stage(grid)
  }
  key.shadow.needsUpdate=para.visible
  cache.draw()
  return activity
 }
 interfaceForPark({scene,cam,gl,para,parts,boat,canvas,motion,update,reset})
}
init().catch(e=>{console.error(e.stack);$('#status').textContent='화면을 열 수 없어요. WebGL 2를 지원하는 브라우저에서 열어 주세요.'})
