from pathlib import Path
import struct,json,bpy,collections
base=Path(__file__).resolve().parent
stock=json.loads((base/'bay.json').read_text())['stock']
objs=bpy.context.scene.objects
by=collections.defaultdict(list)
for o in objs:
 if 'family' in o:by[o['family']].append(o)
assert by.keys()==stock.keys()
for k,v in by.items():
 assert len(v)==len(stock[k])
 assert len(set(o.data.as_pointer() for o in v))==1
 assert 'Coast' in v[0].data.color_attributes
 for o in v:
  x,y,z,w,h,a,*c=stock[k][o['placement']]
  assert all(abs(a-b)<.00005 for a,b in zip((x,-z,y,w,w,h,a),(*o.location,*o.scale,o.rotation_euler.z)))
print('Verified Blender',len(objs),'objects,',sum(len(a) for a in by.values()),'linked placements,',len(by),'families')
b=(base.parent/'model/Wildwood.glb').read_bytes()
assert struct.unpack_from('<4sII',b)==(b'glTF',2,len(b))
q=json.loads(b[20:20+struct.unpack_from('<I',b,12)[0]])
assert all('COLOR_0' in m['primitives'][0]['attributes'] for m in q['meshes'])
assert len(q['nodes'])==len(objs)-4
assert len(q['meshes'])==len(json.loads((base/'bay.json').read_text())['models'])
print('Verified GLB',len(q['nodes']),'nodes,',len(q['meshes']),'meshes with COLOR_0')
