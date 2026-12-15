from pathlib import Path
import json,subprocess,math
out=Path(__file__).resolve().parent.parent/'park'
data=json.loads((out.parent/'checks/frames.json').read_text())
manifest={'format':'WebP','cell':[384,256],'anchor':[.5,228/256],'displayWidth':66,'shadow':False,'projection':{'azimuthDeg':11,'elevationDeg':26.565,'orthographicWidth':13.18},'clips':{}}
loop={'Walk':32,'Idle':72,'Run':20,'Greet':80,'Nap':120,'Graze':96}
for name,fr in data.items():
 files=[str(out.parent/f['file']) for f in fr]
 count=len(files);cols=4 if count%4==0 else (3 if count==18 else 5);rows=math.ceil(count/cols)
 dest=out/(name+'.webp')
 bounds=subprocess.check_output(['magick','identify','-format','%@\n']+files,text=True)
 for s in bounds.splitlines():
  w,h,x,y=map(int,s.replace('x','+').split('+'))
  assert x>0 and y>0 and x+w<384 and y+h<256,(name,s)
 subprocess.run(['magick','montage',*files,'-tile',f'{cols}x{rows}','-geometry','+0+0','-background','none','-alpha','on','-quality','92','-define','webp:alpha-quality=100',str(dest)],check=True)
 desc=subprocess.check_output(['magick','identify','-format','%w %h %[channels]',str(dest)],text=True).strip()
 print(name,desc,dest.stat().st_size)
 assert desc.startswith(f'{cols*384} {rows*256} ') and 'a' in desc.split()[2]
 info={'file':dest.name,'columns':cols,'rows':rows,'count':count,'seconds':loop[name]/24,'sourceFrames':[round(f['source'],4) for f in fr]}
 if name in ('Walk','Run'):info['strideAt66']=(4.8 if name=='Walk' else 6.35)*math.cos(math.radians(11))*66/13.18
 manifest['clips'][name]=info
(out/'atlas.json').write_text(json.dumps(manifest,indent=2))
