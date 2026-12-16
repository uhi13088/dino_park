import * as T from 'three'

// The screen cache stores the original antialiased colour and the depth of the opaque
// park. Two consecutive stationary frames fill the two attachments, one pass at a time.
export function stillView(gl,scene,cam,fixed,animated){
 const ctx=gl.getContext(),size=new T.Vector2()
 const zOnly=new T.MeshBasicMaterial({colorWrite:false})
 const uniforms={photo:{value:null},dist:{value:null}}
 const mat=new T.ShaderMaterial({uniforms,glslVersion:T.GLSL3,depthWrite:true,
  depthFunc:T.AlwaysDepth,toneMapped:false,
  vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
  fragmentShader:`uniform sampler2D photo;uniform highp sampler2D dist;
   out vec4 frag;
   void main(){
    ivec2 p=ivec2(gl_FragCoord.xy);
    frag=texelFetch(photo,p,0);
    gl_FragDepth=texelFetch(dist,p,0).r;
   }`})
 const geo=new T.BufferGeometry()
 geo.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3))
 const layer=new T.Mesh(geo,mat)
 layer.frustumCulled=false;layer.renderOrder=-999;layer.visible=false;scene.add(layer)
 let target=null,phase=0,unavailable=false
 function invalidate(){
  phase=0;layer.visible=false
  for(const prop of fixed)prop.visible=true
 }
 function release(){
  invalidate()
  if(target)target.dispose()
  target=null;uniforms.photo.value=null;uniforms.dist.value=null
 }
 function stage(grid){
  gl.getDrawingBufferSize(size)
  const w=size.x,h=size.y
  if(w<2||h<2||unavailable||phase===2)return
  if(target&&(target.width!==w||target.height!==h))release()
  const saved=animated.map(o=>o.visible),background=scene.background,gridOn=grid.visible
  try{
   const fresh=!target
   if(fresh){
    const depthTexture=new T.DepthTexture(w,h,T.UnsignedIntType)
    target=new T.WebGLRenderTarget(w,h,{depthTexture,minFilter:T.NearestFilter,magFilter:T.NearestFilter,generateMipmaps:false})
    gl.setRenderTarget(target)
    if(ctx.checkFramebufferStatus(ctx.FRAMEBUFFER)!==ctx.FRAMEBUFFER_COMPLETE)throw Error('depth attachment')
    gl.setRenderTarget(null)
   }
   for(const o of animated)o.visible=false
   grid.visible=false
   for(const prop of fixed)prop.visible=true
   if(phase===0){
    // The live frame's static pass also becomes the cache's colour plate.
    gl.render(scene,cam)
    gl.copyFramebufferToTexture(target.texture)
    if(fresh&&ctx.getError()!==ctx.NO_ERROR)throw Error('frame copy')
   }else{
    // Clear depth only. Colour came from the previous frame.
    gl.autoClear=false;scene.background=null;scene.overrideMaterial=zOnly
    gl.setRenderTarget(target)
    gl.clear(false,true,false)
    gl.render(scene,cam)
    uniforms.photo.value=target.texture;uniforms.dist.value=target.depthTexture
    layer.visible=true
   }
   for(const o of fixed)o.visible=false
   phase++
  }catch(e){
   release();unavailable=true;console.warn('Static cache disabled',e.message)
  }finally{
   gl.setRenderTarget(null);gl.autoClear=true;scene.background=background
   scene.overrideMaterial=null;grid.visible=gridOn
   animated.forEach((o,i)=>o.visible=saved[i])
  }
 }
 function draw(){
  if(phase!==1){gl.render(scene,cam);return}
  const background=scene.background
  try{
   gl.autoClear=false;scene.background=null
   gl.render(scene,cam)
  }finally{gl.autoClear=true;scene.background=background}
 }
 function dispose(){release();layer.removeFromParent();geo.dispose();mat.dispose();zOnly.dispose()}
 return {invalidate,release,stage,draw,dispose,get pending(){return phase===1},get valid(){return phase===2},get disabled(){return unavailable}}
}
