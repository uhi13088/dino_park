import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
const $=q=>document.querySelector(q),all=q=>[...document.querySelectorAll(q)],radians=T.MathUtils.degToRad;
const stage=$('#stage'),canvas=$('canvas'),status=$('#status');
function fail(e){status.hidden=false;status.textContent='3D 화면을 열 수 없습니다. WebGL을 지원하는 브라우저로 열어 주세요.';console.error(e)}
async function main(){
const renderer=new T.WebGLRenderer({alpha:true,antialias:true,canvas,powerPreference:'low-power'});
renderer.setPixelRatio(Math.min(devicePixelRatio,2));
renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap;
renderer.toneMapping=T.NeutralToneMapping;renderer.toneMappingExposure=1.01;
const scene=new T.Scene(),camera=new T.OrthographicCamera(-7,7,7,-7,.1,125);
const controls=new OrbitControls(camera,canvas);
controls.enablePan=false;controls.enableDamping=true;controls.dampingFactor=.14;controls.minZoom=.74;controls.maxZoom=3.35;controls.minPolarAngle=.13;controls.maxPolarAngle=Math.PI*.51;
const lead=new T.HemisphereLight(0xfff6e6,0xffdda2,1.47);scene.add(lead);
function light(col,intensity,x,y,z){
 const o=new T.DirectionalLight(col,intensity);o.position.set(x,y,z);scene.add(o);return o;
}
const key=light(0xfff0d4,2.44,1.2,12.6,7.1);key.castShadow=true;scene.add(key.target);
Object.assign(key.shadow.camera,{left:-8,right:8,top:9,bottom:-8,near:.1,far:32});key.shadow.mapSize.set(1536,1536);key.shadow.normalBias=.021;key.shadow.bias=-.00027;key.shadow.radius=3.6;
light(0xffdda1,2.34,-6,7,-5);light(0xd4efff,.85,6,3,-4);
const mat=(color,roughness=.81)=>new T.MeshStandardMaterial({color,roughness});
const mesh=(g,m,x=0,y=0,z=0)=>{
 const o=new T.Mesh(g,m);o.position.set(x,y,z);scene.add(o);o.castShadow=o.receiveShadow=true;return o;
};

function shade(x,y,z,w,d,alpha){
 const cvs=document.createElement('canvas');cvs.width=cvs.height=128;
 const ctx=cvs.getContext('2d'),g=ctx.createRadialGradient(64,64,0,64,64,64);
 g.addColorStop(0,'rgba(47,30,9,1)');g.addColorStop(.59,'rgba(49,30,9,.58)');g.addColorStop(1,'rgba(65,48,21,0)');
 ctx.fillStyle=g;ctx.fillRect(0,0,128,128);
 const obj=new T.Mesh(new T.PlaneGeometry(w,d),new T.MeshBasicMaterial({transparent:true,map:new T.CanvasTexture(cvs),opacity:alpha,depthWrite:false}));
 obj.position.set(x,y,z);obj.rotation.x=-Math.PI/2;scene.add(obj);return obj;
}
const platformShadow=shade(0,-.888,0,13.4,9.72,.42),bodyShadow=shade(-.14,.001,0,7.3,5.3,.19);
const geometry=new T.SphereGeometry(1,14,10);
const load=async sel=>{
 const str=atob($(sel).textContent.trim()),buf=new Uint8Array(str.length);
 for(let i=0;i<str.length;i++)buf[i]=str.charCodeAt(i);
 return new GLTFLoader().parseAsync(buf.buffer,'');
};
const [gltf,grove]=await Promise.all([load('#asset'),load('#grove')]);
scene.add(grove.scene);
grove.scene.traverse(o=>{if(o.isMesh)o.castShadow=o.receiveShadow=true});
const sprig=new T.Group();scene.add(sprig);sprig.position.set(4.58,0,.34);
const herbs=[mat(0x468542),mat(0x87b642),mat(0x4c9f52),mat(0xb1c644)];
function ellipsoid(root,material,x,y,z,w,h,d,tilt,turn=0){
 const o=new T.Mesh(geometry,material);o.position.set(x,y,z);o.scale.set(w,h,d);o.rotation.set(0,turn,tilt,'YXZ');
 o.castShadow=o.receiveShadow=true;root.add(o);return o;
}
for(let i=0;i<12;i++){
 const a=i*2.39996,h=.39+.074*i,rad=.34*(1-i/12)+.074;
 ellipsoid(sprig,herbs[i%4],rad*Math.cos(a),h,rad*Math.sin(a),.202,h*1.035,.086,.04-.55*(1-i/12),-a);
}
const walkStage=new T.Group();scene.add(walkStage);walkStage.visible=false;
for(const [r,y,h,m] of [[3.8,-.48,.77,mat(0xaf713b)],[3.95,-.15,.3,mat(0x94b753)]]){
 const pad=new T.Mesh(new T.CylinderGeometry(r,r-.054,h,64),m);pad.scale.x=3;pad.position.set(4.8,y,0);pad.receiveShadow=true;walkStage.add(pad);
}
for(let j=0;j<16;j++){
 const x=-4.8+j*1.29,z=(j%2?1:-1)*(2.22+.53*Math.sin(j*5));
 for(let i=-1;i<2;i++)ellipsoid(walkStage,herbs[(j+i+1)%4],x+i*.138,.11,z,.091,.24+.08*Math.cos(j+i),.079,-.58*i);
}
const para=gltf.scene;scene.add(para);const nodes={};
para.traverse(o=>{
 if(o.isMesh){o.castShadow=true;o.receiveShadow=true;o.frustumCulled=false}
 if(o.isBone)nodes[o.name]=o;
});
const foots=['FootL','FootR'].map(k=>({o:nodes[k],s:shade(0,.003,0,2.86,1.86,.42)}));
let act,playing=!matchMedia('(prefers-reduced-motion: reduce)').matches,tm=0,now=performance.now(),angle='main',dirty=true;
const mixer=new T.AnimationMixer(para),clips=Object.fromEntries(gltf.animations.map(c=>[c.name,c]));
function highlight(what,which){all('[data-'+what+']').forEach(b=>b.setAttribute('aria-pressed',b.dataset[what]===which?'true':'false'))}
function play(v){playing=v;$('#toggle').textContent=playing?'일시정지':'재생';dirty=true}
let travel=false,offset=0,transition=0;
function makePose(){
 return Object.values(nodes).map(b=>({b,p:b.position.clone(),q:b.quaternion.clone()}));
}
function storePose(pose){
 for(const {b,p,q} of pose){p.copy(b.position);q.copy(b.quaternion)}
}
// Keep the displayed transition pose separate from the mixer's unmodified pose.
const snapshot=makePose(),animatedPose=makePose();
function change(n){
 if(act){
  storePose(snapshot);
  transition=n==='Walk_Forward'||travel?0:.19;
  act.stop();
  // stop() restores the rig. Three may skip writing a constant track, such
  // as Root.position in Walk, so never restore the previous action over it.
  storePose(animatedPose);
 }
 travel=n==='Walk_Forward';
 if(!travel&&offset){camera.position.x-=offset;controls.target.x-=offset;offset=0}
 walkStage.visible=travel;grove.scene.visible=platformShadow.visible=!travel;
 tm=0;act=mixer.clipAction(clips[n]);act.reset().play();
 $('#frame').max=Math.round(clips[n].duration*24);highlight('act',n);dirty=true;}
function view(k){
 angle=k;const [az,el,cx,cy,zoom]={main:[25,13,-.14,3.21,1],park:[45,26.565,-.12,3.32,.94],side:[0,5,-.4,3.5,1],face:[44,6,2.213,5.974,1.95]}[k];
 offset=0;camera.zoom=zoom;controls.target.set(cx,cy,0);
 const a=radians(az),b=radians(el);camera.position.set(25*Math.cos(b)*Math.sin(a)+cx,25*Math.sin(b)+cy,25*Math.cos(b)*Math.cos(a));camera.updateProjectionMatrix();controls.update();highlight('view',k);dirty=true;
}
function adjust(){
 const w=stage.clientWidth,h=stage.clientHeight,ratio=w/h;
 const width=Math.max(12.9,12.23*ratio);camera.left=-width/2;camera.right=width/2;camera.top=width/(2*ratio);camera.bottom=-camera.top;camera.updateProjectionMatrix();
 renderer.setSize(w,h,false);dirty=true;
}
function range(){for(let key of ['head','tail','jaw','rate']){
 const v=+$('#'+key).value;$('output[for="'+key+'"]').textContent=key==='rate'?v.toFixed(2)+'×':v+'°';
}dirty=true;}
all('[data-act]').forEach(b=>b.onclick=()=>{change(b.dataset.act);play(true)});
all('[data-view]').forEach(b=>b.onclick=()=>view(b.dataset.view));
$('#toggle').onclick=()=>{if(!playing&&travel&&tm>=act.getClip().duration-.001)tm=0;play(!playing)};
$('#frame').oninput=e=>{play(false);transition=0;tm=(+e.target.value-1)/24};
$('#reset').onclick=()=>{['head','tail','jaw'].forEach(k=>$('#'+k).value='0');range()};
all('input:not(#frame)').forEach(e=>e.oninput=range);
controls.addEventListener("change",()=>{$(".hint").hidden=camera.zoom>1.23;$("header").hidden=camera.zoom>1.23;dirty=true});controls.addEventListener('start',()=>highlight('view','free'));
new ResizeObserver(adjust).observe(stage);adjust();view('main');range();change('Idle');play(playing);
const flat=new T.Vector3(),up=new T.Vector3(0,1,0),side=new T.Vector3(0,0,1);
const scratch=new T.Quaternion();
function turn(name,axis,deg){
 const bone=nodes[name],parent=bone.parent;
 parent.getWorldQuaternion(scratch);const local=axis.clone().applyQuaternion(scratch.invert());
 bone.quaternion.premultiply(scratch.setFromAxisAngle(local,radians(deg)));
}
function draw(t){
 let dt=Math.min(.083,Math.max(0,(t-now)/1000));now=t;controls.update();
 if(playing||dirty){
  const duration=act.getClip().duration;
  if(playing){
   tm+=dt*(+$('#rate').value);
   if(travel&&tm>=duration){tm=duration-.00001;play(false)}
   else tm%=duration;
  }
  for(const {b,p,q} of animatedPose){b.quaternion.copy(q);b.position.copy(p)}
  mixer.setTime(tm);
  storePose(animatedPose);
  const m=tm/duration;
  const next=travel?nodes.Root.position.x:0;
  camera.position.x+=next-offset;controls.target.x+=next-offset;offset=next;
  bodyShadow.position.x=offset-.14;
  key.position.x=1.2+offset;key.target.position.x=offset;
  const feed=act.getClip().name==='Graze';
  sprig.visible=feed;
  if(feed){
   const amp=T.MathUtils.smoothstep(m,0,.155)*(1-T.MathUtils.smoothstep(m,.805,1));
   sprig.scale.setScalar(Math.max(.001,amp));
   sprig.scale.y*=.838-.045*T.MathUtils.smoothstep(m,.31,.77)+.03*Math.cos((m-.312)*44.61);
   sprig.rotation.z=.039*Math.sin(44*m);
  }
  turn('Head',up,+$('#head').value);turn('Jaw',side,-$('#jaw').value*(1-.58*Math.min(1,Math.abs(nodes.Jaw.quaternion.x)*8)));
  for(let j=1;j<=4;j++)turn('Tail0'+j,up,+$('#tail').value*.25);
  if(transition>0){
    transition=Math.max(0,transition-dt);const f=T.MathUtils.smoothstep(transition,0,.19);
    for(const {b,p,q} of snapshot){b.position.lerp(p,f);b.quaternion.slerp(q,f)}
  }
  if(angle==='face'){
   nodes.Head.getWorldPosition(flat);
   flat.x+=.21;flat.y+=.38;
   camera.position.add(flat.sub(controls.target));controls.target.add(flat);
  }
  for(const f of foots){
   f.o.getWorldPosition(flat);f.s.position.x=flat.x+.41;f.s.position.z=flat.z;f.s.material.opacity=.44*Math.max(.05,1-1.86*Math.max(0,flat.y-.62));
  }
  const fr=Math.min(+$('#frame').max,Math.floor(tm*24+.00001)+1);
  $('#frame').value=fr;$('#fval').textContent=fr+' / '+$('#frame').max;
  renderer.render(scene,camera);dirty=false;status.hidden=true;
 }
 requestAnimationFrame(draw);
}
draw(performance.now());
}
main().catch(fail)
