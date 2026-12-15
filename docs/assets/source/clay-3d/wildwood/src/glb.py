import numpy as np,struct,json
from pathlib import Path
def pad(b,ch=b'\x00'):return b+ch*(-len(b)%4)
def save_glb(name,v,n,c,f,anchors):
 views=[];attrs=[];binary=bytearray()
 def put(a,kind,ctype=5126,norm=False):
  view={'buffer':0,'byteOffset':len(binary),'byteLength':a.nbytes,'target':34963 if kind=='SCALAR' else 34962}
  att={'bufferView':len(views),'componentType':ctype,'count':len(a),'type':kind}
  if not views:att.update(min=a.min(0).tolist(),max=a.max(0).tolist())
  if norm:att['normalized']=True
  views.append(view);attrs.append(att);binary.extend(pad(a.tobytes()))
 put(v,'VEC3');put(n,'VEC3')
 lin=np.where(c/255<=.04045,c/3294.6,((c/255+.055)/1.055)**2.4)
 put(np.column_stack([np.round(lin*65535),np.full(len(c),65535)]).astype(np.uint16),'VEC4',5123,True)
 if len(v)<65536:put(f.flatten().astype(np.uint16),'SCALAR',5123)
 else:put(f.flatten(),'SCALAR',5125)
 mat={'name':'Clay · kiln & honey','pbrMetallicRoughness':{'metallicFactor':0,'roughnessFactor':.742}}
 info={'asset':{'version':'2.0','generator':'Dino Park · Crescent Bay'},'scene':0,'scenes':[{'nodes':[0]}],
 'nodes':[{'name':name,'mesh':0,'extras':anchors}],
 'meshes':[{'name':name,'primitives':[{'attributes':{'POSITION':0,'NORMAL':1,'COLOR_0':2},'indices':3,'material':0}]}],
 'materials':[mat],'accessors':attrs,'bufferViews':views,'buffers':[{'byteLength':len(binary)}]}
 head=pad(json.dumps(info,separators=(',',':')).encode(),b' ')
 Path('../model/'+name+'.glb').write_bytes(struct.pack('<4sIII4s',b'glTF',2,len(head)+len(binary)+28,len(head),b'JSON')+head+struct.pack('<I4s',len(binary),b'BIN\0')+binary)