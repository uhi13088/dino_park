import * as T from 'three'

// PCFShadowMap stores packed depth in the colour attachment. Only the one-time
// bake needs the hardware depth test. Keep the colour map and discard the scratch
// renderbuffer immediately, without a GPU-to-CPU readback or a duplicate colour map.
export function bakeSun(renderer,sun,render){
 const gl=renderer.getContext(),shadow=sun.shadow,n=shadow.mapSize.x
 const before=renderer.getRenderTarget(),oldRB=gl.getParameter(gl.RENDERBUFFER_BINDING)
 const target=new T.WebGLRenderTarget(n,n,{
  depthBuffer:false,stencilBuffer:false,minFilter:T.NearestFilter,magFilter:T.NearestFilter,generateMipmaps:false
 })
 shadow.map?.dispose();shadow.map=null
 renderer.setRenderTarget(target)
 const z=gl.createRenderbuffer()
 let safe=false
 try{
  if(z){
   gl.bindRenderbuffer(gl.RENDERBUFFER,z)
   gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT24,n,n)
   gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,z)
   safe=gl.getRenderbufferParameter(gl.RENDERBUFFER,gl.RENDERBUFFER_WIDTH)===n&&
    gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE
  }
  gl.bindRenderbuffer(gl.RENDERBUFFER,oldRB)
  renderer.setRenderTarget(before)
  if(safe){
   shadow.map=target
   shadow.camera.updateProjectionMatrix()
   shadow.needsUpdate=true
   render()
  }
 }finally{
  renderer.setRenderTarget(target)
  if(z){
   gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,null)
   gl.deleteRenderbuffer(z)
  }
  renderer.setRenderTarget(before)
 }
 if(!safe){
  target.dispose()
  shadow.needsUpdate=true
  render()
 }
}
