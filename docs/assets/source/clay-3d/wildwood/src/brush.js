import * as T from 'three'
// The field is fixed to the model and minifies with distance.
export async function finishes(base,data,images){
 const contact=new T.DataTexture(new Uint8Array(data),512,512,T.RedFormat)
 contact.magFilter=T.LinearFilter;contact.minFilter=T.LinearMipmapLinearFilter
 contact.generateMipmaps=true;contact.needsUpdate=true
 const tex=async name=>{
  const t=await new T.TextureLoader().loadAsync(images?.[name] ?? document.getElementById(name).src)
  t.wrapS=t.wrapT=T.RepeatWrapping
  return t
 }
 const [leaf,grain]=await Promise.all([tex('relief'),tex('tooth')])
 function imprint(tile,freq,strength,green=false,flat=false,wood=false){
  const m=base.clone()
  m.userData.imprint=tile;m.userData.contact=contact
  m.customProgramCacheKey=()=>['surface',freq,strength,green,flat,wood].join('-')
  m.onBeforeCompile=s=>{
   s.uniforms.imprint={value:tile};s.uniforms.contact={value:contact}
   s.vertexShader='varying vec2 timber;varying vec3 imprintPos;varying vec3 imprintN;\n'+s.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
    imprintPos=position*${freq.toFixed(3)};imprintN=normal;${freq===2.41?'timber=uv;':'timber=vec2(0.);'}`)
   const uv=flat?'texture2D(imprint,imprintPos.xz).r':`dot(vec3(texture2D(imprint,imprintPos.zy).r,texture2D(imprint,imprintPos.xz).r,texture2D(imprint,imprintPos.xy).r),weight)`
   s.fragmentShader='uniform sampler2D imprint;uniform sampler2D contact;varying vec2 timber;varying vec3 imprintPos;varying vec3 imprintN;\n'+s.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
     vec3 weight=abs(imprintN);
     weight*=weight;weight*=weight;
     weight /= max(.001,weight.x+weight.y+weight.z);
     float heightOnClay=${uv}-.5;
     float reliefMask=${green?'mix(.17,1.,smoothstep(-.008,.044,diffuseColor.g-diffuseColor.r))':'1.'};
     ${wood?`
     float rail=step(.15,diffuseColor.r)*smoothstep(.028,.06,diffuseColor.g)*step(diffuseColor.g,diffuseColor.r*.376)*step(diffuseColor.b,.135);
     vec3 grainCoord=imprintPos/3.2;
     rail*=step(grainCoord.y,.65);
     // Grooves run down each fired cap. Both sizes are centred on even grid lines.
     vec2 coord=.70710678*vec2(grainCoord.x-grainCoord.z,grainCoord.x+grainCoord.z);
     vec2 dev=abs(mod(coord+1.,2.)-1.);
     float seam=min(min(dev.x,dev.y),abs(dev.x-dev.y)*.7071);
     float radius=length(dev);
     float width=max(.001,fwidth(seam)*.62);
     float pressed=1.-smoothstep(.002,.006+width,seam);
     float lip=smoothstep(.003,.007,seam)*(1.-smoothstep(.008,.012+width,seam));
     float roof=step(.756,grainCoord.y)*smoothstep(.37,.48,diffuseColor.r)*smoothstep(.04,.12,diffuseColor.g)*step(diffuseColor.g,diffuseColor.r*.37);
     float large=step(9.,min(abs(coord.x),abs(coord.y)));
     float ribs=roof*smoothstep(.059,.074,radius/(1.+.65*large))*(1.-smoothstep(.006,.022,fwidth(radius)));
     diffuseColor.rgb*=1.+(.105*lip-.245*pressed)*ribs;
     float along=(grainCoord.x+grainCoord.z*.41)*7.;
     float yy=grainCoord.y*117.+1.95*sin(along)+.81*sin(along*2.08+1.2);
     float curve=sin(yy+.65*sin(yy*.5+along*.53));
     float fade=1.-smoothstep(.25,2.6,fwidth(yy));
     float ripple=(.079*curve-.161*smoothstep(.745,1.,curve))*fade;
     diffuseColor.rgb*=1.+ripple*rail;
     `:''}
     ${freq===.818?`
     float green=smoothstep(.0,.062,diffuseColor.g-diffuseColor.r);
     float light=max(.0,imprintN.y);
     float cell=texture2D(imprint,imprintPos.xz*.434).r-.5;
     diffuseColor.rgb*=1.+green*(.64*cell+.069*light);
     diffuseColor.r+=.022*green*light;
     float bark=(1.-green)*(1.-smoothstep(.067,.17,diffuseColor.g));
     vec3 bole=imprintPos*vec3(37.,5.,37.);
     float streak=sin(bole.x+.71*bole.z+sin(bole.y+bole.x*.581)+cell*2.4);
     diffuseColor.rgb*=1.+bark*(.086*streak-.111*smoothstep(.79,.999,streak));
     diffuseColor.rgb+=vec3(.009,.014,.003)*green;
     `:''}
     ${freq===.637?`
     float moss=smoothstep(.015,.07,diffuseColor.g-diffuseColor.r);
     float mottling=texture2D(imprint,imprintPos.xz*2.67).r-.5;
     float grain=.49*heightOnClay+.82*mottling;
     float ridge=smoothstep(.4,.935,imprintN.y+grain*.38);
     float flecks=smoothstep(.088,.216,grain)*ridge*(1.-moss);
     diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.246,.334,.046),.52*flecks);
     diffuseColor.rgb*=1.+grain*(.74+moss*.99);
\x20\x20\x20\x20\x20
     `:''}
     ${freq===.423?`
     vec3 pos=imprintPos/.423;
     float seaStain=1.-smoothstep(-.426,-.143,pos.y+heightOnClay*.24);
     float grain=texture2D(imprint,(pos.xz+pos.y*vec2(.178,.991))*1.182).r-.5;
     float layers=sin(pos.y*18.+(pos.x*.3+pos.z)*4.+heightOnClay*2.+grain);
     float ridge=smoothstep(.6,1.,imprintN.y+.48*grain);
     float vignette=smoothstep(.09,.222,heightOnClay+.039*layers+grain*.47+.055);
     float lichen=ridge*vignette;
     diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.242,.302,.026),.57*lichen);
     diffuseColor.rgb*=1.+.48*grain+.045*layers;
     diffuseColor.rgb*=mix(vec3(1.),vec3(.38,.517,.61),seaStain);
     `:''}
     ${freq===.94?`
     vec3 pos=imprintPos/.94;
     float mineral=1.-smoothstep(.0,.076,diffuseColor.g-diffuseColor.r);
     float grain=texture2D(imprint,(pos.xz+pos.y*vec2(.32,.91))*1.646).r-.5;
     diffuseColor.rgb*=mix(vec3(1.),vec3(.39,.613,.69),1.-smoothstep(-.466,-.285,pos.y+heightOnClay*.17));
     diffuseColor.rgb*=1.+grain*.61+mineral*.099*sin(pos.y*26.+pos.z*6.+heightOnClay*2.);
     `:''}
     ${freq===.275?`
     vec2 ground=imprintPos.xz/.275;
     vec2 maskCoord=(ground-vec2(-3.,6.))/16.;
     float shadow=texture2D(contact,maskCoord).r;
     float grass=smoothstep(-.055,.069,diffuseColor.g-diffuseColor.r);
     float fuzz=texture2D(imprint,ground*.779).r-.5;
     float fine=texture2D(imprint,ground*1.53).r-.5;
     float scatter=texture2D(imprint,ground*.137).r-.5;
     float area=smoothstep(-8.,-3.,ground.x)*(1.-smoothstep(11.2,16.,ground.x))*smoothstep(10.,12.,ground.y);
     float mulch=mix(1.12,1.39,grass);
     float rim=max(abs(ground.x-ground.y),abs(ground.x+ground.y));
     float inner=1.-smoothstep(13.8,14.27,rim);
     float outside=(1.-inner)*(1.-area);
     float pollen=texture2D(imprint,ground*.381).r-.5;
     float detail=(1.-area)*mix(.589,1.116,1.-inner);
     diffuseColor.rgb*=1.+detail*(.66*fuzz+.44*fine+.64*pollen+.36*heightOnClay);
     diffuseColor.g+=detail*.031*pollen*grass;
     diffuseColor.rgb*=1.-.097*inner*smoothstep(12.69,14.,rim);
     diffuseColor.rgb*=mix(vec3(1.),vec3(1.014,.994,.881),inner*grass);
     float golden=area*grass*step(ground.x+ground.y,33.)*smoothstep(13.9,15.1,ground.x+ground.y);
     diffuseColor.rgb*=mix(vec3(1.),vec3(1.106,1.02,.912),golden);
     vec2 beach=ground*vec2(.43,1.07);
     float sparkle=texture2D(imprint,beach*2.11).r-.5;
     diffuseColor.rgb*=1.+area*(1.-grass)*(.574*sparkle+.082*sin(ground.y*5.482-ground.x*2.11+scatter));
     diffuseColor.rgb*=shadow*(1.+area*(mulch*(.69*fuzz+.44*fine+.425*scatter+.47*heightOnClay)));
     diffuseColor.r+=area*(.031*fuzz+.054*scatter)*grass;
     `:''}
     ${freq===2.38?`
     vec2 q=imprintPos.xz/2.38-vec2(6.084,24.55);
     float u=dot(q,vec2(.936329,.35112));
     float v=dot(q,vec2(.35112,-.936329));
     float w=133.*v+2.1*sin(7.*u+v*16.)+.9*sin(15.*u+v*41.)+.39*heightOnClay;
     float r=sin(w+.87*sin(.35*w));
     float streak=(.049*cos(w)-.176*smoothstep(.74,1.,r))*(1.-smoothstep(.6,3.,fwidth(w)));
     diffuseColor.rgb*=1.+smoothstep(.58,.94,imprintN.y)*streak;
     `:''}
     ${freq===3.65?`
     vec3 q=imprintPos/3.65;
     vec2 deck=.70710678*vec2(q.x+.7071-q.z,q.x+.7071+q.z)-vec2(.18,2.16);
     float onWood=step(abs(deck.x),.936)*step(abs(deck.y),.606)*step(.296,q.y)*step(q.y,.311)*step(.945,imprintN.y);
     float x=deck.x*266.+sin(deck.y*10.+deck.x*54.)*1.66+.71*sin(29.*deck.y+47.*deck.x);
     float line=smoothstep(.825,.99,sin(x));
     float seam=abs(fract(deck.x/.144)-.5);
     diffuseColor.rgb*=1.+onWood*((.042*sin(x+.9)-.125*line)*(1.-smoothstep(.65,3.23,fwidth(x)))-.36*(1.-smoothstep(.002,.015+fwidth(seam),seam)));
     `:''}
     ${freq===2.41?`
     vec3 pt=imprintPos/2.41;
     float level=smoothstep(.64,.995,imprintN.y);
     float sand=level*smoothstep(.149,.227,diffuseColor.b);
     float stipple=texture2D(imprint,pt.xz*.674).r-.5;
     float fleck=texture2D(imprint,pt.xz*1.65).r-.5;
     diffuseColor.rgb*=1.+sand*(.31*stipple-.31*smoothstep(.148,.36,fleck)+.166*smoothstep(.18,.41,-fleck));
     // Two UV bytes per vertex take the grain around the cut of each board.
     vec2 w=(timber*255.-2.)/251.;
     vec2 center=pt.xz+vec2(-1.24,1.08)*(w.x-.5)-vec2(.19,.31)*(w.y-.5);
     float jitter=sin(6.1*center.y+center.x*3.);
     float bend=(w.y-.57)*6.+.37*sin(6.1*w.x+jitter*3.);
     float phase=length(vec2((w.x-.5-.113*jitter)*3.,bend))+.118*sin(11.*w.x+2.*w.y);
     float streak=8.68*phase+.67*sin(phase*4.87+jitter);
     float fade=(1.-smoothstep(1.3,3.87,fwidth(streak)))*step(.001,timber.x);
     float mark=.061*cos(streak+1.)-.238*smoothstep(.657,1.,sin(streak));
     float edge=1.-smoothstep(.0,.082,min(w.y,1.-w.y));
     diffuseColor.rgb*=1.+step(.001,timber.x)*level*(.217*stipple-.154*edge+.063*cos(phase*2.)+mark*fade);
     `:''}
     diffuseColor.rgb*=max(.38,1.+heightOnClay*${strength.toFixed(3)}*reliefMask);
    `)
  }
  return m
 }
 return {Leaves:imprint(grain,.818,.713),Cairn:imprint(grain,.637,1.),Shore:imprint(grain,.94,1.084),Pier:imprint(grain,2.38,.554,false,true),Promenade:imprint(grain,2.41,.605,false,true),Attractions:imprint(grain,3.65,.761),Perimeter:imprint(grain,3.2,.676,false,false,true),'Gate 001':imprint(grain,1.891,.673),Foliage:imprint(leaf,.63,.674,true),Stone:imprint(grain,.423,.73),'Cove ground':imprint(grain,.275,.39,false,true)}
}
