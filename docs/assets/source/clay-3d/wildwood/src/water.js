import * as T from 'three'
export async function ocean(meta,lut,map,edgeUrl){
 const data=(values,format,repeat)=>{
  const t=new T.DataTexture(new Uint8Array(values),256,256,format)
  t.minFilter=T.LinearMipmapLinearFilter;t.magFilter=T.LinearFilter;t.generateMipmaps=true
  if(repeat)t.wrapS=t.wrapT=T.RepeatWrapping
  t.needsUpdate=true
  return t
 }
 const edgeMask=await new T.TextureLoader().loadAsync(edgeUrl ?? document.querySelector('#rockedge').src)
 edgeMask.flipY=false

 const geo=new T.PlaneGeometry(120,118,600,1);
 geo.rotateX(-Math.PI/2);const ds=[]
 const pos=geo.attributes.position
 const bounds=[]
 for(let i=0;i<pos.count;i++){
  const x=pos.getX(i),shore=meta.shore[Math.round((x+60)*10)]
  // Do not shade the sea under the island. Retain a wide strip of the submerged beach.
  if(pos.getZ(i)<0)pos.setZ(i,Math.max(-59,Math.min(58.9,shore-2.8)))
  ds.push(pos.getZ(i)-shore)
 }
 for(let i=0;i<600;i+=10){
  const x=pos.getX(i)
  let back=59
  for(let k=i;k<=i+10;k++)back=Math.min(back,pos.getZ(k),pos.getZ(k+601))
  bounds.push(new T.Box3(new T.Vector3(x-.02,-.47,back-.02),new T.Vector3(x+2.02,-.45,59)))
 }
 geo.setAttribute('shore',new T.Float32BufferAttribute(ds,1))
 const mat=new T.ShaderMaterial({uniforms:{hull:{value:new T.Vector4(300,0,1,0)},prism:{value:data(lut,T.RGBAFormat,true)},brine:{value:data(map,T.RGFormat,false)},clock:{value:0},edgeMask:{value:edgeMask}},vertexShader:`
 attribute float shore;
 varying float d;varying vec2 p;
 void main(){d=shore;p=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
 `,fragmentShader:`
 varying float d;varying vec2 p;
 uniform float clock;uniform sampler2D edgeMask;
 uniform sampler2D prism,brine;
 uniform vec4 hull;
 void main(){
  float t=clock*.58;
  vec4 base=texture2D(prism,p*vec2(.126,.235)+t*vec2(-.027,.029));
  vec2 warp=(base.ba-.5)*vec2(.082,.12);
  vec4 a=texture2D(prism,p*vec2(.192,.344)+t*vec2(.016,.019)+warp);
  vec4 b=texture2D(prism,p*vec2(.254,.494)+t*vec2(.006,-.027)-warp.yx);
  float n=base.b-.5;
  float v=a.a;
\x20\x20
  float z=d+.902+.035*n;
  float crest=.155+.065*sin(t*1.73+p.x*.982)+.047*sin(p.x*3.1-t)+.075*n+.081*(v-.5);
  float swash=z-crest+.032*(b.b-.5);
  float shoal=swash+.123*sin(p.x*2.73+t)+.21*n;
  vec3 c=mix(vec3(.105,.606,.507),vec3(.002,.373,.418),smoothstep(.29,2.39,shoal));
  c=mix(c,vec3(.002,.246,.392),smoothstep(1.34,6.25,shoal));
  c=mix(c,vec3(.001,.069,.222),smoothstep(7.,21.,shoal));
  c=mix(c,vec3(.498,.571,.343),1.-smoothstep(-.24,1.,swash+.142*n));
  c=mix(c,vec3(.787,.435,.189),1.-smoothstep(-.065,.082,swash));
  float shallows=1.-smoothstep(.57,4.15,shoal);
  float sun=max(0.,.888+.49*n+.198*(v-.5)+.137*(b.a-.5));
  c*=sun;
  // The two tileable, refracted caustic fields drift independently.
  float k=(.163*a.r+.158*b.r+.483*b.r*a.r)*(.13+shallows)*smoothstep(-.065,.58,swash);
  c+=vec3(.63,.79,.65)*k;
  float glimmer=smoothstep(.716,.909,b.a+.16*n+.095*base.r)*smoothstep(.44,.72,base.a);
  c+=vec3(.68,.94,1.)*glimmer;
  float foamMask=1.-smoothstep(.034,.121,abs(swash)+.031*n);
  float lace=smoothstep(.058,.56,b.g+.18*a.g+.19*n);
  float foam=foamMask*(.146+.852*lace);
  foam+=.62*(1.-smoothstep(.0,.046,abs(swash-.069)))*(.45+.64*v);
  foam+=.35*(1.-smoothstep(.0,.036,abs(swash+.108)))*a.g;
  foam+=.31*smoothstep(.66,.84,b.a)*(1.-smoothstep(.0,.34,abs(swash)));
  // One local distance lookup for all bollards, rocks and the shadow of the deck.
  vec2 uv=(p-vec2(-1.,17.))/12.;
  vec2 pier=texture2D(brine,uv).rg;
  float activeArea=1.-smoothstep(.46,.499,max(abs(uv.x-.5),abs(uv.y-.5)));
  float contact=pier.r-.25+.1*n+.137*(v-.5);
  float wash=.019+.038*sin(3.*t+p.y*4.);
  c*=mix(vec3(1.),vec3(.17,.29,.38),pier.y*activeArea);
  foam+=activeArea*(.009+.679*lace)*(1.-smoothstep(.003,.041,abs(contact-wash)));
  foam+=activeArea*(.082+.314*b.g)*(1.-smoothstep(.0,.039,abs(contact-wash-.092)))*v;
  vec2 h=p-hull.xy;
  vec2 local=mat2(hull.z,hull.w,-hull.w,hull.z)*h;
  float boat=length((local+vec2(-.08,.092)+warp*.65)*vec2(.442,1.11));
  c*=mix(vec3(.32,.41,.539),vec3(1.),smoothstep(.77,1.33,boat));
  foam+=.59*lace*(1.-smoothstep(.0,.054,abs(boat-.97)))*(.42+v);
  float rim=texture2D(edgeMask,vec2(p.x/64.+.5,(p.y-4.)/28.)).r;
  rim*=smoothstep(4.,4.65,p.y)*(1.-smoothstep(31.2,32.,p.y))*(1.-smoothstep(31.,32.,abs(p.x)));
  c=mix(c,c*vec3(.34,.49,.62),smoothstep(.10,1.,rim));
  float surf=1.-smoothstep(.02,.112,abs(rim-.39-.066*sin(2.*t+p.x)-.13*v));
  foam+=surf*(.53+.73*n)*(.24+.76*lace);
  c=mix(c,vec3(.963,.992,.937),min(1.,foam));
  gl_FragColor=vec4(c,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
 }`});
 const w=new T.Mesh(geo,mat);w.position.y=-.462;w.inView=f=>bounds.some(b=>f.intersectsBox(b));return w
}
