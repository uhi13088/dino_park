# Use evaluated bevels and per-corner normals, keeping the editable parts in the .blend file.
dg=bpy.context.evaluated_depsgraph_get()
P=[];N=[];C=[];F=[];count=0
for obj in parts:
 go=obj.evaluated_get(dg);m=go.to_mesh()
 m.calc_loop_triangles()
 def read(seq,k,n,typ):
  out=np.empty(len(seq)*n,dtype=typ);seq.foreach_get(k,out);return out.reshape(-1,n)
 vertices=read(m.vertices,'co',3,np.float32)
 rot=np.array(go.matrix_world.to_3x3(),np.float32)
 vertices=vertices@rot.T+np.array(go.matrix_world.translation,dtype=np.float32)
 norm=read(m.corner_normals,'vector',3,np.float32)@rot.T
 index=read(m.loops,'vertex_index',1,np.int32).ravel()
 # Restart the index when a corner has a different shading normal
 _,ii,inverse=np.unique(np.column_stack([index,(norm*127).round()]),axis=0,return_index=True,return_inverse=True)
 V=vertices[index[ii]];norm=norm[ii]
 P.append(V[:,[0,2,1]]*[1,1,-1]);N.append(norm[:,[0,2,1]]*[1,1,-1])
 color=m.materials[0].name.split(' · ')[-1]
 C.append(np.tile(list(bytes.fromhex(color[:6])),(len(V),1)))
 F.append(inverse.ravel()[read(m.loop_triangles,'loops',3,np.int32)]+count);count+=len(V)
 go.to_mesh_clear()
v,n,c,f=[np.concatenate(q).astype(t) for q,t in zip([P,N,C,F],[np.float32,np.float32,np.uint8,np.uint32])]
a,b,d=v[f[:,0]],v[f[:,1]],v[f[:,2]]
f=f[np.linalg.norm(np.cross(b-a,d-a),axis=1)>.000001]
assert np.isfinite(v).all() and np.isfinite(n).all()
print('gate mesh',len(v),len(f),v.min(0),v.max(0),flush=True)
np.savez('baked.npz',v=v,n=n,c=c,f=f)
