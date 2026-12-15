import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {clone} from 'three/addons/utils/SkeletonUtils.js';
async function validate(){
const el=document.querySelector('#report'),result=[];
const renderer=new T.WebGLRenderer({antialias:true,canvas:document.querySelector('canvas')});
renderer.setSize(960,524);renderer.setClearColor(0xf3f2e6);renderer.toneMapping=T.NeutralToneMapping;
const scene=new T.Scene(),camera=new T.OrthographicCamera(-24,24,13.1,-13.1,.1,200);camera.position.set(0,23,65);camera.lookAt(0,0,0);
scene.add(new T.HemisphereLight(0xeef9ff,0xffde9e,1.8));const sun=new T.DirectionalLight(0xffefd2,2.54);sun.position.set(1,6,4);scene.add(sun);
let field;
for(const id of ['Detail','Field']){
 const str=atob(document.querySelector('#'+id).textContent);
 const g=await new GLTFLoader().parseAsync(Uint8Array.from(str,c=>c.charCodeAt(0)).buffer,'');
 const root=g.scene;const m=new T.AnimationMixer(root);let triangles=0;let bad=0;let low=Infinity,maxstep=0;
 root.traverse(o=>{if(!o.isSkinnedMesh)return;
  triangles+=o.geometry.index.count/3;
  let weights=o.geometry.attributes.skinWeight.array;
  for(let i=0;i<weights.length;i+=4)if(Math.abs(weights[i]+weights[i+1]+weights[i+2]+weights[i+3]-1)>.0002)bad++;
 });
 if(bad||g.animations.length!==7)throw Error('Bad skin '+bad);
 const names=[];
 for(const a of g.animations){
  const act=m.clipAction(a);act.setLoop(T.LoopOnce,1);act.clampWhenFinished=true;act.play();
  const prev={};const frameCount=Math.round(a.duration*24);
  for(let i=0;i<=frameCount;i++){
   m.setTime(i/24);root.updateMatrixWorld(true);
   if(a.name==='Walk_Forward'){
    for(const [n,off] of [['FootR',0],['FootL',16]]){
     const p=root.getObjectByName(n).getWorldPosition(new T.Vector3());
     if((i+off)%32>0 && (i+off)%32<=16 && prev[n])maxstep=Math.max(maxstep,p.distanceTo(prev[n]));prev[n]=p;
    }
   }
   {
    root.traverse(o=>{if(!o.isSkinnedMesh)return;
     o.skeleton.update();
     const v=new T.Vector3();
     const pos=o.geometry.attributes.position;
     for(let j=0;j<pos.count;j++){

      o.getVertexPosition(j,v);v.applyMatrix4(o.matrixWorld);
      low=Math.min(v.y,low);
     }
    })
   }
  }
  if(a.name==='Walk_Forward'&&Math.abs(root.getObjectByName('Root').position.x-9.6)>.0001)throw Error('Lost forward motion');
  names.push(a.name);act.stop();
 }
 result.push({id,triangles,clips:names,lowestVertex:low,sliding:maxstep,invalidWeights:bad});
 if(maxstep>.0001||low<-.0002||!Number.isFinite(low))throw Error('Contact');
 if(id==='Field')field=g;
}
const crowd=[];
for(let i=0;i<12;i++){
 const model=clone(field.scene);model.position.set((i%4-1.5)*11,-11.6+8.65*Math.floor(i/4),0);
 model.rotation.y=.42*Math.cos(i*.87);scene.add(model);
 const m=new T.AnimationMixer(model),a=m.clipAction(field.animations.find(a=>a.name===['Walk','Idle','Run','Greet','Graze','Nap'][i%6]));a.play();a.time=i*.307;crowd.push(m)
}
for(let i=0;i<24;i++){
 for(const m of crowd)m.update(1/24);
 renderer.render(scene,camera);
 if(renderer.info.render.triangles<12*result[1].triangles)throw Error('Missing model');
 await new Promise(requestAnimationFrame);
}
result.push({instances:crowd.length,drawCalls:renderer.info.render.calls,triangles:renderer.info.render.triangles,frames:24});
el.textContent=JSON.stringify(result,null,2);document.body.dataset.done='1';
}
validate().catch(e=>{document.querySelector('pre').textContent=String(e.stack);document.body.dataset.done='error'})
